import { eq } from "drizzle-orm";
import { z } from "zod";
import { actividades } from "@/db/schema";
import { rutaProtegida, ErrorApi } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import {
  asignadoEditable,
  descripcionEditable,
  estadoActividad,
  exigirUsuarioDelHotel,
  idActividad,
  leerBody,
  prioridadActividad,
  resolverVencimiento,
  serializarActividad,
  tituloActividad,
  vencimientoCrudo,
} from "../_comun";

/*
 * Detalle, edición y borrado de una tarea.
 *
 * AUTORIZACIÓN — decisión consciente de no endurecer: el original no tenía
 * ningún control de propiedad. `creado_por` se grababa pero jamás se usaba para
 * decidir nada, y `asignado_a` ni siquiera filtraba el listado: cualquier
 * empleado logueado ve, edita, reasigna y borra cualquier tarea, incluidas las
 * del dueño. Restringir el DELETE a dueño-o-autor, o filtrar el listado por
 * asignado, es un cambio de comportamiento que le cambia el día a la mucama que
 * hoy cierra tareas ajenas — se confirma con el dueño del producto, no se cuela
 * en un port. Lo único que sí cambia es el aislamiento entre hoteles, que lo
 * pone RLS: un id de otro hotel cae naturalmente en 404.
 *
 * El id es uuid y no un entero, así que el 422 "no es entero" de FastAPI se
 * reemplaza por la validación de uuid: sin ella el id crudo llega a Postgres y
 * un uuid malformado vuelve como 500 en vez de 422.
 */

const ParamId = z.object({ id: idActividad });

/*
 * CAMBIO DE SEMÁNTICA RESPECTO DEL ORIGINAL: allá el patrón era
 * `if data.X is not None`, o sea que null significaba "no cambiar" y por API
 * era IMPOSIBLE vaciar la descripción o desasignar a alguien. Acá se distingue
 * el campo ausente (no se toca) del campo con valor null (se borra), que es lo
 * que el operador espera cuando borra el textarea y guarda.
 *
 * Consecuencia para el panel viejo: hoy manda descripcion: null cuando el
 * textarea está vacío, y ahora eso efectivamente borra la descripción. Es el
 * comportamiento que el usuario cree que tiene desde siempre.
 *
 * OJO con asignado_a: el formulario también lo manda en null (no tiene selector
 * de usuario, es campo muerto en la UI), así que si alguien asignó la tarea por
 * API, editarla desde el panel ahora la desasigna. Mientras no haya selector no
 * cambia nada en la práctica; cuando se agregue, el form tiene que mandar el
 * valor actual y no null.
 *
 * `estado` y `prioridad` no son nulleables: la columna es NOT NULL y "poner el
 * estado en null" no quiere decir nada.
 */
const ActividadEditada = z.object({
  titulo: tituloActividad.optional(),
  descripcion: descripcionEditable,
  estado: estadoActividad.optional(),
  prioridad: prioridadActividad.optional(),
  // El "" sigue siendo el sentinel de borrado del PUT original, y ahora null
  // hace lo mismo.
  fecha_vencimiento: vencimientoCrudo.nullish(),
  asignado_a: asignadoEditable,
});

export const GET = rutaProtegida<{ id: string }>(async ({ params, sesion, tx }) => {
  const { id } = ParamId.parse(params);

  const [actividad] = await tx
    .select()
    .from(actividades)
    .where(eq(actividades.id, id))
    .limit(1);

  if (!actividad) throw new ErrorApi("Actividad no encontrada", 404);

  const { zonaHoraria } = await configHotel(tx, sesion.hotelId);

  // Objeto pelado, sin envoltorio {mensaje, actividad}: es la forma que
  // devolvía el original.
  return serializarActividad(actividad, zonaHoraria);
});

export const PUT = rutaProtegida<{ id: string }>(async ({ req, params, sesion, tx }) => {
  const { id } = ParamId.parse(params);
  const datos = ActividadEditada.parse(await leerBody(req));

  const [actividad] = await tx
    .select()
    .from(actividades)
    .where(eq(actividades.id, id))
    .limit(1);

  if (!actividad) throw new ErrorApi("Actividad no encontrada", 404);

  const { zonaHoraria } = await configHotel(tx, sesion.hotelId);

  if (datos.asignado_a) {
    await exigirUsuarioDelHotel(tx, sesion.hotelId, datos.asignado_a);
  }

  const cambios: Partial<typeof actividades.$inferInsert> = {};
  if (datos.titulo !== undefined) cambios.titulo = datos.titulo;
  if (datos.descripcion !== undefined) cambios.descripcion = datos.descripcion;
  if (datos.estado !== undefined) cambios.estado = datos.estado;
  if (datos.prioridad !== undefined) cambios.prioridad = datos.prioridad;
  if (datos.asignado_a !== undefined) cambios.asignadoA = datos.asignado_a;

  const vencimiento = resolverVencimiento(datos.fecha_vencimiento, zonaHoraria);
  if (vencimiento !== undefined) cambios.fechaVencimiento = vencimiento;

  /*
   * Body {} vacío: el original devolvía 200 sin tocar nada y el panel viejo se
   * apoya en eso. Se corta antes del UPDATE porque Drizzle rechaza un set()
   * sin columnas.
   *
   * No se escribe ninguna marca de "actualizado": la tabla no tiene columna
   * para eso, ni en el original ni acá. Tampoco hay máquina de estados (se
   * puede volver de "completada" a "pendiente") ni aviso al nuevo asignado:
   * serían side effects nuevos y este es un port.
   */
  let actualizada = actividad;

  if (Object.keys(cambios).length > 0) {
    [actualizada] = await tx
      .update(actividades)
      .set(cambios)
      .where(eq(actividades.id, id))
      .returning();
  }

  return {
    mensaje: "Actividad actualizada correctamente",
    actividad: serializarActividad(actualizada, zonaHoraria),
  };
});

export const DELETE = rutaProtegida<{ id: string }>(async ({ params, tx }) => {
  const { id } = ParamId.parse(params);

  // Borrado físico, igual que el original: no hay baja lógica ni papelera, y
  // nada referencia a `actividades`, así que no hay FK que bloquee. El
  // returning() ahorra el SELECT previo y sigue dando el 404 cuando el id no
  // existe (o es de otro hotel, que por RLS es lo mismo).
  const [borrada] = await tx
    .delete(actividades)
    .where(eq(actividades.id, id))
    .returning({ id: actividades.id });

  if (!borrada) throw new ErrorApi("Actividad no encontrada", 404);

  return { mensaje: "Actividad eliminada correctamente" };
});
