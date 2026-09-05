import { sql } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { db, type TenantDb } from "@/db";
import { limitesIntentos } from "@/db/schema";
import { ErrorApi } from "./api";

/*
 * Rate limiting para endpoints públicos (login, signup).
 *
 * El original no tenía nada: se podía probar contraseñas a la velocidad que
 * diera la red. Acá se limita por dos claves a la vez:
 *   - por IP: frena a un atacante contra muchas cuentas
 *   - por email: frena a muchos atacantes (o una botnet) contra una cuenta
 *
 * Vive en Postgres y no en memoria porque en serverless cada invocación puede
 * caer en una instancia distinta; un contador en memoria se reinicia solo y no
 * limita nada. Un store dedicado (Upstash, Vercel KV) sería más rápido, pero
 * suma un servicio externo y una factura para algo que hace ~2 queries por
 * intento de login. Cuando el volumen lo justifique, se cambia esta función y
 * nada más.
 *
 * Ventana fija por simplicidad: N intentos cada M minutos, y al vencer la
 * ventana el contador arranca de cero. Un UPSERT atómico hace el trabajo en un
 * solo round-trip.
 */

type Politica = {
  maxIntentos: number;
  ventanaMinutos: number;
};

export const POLITICAS = {
  login: { maxIntentos: 10, ventanaMinutos: 15 } satisfies Politica,
  registro: { maxIntentos: 5, ventanaMinutos: 60 } satisfies Politica,
  // Pedido de recuperación de contraseña: manda un mail, así que el límite es
  // más estricto que el de login — sin esto cualquiera podría hacer que la
  // plataforma le mande correos en cadena a un email ajeno.
  recuperar: { maxIntentos: 5, ventanaMinutos: 60 } satisfies Politica,
  // Confirmación del enlace. El token tiene 32 bytes de entropía —
  // adivinarlo a fuerza bruta es inviable igual—, pero no cuesta nada limitar
  // también los intentos por IP.
  restablecer: { maxIntentos: 10, ventanaMinutos: 15 } satisfies Politica,
  // Cambio de la propia contraseña, con sesión. Mismo motivo que login: frena
  // a quien tenga la sesión (robada o compartida) y quiera adivinar la
  // contraseña actual probando muchas.
  password: { maxIntentos: 10, ventanaMinutos: 15 } satisfies Politica,
  // Emisión de claves de API del chatbot. Un dueño genera una o dos en la vida
  // del hotel, así que el tope es holgado: existe para que una sesión robada no
  // pueda sembrar cientos de claves válidas —cada una un acceso permanente a
  // los endpoints del bot— en el rato que tarda alguien en darse cuenta.
  clave: { maxIntentos: 20, ventanaMinutos: 60 } satisfies Politica,
} as const;

/**
 * IP del cliente. En Vercel viene en x-forwarded-for (primer valor); en local
 * no hay header y se usa un marcador para que el límite igual funcione.
 */
export function ipDe(req: NextRequest): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "local";
}

/**
 * Registra un intento y corta con 429 si la clave superó la política.
 *
 * Se llama ANTES de verificar la contraseña, así los intentos fallidos y los
 * exitosos cuentan igual — si solo contáramos fallidos, el atacante sabría que
 * acertó porque el contador dejó de subir.
 *
 * `conexion` existe por una razón concreta: desde adentro de una ruta envuelta
 * en `rutaProtegida` ya hay una transacción con una conexión del pool tomada.
 * Si el contador escribe con el `db` global pide una SEGUNDA conexión sin
 * soltar la primera, y con el pool lleno todos los requests terminan esperando
 * una conexión que nadie va a liberar. Es el mismo motivo por el que el bot usa
 * limitarEnTx (ver src/app/api/bot/maquina-estados.ts). Desde una ruta pública
 * (login, registro) no hay transacción abierta y el valor por defecto sirve.
 *
 * Contrapartida conocida al pasar el `tx`: si la transacción termina en error,
 * el intento tampoco queda contado.
 *
 * `limites_intentos` es tabla de plataforma y está fuera de RLS, así que se
 * puede escribir desde adentro del tenant sin que ninguna policy la filtre.
 */
export async function registrarIntento(
  clave: string,
  politica: Politica,
  conexion: TenantDb = db,
): Promise<void> {
  const ventana = sql`${politica.ventanaMinutos} * interval '1 minute'`;

  const [fila] = await conexion
    .insert(limitesIntentos)
    .values({ clave, intentos: 1 })
    .onConflictDoUpdate({
      target: limitesIntentos.clave,
      set: {
        // Ventana vencida → arranca de nuevo en 1. Vigente → suma uno.
        intentos: sql`case
          when ${limitesIntentos.ventanaDesde} < now() - ${ventana} then 1
          else ${limitesIntentos.intentos} + 1
        end`,
        ventanaDesde: sql`case
          when ${limitesIntentos.ventanaDesde} < now() - ${ventana} then now()
          else ${limitesIntentos.ventanaDesde}
        end`,
      },
    })
    .returning({ intentos: limitesIntentos.intentos });

  if (fila.intentos > politica.maxIntentos) {
    throw new ErrorApi(
      `Demasiados intentos. Probá de nuevo en ${politica.ventanaMinutos} minutos.`,
      429,
    );
  }
}

/** Aplica la política a la IP y, si hay, al email. Ambas tienen que pasar. */
export async function limitar(
  req: NextRequest,
  accion: keyof typeof POLITICAS,
  email?: string,
): Promise<void> {
  const politica = POLITICAS[accion];
  await registrarIntento(`${accion}:ip:${ipDe(req)}`, politica);
  if (email) {
    await registrarIntento(`${accion}:email:${email.toLowerCase()}`, politica);
  }
}

/**
 * Limpieza de filas viejas. Sin esto la tabla crece para siempre con IPs que
 * intentaron una vez. Para correr desde un Cron de Vercel una vez al día.
 */
export async function purgarIntentosViejos(): Promise<number> {
  const borradas = await db
    .delete(limitesIntentos)
    .where(sql`${limitesIntentos.ventanaDesde} < now() - interval '1 day'`)
    .returning({ clave: limitesIntentos.clave });
  return borradas.length;
}
