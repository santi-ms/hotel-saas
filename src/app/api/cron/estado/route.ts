import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { corridasCron } from "@/db/schema";
import { rutaPublica } from "@/lib/api";
import { verificarCron } from "@/lib/cron";
import { MAX_HORAS_SIN_CORRER, TAREAS, type Tarea } from "@/lib/registro-cron";

/*
 * Últimas corridas de cada cron. Es la pantalla de "¿esto está andando?".
 *
 * CÓMO SE MIRA
 *
 *     curl -H "Authorization: Bearer $CRON_SECRET" \
 *          https://<tu-dominio>/api/cron/estado
 *
 * Parámetros opcionales:  ?tarea=suscripciones   una sola tarea
 *                         ?limite=20             cuántas corridas por tarea
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * QUIÉN PUEDE VERLA, Y POR QUÉ SE RESOLVIÓ ASÍ
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Se protege con `verificarCron`, o sea con CRON_SECRET. NO con soloDueño.
 *
 * 1. LO QUE HAY ACÁ NO ES DE NINGÚN HOTEL, ES DE TODOS A LA VEZ.
 *    El resumen de una corrida nombra hoteles por slug y por id, y dice cuál
 *    falló y cuál quedó suspendido. Servir esto bajo `rutaProtegida` le
 *    entregaría al dueño del hotel A la lista de problemas del hotel B. Sería
 *    exactamente la filtración entre tenants contra la que está construido
 *    todo el resto del sistema — y encima por una pantalla de diagnóstico, que
 *    es el peor motivo posible para romper el aislamiento. Filtrar el resumen
 *    por hotel tampoco alcanza: una corrida no es un evento del hotel, es un
 *    evento de la plataforma, y "el cron no corrió hace tres días" no es una
 *    información que el hotel pueda usar para nada.
 *
 * 2. HOY NO EXISTE EL CONCEPTO DE "ADMINISTRADOR DE LA PLATAFORMA".
 *    `usuarios` tiene hotelId NOT NULL y el enum de rol es {dueño, empleado}:
 *    toda cuenta pertenece a un hotel. No hay a quién darle este permiso.
 *    Inventarlo acá —un rol nuevo, o peor, un `if (sesion.email ===
 *    ADMIN_EMAIL)`— sería agregar una superficie de autenticación de verdad,
 *    con su enum, su migración y sus casos borde, escondida adentro de un
 *    endpoint de solo lectura. Eso es una decisión de producto y merece su
 *    propio frente, no un renglón acá.
 *
 * 3. CRON_SECRET YA ES, EXACTAMENTE, LA CREDENCIAL DEL QUE OPERA ESTO.
 *    Existe, está en las variables del proyecto, la comparación es en tiempo
 *    constante, y quien la tiene ya puede disparar los tres crons a mano. Que
 *    además pueda LEER lo que esos crons hicieron no agrega ninguna capacidad
 *    nueva: es estrictamente menos poder del que ya tenía.
 *
 * LO QUE ESTA DECISIÓN NO RESUELVE (está en pendientes):
 * es un secreto compartido. No dice quién miró, no se rota por persona, y si
 * mañana son tres personas operando hay que repartir el mismo string. Para un
 * operador es correcto; para un equipo hay que hacer el frente del punto 2.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * POR QUÉ DEVUELVE 503 CUANDO HAY ALGO MAL
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Porque así, sin escribir una línea más de código, esta ruta se puede pegar
 * en cualquier monitor de uptime (Better Stack, cron-job.org, UptimeRobot) con
 * el header de autorización, y ese monitor avisa. Es la única forma de
 * detectar "el cron no corrió": una corrida que no ocurrió no deja fila, así
 * que ningún catch del sistema puede enterarse — alguien tiene que venir de
 * afuera a preguntar. El caso no es teórico: el plan Hobby de Vercel permite 2
 * crons y en vercel.json hay 3.
 *
 * El cuerpo JSON completo se devuelve igual con 503, así que un `curl` muestra
 * todo lo mismo.
 */

/** Una corrida abierta hace menos que esto puede estar ejecutándose ahora. */
const GRACIA_MINUTOS = 5;

const MS_HORA = 3_600_000;

const Consulta = z.object({
  tarea: z.enum(TAREAS).optional(),
  limite: z.coerce.number().int().min(1).max(50).default(5),
});

type Estado =
  | "ok"
  | "corriendo"
  | "falló"
  | "sin-terminar"
  | "atrasada"
  | "nunca-corrió";

