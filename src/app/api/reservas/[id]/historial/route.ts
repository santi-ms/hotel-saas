import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { TenantDb } from "@/db";
import { auditoriaReservas, habitaciones, usuarios } from "@/db/schema";
import { rutaProtegida } from "@/lib/api";
import {
  CAMPOS_FECHA,
  ETIQUETAS,
  type CampoAuditado,
  type ValorAuditado,
} from "@/lib/auditoria";
import { configHotel } from "@/lib/hotel";
import { fechaLocalISO, obtenerReserva } from "../../_lib/comun";

/*
 * GET /api/reservas/{id}/historial — qué le pasó a esta reserva.
 *
 * Es la pantalla que contesta el llamado número uno de un hotel chico: "perdí
 * una reserva", "yo no cambié esa fecha", "esto estaba en 80 mil". La respuesta
 * son las filas de `auditoria_reservas`, que escriben las rutas que tocan
 * reservas (ver src/lib/auditoria.ts).
 *
 * CUALQUIERA LOGUEADO, no solo el dueño. Un historial de lectura no expone nada
 * que la persona no vea igual en la reserva, y la recepcionista que atiende el
 * reclamo del huésped es justo la que necesita mirarlo. Si esto fuera solo del
 * dueño, la consulta terminaría siendo un llamado telefónico a las 8 de la
 * mañana.
 *
 * EL UUID NO SE MUESTRA. El usuario se resuelve acá contra `usuarios`, y la
 * habitación anterior contra `habitaciones`: la pantalla recibe "Marina" y
 * "Habitación 12", no dos uuid que no le dicen nada a nadie.
 *
 * ⚠️ `usuarios` está FUERA de RLS (ver drizzle/siempre/aislamiento.sql), así que
 * el JOIN lleva el hotel_id EXPLÍCITO en la condición. Sin eso, un usuario_id de
 * otro hotel —que solo podría llegar ahí por un bug, pero justamente— traería el
 * nombre de una persona de otro cliente.
 */

const Id = z.object({ id: z.string().uuid() });

const Consulta = z.object({
  // Una reserva no acumula cientos de cambios; el techo es contra el caso
  // patológico (un script que edita en loop), no contra el uso normal.
  limite: z.coerce.number().int().positive().max(500).default(100),
});

/** Una línea de la línea de tiempo, ya lista para pintar. */
type CambioMostrable = {
  campo: CampoAuditado;
  etiqueta: string;
  anterior: ValorAuditado;
};

export const GET = rutaProtegida<{ id: string }>(
  async ({ req, sesion, tx, params }) => {
    const { id } = Id.parse(params);
    const { limite } = Consulta.parse({
      // `?limite=` vacío (lo que manda un input en blanco) tiene que valer lo
      // mismo que no mandarlo: sin esto z.coerce lo convierte en 0.
      limite: new URL(req.url).searchParams.get("limite")?.trim() || undefined,
    });

    const { zonaHoraria } = await configHotel(tx, sesion.hotelId);

    // 404 si no existe o es de otro hotel (RLS convierte lo segundo en lo
    // primero). Sin esto, un id cualquiera devolvería un historial vacío y
    // parecería una reserva sin cambios en vez de una reserva que no está.
    const reserva = await obtenerReserva(tx, id);

    const filas = await tx
      .select({
        id: auditoriaReservas.id,
        accion: auditoriaReservas.accion,
        origen: auditoriaReservas.origen,
        cambios: auditoriaReservas.cambios,
        fecha: auditoriaReservas.fecha,
        usuarioId: auditoriaReservas.usuarioId,
        usuarioNombre: usuarios.nombre,
        usuarioEmail: usuarios.email,
      })
      .from(auditoriaReservas)
      .leftJoin(
        usuarios,
        and(
          eq(usuarios.id, auditoriaReservas.usuarioId),
          // Obligatorio: `usuarios` no está bajo RLS.
          eq(usuarios.hotelId, sesion.hotelId),
        ),
      )
      .where(eq(auditoriaReservas.reservaId, reserva.id))
      // Lo último primero: quien abre esto viene con un problema de hoy, no a
      // leer una biografía. El desempate por id evita que dos filas de la misma
      // transacción (que comparten `fecha`) bailen entre recargas.
      .orderBy(desc(auditoriaReservas.fecha), desc(auditoriaReservas.id))
      .limit(limite);

    const numeros = await numerosDeHabitacion(tx, filas);

    return {
      reserva_id: reserva.id,
      total: filas.length,
      historial: filas.map((f) => ({
        id: f.id,
        accion: f.accion,
        origen: f.origen,
        fecha: fechaLocalISO(f.fecha, zonaHoraria),
        usuario_id: f.usuarioId,
        // El email como respaldo: `usuarios.nombre` es nullable y un "—" en la
        // columna de quién hizo el cambio es peor que un mail.
        usuario_nombre: f.usuarioNombre ?? f.usuarioEmail ?? null,
        cambios: mostrables(f.cambios, zonaHoraria, numeros),
      })),
    };
  },
);

