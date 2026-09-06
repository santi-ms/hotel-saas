import { eq } from "drizzle-orm";
import { db } from "@/db";
import { suscripciones, type Suscripcion } from "@/db/schema";
import { DIAS_PRUEBA } from "./plan";
import { MONEDA_DE_LISTA } from "./precio";

/*
 * Estado de la suscripción y qué se puede hacer con ella.
 *
 * Es lo que decide si un hotel puede escribir. Vive acá y no repartido por las
 * rutas para que haya UN solo lugar donde se define qué significa "no pagó".
 *
 * DECISIÓN DE PRODUCTO: no pagar NO corta el acceso, lo pasa a solo lectura.
 * Del otro lado hay una recepción que a las 8 de la mañana necesita saber quién
 * hace check-in ese día. Cortar de raíz garantiza que el hotel hable mal del
 * servicio justo cuando hay que cobrarle, y la mayoría de los impagos son
 * tarjetas vencidas y no gente que se quiere ir.
 */

/*
 * Los números viven en src/lib/plan.ts, que no importa nada, para que la
 * landing y las preguntas frecuentes puedan anunciarlos sin arrastrar la base.
 * Se re-exportan para no romper a quien ya los pedía acá (cron, webhook, tests).
 */
export { DIAS_PRUEBA, DIAS_GRACIA } from "./plan";

export type EstadoSuscripcion = Suscripcion["estado"];

export type Acceso = {
  estado: EstadoSuscripcion;
  /** Puede crear, editar y borrar. */
  puedeEscribir: boolean;
  /** Se le muestra un aviso arriba del panel. */
  aviso: string | null;
  /** Cuándo se le termina lo que tiene (prueba o gracia). */
  venceEn: Date | null;
};

/**
 * Suscripción del hotel, creándola si no existe.
 *
 * Un hotel sin fila de suscripción es uno que se registró antes de que esto
 * existiera. Se le da la prueba completa desde hoy en vez de dejarlo sin
 * acceso: es la lectura amable de una ambigüedad que causamos nosotros.
 */
export async function obtenerSuscripcion(hotelId: string): Promise<Suscripcion> {
  const [existente] = await db
    .select()
    .from(suscripciones)
    .where(eq(suscripciones.hotelId, hotelId))
    .limit(1);

  if (existente) return existente;

  const pruebaHasta = new Date();
  pruebaHasta.setDate(pruebaHasta.getDate() + DIAS_PRUEBA);

  // onConflictDoNothing por si dos requests del mismo hotel llegan juntos: el
  // unique sobre hotelId hace que el segundo no cree una fila duplicada.
  const [creada] = await db
    .insert(suscripciones)
    /*
     * La moneda va explícita aunque la columna tenga el mismo default.
     *
     * Que hoy coincidan es la razón por la que esto pasó desapercibido: el
     * cobro salía en pesos porque `suscripciones.moneda` tiene
     * default("ARS") y nadie la seteaba, no porque alguien lo hubiera
     * decidido acá. Un día que se toque ese default —para un hotel de otro
     * país, por ejemplo— cambiaría en silencio la moneda de todos los cobros
     * nuevos. Escrito acá, el precio y su moneda salen los dos de
     * src/lib/precio.ts y hay que cambiarlo a propósito.
     */
    .values({ hotelId, estado: "prueba", pruebaHasta, moneda: MONEDA_DE_LISTA })
    .onConflictDoNothing()
    .returning();

  if (creada) return creada;

  const [otra] = await db
    .select()
    .from(suscripciones)
    .where(eq(suscripciones.hotelId, hotelId))
    .limit(1);

  return otra;
}

/**
 * Traduce el estado guardado a lo que el hotel puede hacer ahora.
 *
 * Ojo: NO recalcula el estado a partir de las fechas. El estado lo mueven el
 * cron diario y los webhooks del proveedor. Si acá se derivara al vuelo, dos
 * partes del sistema podrían concluir cosas distintas el mismo día — y una de
 * ellas decide si alguien puede cobrar una reserva.
 *
 * Lo único que sí se mira acá es si la prueba YA venció, para no dejar entrar
 * a alguien solo porque el cron todavía no corrió esta mañana.
 */
