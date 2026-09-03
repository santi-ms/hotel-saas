import { sql } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { db } from "@/db";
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
 */
export async function registrarIntento(
  clave: string,
  politica: Politica,
): Promise<void> {
  const ventana = sql`${politica.ventanaMinutos} * interval '1 minute'`;

  const [fila] = await db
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