/* ─────────── PRESENTACIÓN ─────────── */

/**
 * El JSON del "antes" convertido en algo legible.
 *
 * Un `cambios` corrupto devuelve lista vacía y no rompe la respuesta: el resto
 * del historial es justo lo que la persona necesita, y tirar un 500 por una fila
 * mal formada sería perder todo por una parte.
 */
function mostrables(
  crudo: string | null,
  zonaHoraria: string,
  numeros: Map<string, number>,
): CambioMostrable[] {
  if (!crudo) return [];

  let datos: unknown;
  try {
    datos = JSON.parse(crudo);
  } catch {
    return [];
  }

  if (typeof datos !== "object" || datos === null) return [];

  const salida: CambioMostrable[] = [];

  for (const [campo, valor] of Object.entries(datos as Record<string, unknown>)) {
    const etiqueta = ETIQUETAS[campo as CampoAuditado];
    // Un campo que ya no se audita (o que se renombró) no se inventa: se saltea.
    if (!etiqueta) continue;

    salida.push({
      campo: campo as CampoAuditado,
      etiqueta,
      anterior: presentar(campo as CampoAuditado, valor, zonaHoraria, numeros),
    });
  }

  return salida;
}

/**
 * Valor guardado ⇒ valor mostrable.
 *
 * Las fechas se guardan en UTC (instante sin ambigüedad) y se traducen recién
 * acá a la zona del hotel, con el mismo formato que devuelve el resto del
 * dominio de reservas.
 */
function presentar(
  campo: CampoAuditado,
  valor: unknown,
  zonaHoraria: string,
  numeros: Map<string, number>,
): ValorAuditado {
  if (valor === null || valor === undefined) return null;

  if (CAMPOS_FECHA.includes(campo) && typeof valor === "string") {
    const instante = new Date(valor);
    return Number.isNaN(instante.getTime())
      ? valor
      : fechaLocalISO(instante, zonaHoraria);
  }

  if (campo === "habitacionId" && typeof valor === "string") {
    const numero = numeros.get(valor);
    // Habitación que ya no existe: los primeros 8 caracteres del uuid, que es
    // lo mismo que hace el mensaje de conflicto de reservas.
    return numero !== undefined ? numero : valor.slice(0, 8);
  }

  if (
    typeof valor === "string" ||
    typeof valor === "number" ||
    typeof valor === "boolean"
  ) {
    return valor;
  }

  return String(valor);
}

/**
 * uuid de habitación ⇒ número, para las filas que cambiaron de habitación.
 *
 * Se consulta UNA vez y solo si hace falta: un hotel chico tiene 15 filas en
 * `habitaciones`, así que traerlas todas sale más barato que armar un IN con los
 * ids sueltos que aparezcan en los JSON.
 */
async function numerosDeHabitacion(
  tx: TenantDb,
  filas: { cambios: string | null }[],
): Promise<Map<string, number>> {
  const hayCambioDeHabitacion = filas.some((f) =>
    f.cambios?.includes('"habitacionId"'),
  );
  if (!hayCambioDeHabitacion) return new Map();

  const todas = await tx
    .select({ id: habitaciones.id, numero: habitaciones.numero })
    .from(habitaciones);

  return new Map<string, number>(todas.map((h) => [h.id, h.numero]));
}