export function evaluarAcceso(s: Suscripcion, ahora = new Date()): Acceso {
  const pruebaVencida =
    s.estado === "prueba" && s.pruebaHasta != null && s.pruebaHasta <= ahora;

  if (pruebaVencida) {
    return {
      estado: "suspendida",
      puedeEscribir: false,
      aviso:
        "Se terminó la prueba gratis. Podés seguir consultando todo, pero " +
        "para volver a cargar reservas y pedidos hay que activar la suscripción.",
      venceEn: s.pruebaHasta,
    };
  }

  switch (s.estado) {
    case "prueba": {
      const dias = diasHasta(s.pruebaHasta, ahora);
      return {
        estado: "prueba",
        puedeEscribir: true,
        // Recién se avisa en la última semana: antes es ruido en una pantalla
        // que se mira todos los días.
        aviso:
          dias != null && dias <= 7
            ? `Te quedan ${dias} ${dias === 1 ? "día" : "días"} de prueba.`
            : null,
        venceEn: s.pruebaHasta,
      };
    }

    case "activa":
      return { estado: "activa", puedeEscribir: true, aviso: null, venceEn: s.finPeriodo };

    case "pago_fallido": {
      const dias = diasHasta(s.graciaHasta, ahora);
      return {
        estado: "pago_fallido",
        puedeEscribir: true,
        aviso:
          "No pudimos cobrar la suscripción. Revisá el medio de pago" +
          (dias != null
            ? `: en ${dias} ${dias === 1 ? "día" : "días"} el sistema pasa a solo lectura.`
            : "."),
        venceEn: s.graciaHasta,
      };
    }

    case "suspendida":
      return {
        estado: "suspendida",
        puedeEscribir: false,
        aviso:
          "La suscripción está suspendida por falta de pago. Podés consultar " +
          "todo, pero no cargar nada nuevo hasta regularizar.",
        venceEn: null,
      };

    case "cancelada": {
      // Si el mes ya está pagado, se respeta hasta el final. Dar de baja el
      // día 3 y perder el acceso el día 3 es cobrarle un mes por tres días:
      // se siente —con razón— como una estafa, y es de las cosas que hacen
      // que alguien que se iba en buenos términos hable mal del servicio.
      const pagoVigente = s.finPeriodo != null && s.finPeriodo > ahora;

      if (pagoVigente) {
        return {
          estado: "cancelada",
          puedeEscribir: true,
          aviso:
            "Diste de baja la suscripción. Podés seguir usando todo hasta el " +
            `${formatearFecha(s.finPeriodo!)}, que es hasta cuando está paga.`,
          venceEn: s.finPeriodo,
        };
      }

      return {
        estado: "cancelada",
        puedeEscribir: false,
        aviso:
          "La suscripción está dada de baja. Tus datos siguen acá: si volvés " +
          "a activarla, seguís donde dejaste.",
        venceEn: null,
      };
    }
  }
}

/**
 * "15/06/2026". Sin zona horaria del hotel a propósito: acá solo se muestra un
 * día calendario, y traer la config del hotel para eso significaría que
 * evaluarAcceso deje de ser una función pura y necesite base.
 */
function formatearFecha(fecha: Date): string {
  const d = String(fecha.getUTCDate()).padStart(2, "0");
  const m = String(fecha.getUTCMonth() + 1).padStart(2, "0");
  return `${d}/${m}/${fecha.getUTCFullYear()}`;
}

function diasHasta(fecha: Date | null, ahora: Date): number | null {
  if (!fecha) return null;
  const ms = fecha.getTime() - ahora.getTime();
  return Math.max(0, Math.ceil(ms / 86_400_000));
}

/* ─────────── CACHÉ POR INSTANCIA ─────────── */

/*
 * El acceso se consulta en CADA request que escribe, así que sin caché sería
 * una consulta más por request para algo que cambia una vez por mes.
 *
 * Se cachea 60 segundos: suficiente para que una ráfaga de requests de la misma
 * pantalla cueste una sola consulta, y corto para que alguien que acaba de
 * pagar recupere la escritura casi al instante en vez de esperar a que se
 * recicle la instancia.
 */
const TTL_MS = 60_000;

const cache = new Map<string, { acceso: Acceso; vence: number }>();

export async function accesoDelHotel(hotelId: string): Promise<Acceso> {
  const guardado = cache.get(hotelId);
  if (guardado && guardado.vence > Date.now()) return guardado.acceso;

  const acceso = evaluarAcceso(await obtenerSuscripcion(hotelId));
  cache.set(hotelId, { acceso, vence: Date.now() + TTL_MS });
  return acceso;
}

/** Borra el caché de un hotel. Se llama al cobrar, para no hacerlo esperar. */
export function olvidarAcceso(hotelId: string): void {
  cache.delete(hotelId);
}
