import { and, asc, eq, ilike, or, type SQL } from "drizzle-orm";
import { z } from "zod";
import { clientes } from "@/db/schema";
import { rutaProtegida, ErrorApi } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import {
  celularCliente,
  columnasCliente,
  dniObligatorio,
  emailOpcional,
  nombreCliente,
  patenteOpcional,
  serializarCliente,
} from "./_comun";

/*
 * Alta manual y listado de clientes (pantalla "Registrar Cliente").
 *
 * Como en la plantilla de habitaciones, no hay ningún
 * where(eq(clientes.hotelId, …)): `tx` sale de withTenant() y RLS filtra solo.
 * Acá eso además tapa una fuga: en el original el chequeo de DNI duplicado
 * consultaba la tabla entera, así que en multi-tenant un hotel se enteraría por
 * el mensaje de error de que otro hotel tiene cargado ese documento.
 *
 * Los dos endpoints quedan abiertos a empleados, igual que el original.
 */

const NuevoCliente = z.object({
  nombre: nombreCliente,
  dni: dniObligatorio,
  celular: celularCliente,
  patente: patenteOpcional,
  email: emailOpcional,
});

/*
 * Todo opcional: sin query params el endpoint devuelve exactamente lo que
 * devolvía antes. La búsqueda del panel viejo es 100% en memoria y sigue
 * funcionando igual.
 */
const Consulta = z.object({
  buscar: z.string().trim().max(80).nullish(),
  origen: z.enum(["manual", "web", "whatsapp"]).nullish(),
  limite: z.coerce.number().int().positive().max(1000).optional(),
  offset: z.coerce.number().int().nonnegative().optional(),
});

export const GET = rutaProtegida(async ({ req, sesion, tx }) => {
  const url = new URL(req.url);

  const datos = Consulta.parse({
    buscar: url.searchParams.get("buscar"),
    origen: url.searchParams.get("origen"),
    // searchParams.get devuelve null cuando falta y z.coerce.number() lo
    // convertiría en 0; con undefined el campo queda realmente ausente.
    limite: url.searchParams.get("limite") ?? undefined,
    offset: url.searchParams.get("offset") ?? undefined,
  });

  const filtros: (SQL | undefined)[] = [];
  const termino = datos.buscar || null;

  if (termino) {
    // % y _ son comodines de LIKE: sin escaparlos, buscar "100%" devuelve
    // media tabla.
    const patron = `%${termino.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    filtros.push(
      or(
        ilike(clientes.nombre, patron),
        ilike(clientes.dni, patron),
        ilike(clientes.celular, patron),
        ilike(clientes.patente, patron),
        ilike(clientes.email, patron),
      ),
    );
  }

  if (datos.origen) filtros.push(eq(clientes.origen, datos.origen));

  let consulta = tx
    .select(columnasCliente)
    .from(clientes)
    .where(and(...filtros))
    // El original no tenía ORDER BY. En Postgres el orden sin ORDER BY cambia
    // después de cada UPDATE, así que editar un cliente lo movía de lugar en la
    // tabla del panel. Se corrigió ordenando por nombre.
    .orderBy(asc(clientes.nombre))
    .$dynamic();

  if (datos.limite !== undefined) consulta = consulta.limit(datos.limite);
  if (datos.offset !== undefined) consulta = consulta.offset(datos.offset);

  const { zonaHoraria } = await configHotel(tx, sesion.hotelId);
  const filas = await consulta;

  // Array plano, sin envoltorio ni { total }: el frontend lee la respuesta como
  // array directo.
  return filas.map((f) => serializarCliente(f, zonaHoraria));
});

export const POST = rutaProtegida(async ({ req, sesion, tx }) => {
  const datos = NuevoCliente.parse(await req.json());

  /*
   * Paridad con el original: en el alta manual, un DNI ya cargado se rechaza
   * aunque el celular sea otro. La restricción de la base es más permisiva a
   * propósito — (hotelId, dni, celular) — porque los canales automáticos sí
   * necesitan poder crear un homónimo con otro teléfono, pero eso no es esta
   * pantalla.
   */
  const [duplicado] = await tx
    .select({ id: clientes.id })
    .from(clientes)
    .where(eq(clientes.dni, datos.dni))
    .limit(1);

  if (duplicado) throw new ErrorApi("Ya existe un cliente con ese DNI", 409);

  const [creado] = await tx
    .insert(clientes)
    .values({
      // Del body nunca sale ni el id (lo genera la base) ni el hotel: el
      // original aceptaba la PK desde el JSON.
      hotelId: sesion.hotelId,
      nombre: datos.nombre,
      dni: datos.dni,
      celular: datos.celular,
      patente: datos.patente,
      email: datos.email,
      // Esta ruta es el alta de mostrador y nada más. El origen se impone para
      // que nadie se haga pasar por la web ni por el bot.
      origen: "manual",
    })
    .returning(columnasCliente);

  const { zonaHoraria } = await configHotel(tx, sesion.hotelId);

  // El original devolvía solo { mensaje } y obligaba al frontend a volver a
  // pedir la lista entera. Se agregan `id` y `cliente`: es aditivo, el panel
  // viejo ignora las claves que no conoce.
  return {
    mensaje: "Cliente registrado correctamente",
    id: creado.id,
    cliente: serializarCliente(creado, zonaHoraria),
  };
});