export const GET = rutaPublica(async (req) => {
  verificarCron(req);

  const { tarea, limite } = Consulta.parse({
    tarea: req.nextUrl.searchParams.get("tarea") ?? undefined,
    limite: req.nextUrl.searchParams.get("limite") ?? undefined,
  });

  const ahora = new Date();
  const pedidas = tarea ? [tarea] : [...TAREAS];

  // Una consulta por tarea en vez de una sola con window function: son tres,
  // cada una pega justo en el índice (tarea, iniciado_en) y se lee de un
  // vistazo. Cuando haya treinta crons se cambia; hoy sería complejidad sin uso.
  const tareas = await Promise.all(
    pedidas.map((t) => diagnosticar(t, limite, ahora)),
  );

  const problemas = tareas
    .filter((t) => t.alarma)
    .map((t) => `${t.tarea}: ${t.detalle}`);

  const cuerpo = {
    ok: problemas.length === 0,
    consultado_en: ahora.toISOString(),
    problemas,
    tareas,
  };

  return NextResponse.json(cuerpo, {
    status: problemas.length === 0 ? 200 : 503,
  });
});

async function diagnosticar(tarea: Tarea, limite: number, ahora: Date) {
  const filas = await db
    .select({
      id: corridasCron.id,
      iniciadoEn: corridasCron.iniciadoEn,
      terminadoEn: corridasCron.terminadoEn,
      ok: corridasCron.ok,
      resumen: corridasCron.resumen,
      error: corridasCron.error,
    })
    .from(corridasCron)
    .where(eq(corridasCron.tarea, tarea))
    .orderBy(desc(corridasCron.iniciadoEn))
    .limit(limite);

  const ultima = filas[0];
  const maxHoras = MAX_HORAS_SIN_CORRER[tarea];

  const { estado, detalle, alarma } = evaluar(ultima, maxHoras, ahora);

  return {
    tarea,
    estado,
    alarma,
    detalle,
    max_horas_sin_correr: maxHoras,
    ultima_corrida_hace_horas: ultima
      ? Math.round(((ahora.getTime() - ultima.iniciadoEn.getTime()) / MS_HORA) * 10) / 10
      : null,
    corridas: filas.map((f) => ({
      id: f.id,
      iniciado_en: f.iniciadoEn.toISOString(),
      terminado_en: f.terminadoEn?.toISOString() ?? null,
      duracion_seg: f.terminadoEn
        ? Math.round((f.terminadoEn.getTime() - f.iniciadoEn.getTime()) / 1000)
        : null,
      ok: f.ok,
      error: f.error,
      resumen: parsearResumen(f.resumen),
    })),
  };
}

/**
 * Traduce la última corrida a algo que se entienda a las 3 de la mañana.
 *
 * El orden importa: primero lo que significa que el cron no está corriendo
 * (nunca corrió / está atrasado), después lo que significa que corrió mal. Un
 * cron atrasado que la última vez terminó bien sigue siendo un problema, y es
 * el que más fácil pasa desapercibido.
 */
function evaluar(
  ultima: { iniciadoEn: Date; terminadoEn: Date | null; ok: boolean | null } | undefined,
  maxHoras: number,
  ahora: Date,
): { estado: Estado; detalle: string; alarma: boolean } {
  if (!ultima) {
    return {
      estado: "nunca-corrió",
      detalle:
        "No hay ninguna corrida registrada. O nunca se ejecutó desde que " +
        "existe el registro, o Vercel no la está disparando: revisá que la " +
        "entrada esté en vercel.json y que el plan permita esa cantidad de " +
        "crons (Hobby permite 2).",
      alarma: true,
    };
  }

  const horas = (ahora.getTime() - ultima.iniciadoEn.getTime()) / MS_HORA;

  if (horas > maxHoras) {
    return {
      estado: "atrasada",
      detalle:
        `la última corrida arrancó hace ${Math.round(horas)} h y no tendría ` +
        `que pasar de ${maxHoras}. El cron dejó de dispararse.`,
      alarma: true,
    };
  }

  if (!ultima.terminadoEn) {
    const minutos = (ahora.getTime() - ultima.iniciadoEn.getTime()) / 60_000;

    if (minutos < GRACIA_MINUTOS) {
      return {
        estado: "corriendo",
        detalle: "arrancó recién y todavía no terminó.",
        alarma: false,
      };
    }

    return {
      estado: "sin-terminar",
      detalle:
        "arrancó y nunca cerró la corrida. Es la firma de una función que " +
        "Vercel mató por pasarse de maxDuration (60 s), o de un proceso que " +
        "se murió en el medio. Ningún catch pudo registrarlo: la fila abierta " +
        "es toda la evidencia que hay.",
      alarma: true,
    };
  }

  if (ultima.ok === false) {
    return {
      estado: "falló",
      detalle:
        "la última corrida terminó mal. El motivo está en `error` o en los " +
        "contadores del `resumen` de abajo.",
      alarma: true,
    };
  }

  return { estado: "ok", detalle: "la última corrida terminó bien.", alarma: false };
}

/**
 * El resumen se guarda como texto JSON. Se devuelve parseado para poder leerlo,
 * y crudo si no parsea — que pasa cuando se recortó por largo. Un resumen
 * gigante que no parsea sigue siendo mejor que un `null`.
 */
function parsearResumen(texto: string | null): unknown {
  if (!texto) return null;

  try {
    return JSON.parse(texto);
  } catch {
    return texto;
  }
}
