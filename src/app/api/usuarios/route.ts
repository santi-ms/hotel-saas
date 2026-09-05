import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { usuarios } from "@/db/schema";
import { hashearPassword, type Sesion } from "@/lib/auth";
import { rutaProtegida, ErrorApi } from "@/lib/api";

/*
 * Listado, alta y edición de empleados.
 *
 * Reemplaza al POST /registro abierto del original. Diferencias:
 *   - Exige sesión de dueño (soloDueño: true).
 *   - El hotel sale de la sesión, no del body: un dueño no puede crear
 *     usuarios en el hotel de otro ni mandándolo explícitamente.
 *   - El rol está fijo en "empleado". Los dueños se crean solo por signup.
 *
 * OJO: la tabla `usuarios` no está bajo RLS (ver drizzle/siempre/aislamiento.sql), así que
 * acá el filtro por hotelId es obligatorio y explícito en cada query. No hay
 * red de contención abajo.
 */

const NuevoEmpleado = z.object({
  nombre: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email("Email inválido"),
  password: z
    .string()
    .min(10, "La contraseña necesita al menos 10 caracteres")
    .max(200),
});

export const GET = rutaProtegida(
  async ({ sesion, tx }) => {
    return tx
      .select({
        id: usuarios.id,
        nombre: usuarios.nombre,
        email: usuarios.email,
        rol: usuarios.rol,
        activo: usuarios.activo,
        creadoEn: usuarios.creadoEn,
      })
      .from(usuarios)
      .where(eq(usuarios.hotelId, sesion.hotelId));
  },
  { soloDueño: true },
);

export const POST = rutaProtegida(
  async ({ req, sesion }) => {
    const datos = NuevoEmpleado.parse(await req.json());

    // El email es único global, así que la colisión se chequea sin filtrar por
    // hotel — si está tomado en otro hotel, tampoco sirve acá.
    const [existente] = await db
      .select({ id: usuarios.id })
      .from(usuarios)
      .where(eq(usuarios.email, datos.email))
      .limit(1);

    if (existente) {
      throw new ErrorApi("Ese email ya está en uso", 409);
    }

    const [empleado] = await db
      .insert(usuarios)
      .values({
        hotelId: sesion.hotelId, // de la sesión, nunca del body
        email: datos.email,
        nombre: datos.nombre,
        passwordHash: await hashearPassword(datos.password),
        rol: "empleado", // impuesto, no recibido
      })
      .returning({
        id: usuarios.id,
        nombre: usuarios.nombre,
        email: usuarios.email,
        rol: usuarios.rol,
      });

    return empleado;
  },
  { soloDueño: true },
);

/*
 * Edición de un empleado: nombre, email y alta/baja. Los tres opcionales, se
 * cambia solo lo que viene.
 *
 * `rol` NO está en el esquema y el objeto es ESTRICTO: un body con
 * {"rol": "dueño"} no se ignora en silencio, se rechaza con 422. Es el agujero
 * exacto que tenía el /registro del sistema original, y prefiero que quien lo
 * intente reciba un error antes que quedarse pensando que quizás funcionó. Que
 * un empleado se vuelva dueño no es una edición: sería regalar la
 * administración del hotel desde una pantalla de ABM.
 */
const CambioEmpleado = z
  .strictObject({
    id: z.string().uuid(),
    nombre: z.string().trim().min(2, "El nombre es muy corto").max(80).optional(),
    email: z.string().trim().toLowerCase().email("Email inválido").optional(),
    activo: z.boolean().optional(),
  })
  .refine(
    (d) =>
      d.nombre !== undefined || d.email !== undefined || d.activo !== undefined,
    "No mandaste ningún cambio",
  );

/*
 * Las dos formas de dejar un hotel sin nadie que pueda administrarlo.
 *
 * Se verifican acá, en el servidor, y no solo escondiendo botones: la pantalla
 * los esconde igual, pero un PATCH hecho a mano no pasa por la pantalla.
 */
async function verificarBajaSegura(
  objetivo: { id: string; rol: "dueño" | "empleado"; activo: boolean },
  sesion: Sesion,
): Promise<void> {
  if (objetivo.id === sesion.usuarioId) {
    throw new ErrorApi(
      "No podés desactivar tu propia cuenta: perderías el acceso en el acto.",
      400,
    );
  }

  if (objetivo.rol !== "dueño" || !objetivo.activo) return;

  /*
   * Queda el caso raro pero fatal: un dueño desactivado cuya sesión todavía no
   * venció (desactivar no invalida la cookie que ya está emitida) desactivando
   * al único dueño que sigue activo. El hotel quedaría sin ninguna cuenta capaz
   * de dar de alta usuarios, y no hay pantalla que lo arregle: haría falta
   * entrar a la base a mano, que es justo lo que este producto no puede pedir.
   */
  const [{ total }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(usuarios)
    .where(
      and(
        eq(usuarios.hotelId, sesion.hotelId),
        eq(usuarios.rol, "dueño"),
        eq(usuarios.activo, true),
      ),
    );

  if (total <= 1) {
    throw new ErrorApi(
      "Es el único dueño activo del hotel. Si lo desactivás nadie puede " +
        "volver a administrar la cuenta.",
      409,
    );
  }
}

export const PATCH = rutaProtegida(
  async ({ req, sesion }) => {
    const datos = CambioEmpleado.parse(await req.json());

    // El AND con hotelId es lo que impide tocar usuarios de otro hotel mandando
    // un UUID ajeno. Va en TODAS las consultas de acá, no solo en el UPDATE.
    const enMiHotel = and(
      eq(usuarios.id, datos.id),
      eq(usuarios.hotelId, sesion.hotelId),
    );

    const [objetivo] = await db
      .select({
        id: usuarios.id,
        email: usuarios.email,
        rol: usuarios.rol,
        activo: usuarios.activo,
      })
      .from(usuarios)
      .where(enMiHotel)
      .limit(1);

    if (!objetivo) throw new ErrorApi("Usuario no encontrado", 404);

    if (datos.activo === false) await verificarBajaSegura(objetivo, sesion);

    /*
     * El email es único GLOBAL (ver el índice en schema.ts), así que la colisión
     * se busca sin filtrar por hotel: si está tomado en otro hotel, tampoco
     * sirve acá. Mismo criterio que el POST.
     *
     * El unique de la base igual atrapa la carrera entre dos pedidos
     * simultáneos, y api.ts la traduce a un 409 entendible. Esto es para dar el
     * mensaje bueno en el caso normal.
     */
    if (datos.email !== undefined && datos.email !== objetivo.email) {
      const [tomado] = await db
        .select({ id: usuarios.id })
        .from(usuarios)
        .where(eq(usuarios.email, datos.email))
        .limit(1);

      if (tomado) throw new ErrorApi("Ese email ya está en uso", 409);
    }

    const [actualizado] = await db
      .update(usuarios)
      .set({
        ...(datos.nombre !== undefined ? { nombre: datos.nombre } : {}),
        ...(datos.email !== undefined ? { email: datos.email } : {}),
        ...(datos.activo !== undefined ? { activo: datos.activo } : {}),
      })
      .where(enMiHotel)
      .returning({
        id: usuarios.id,
        nombre: usuarios.nombre,
        email: usuarios.email,
        rol: usuarios.rol,
        activo: usuarios.activo,
      });

    if (!actualizado) throw new ErrorApi("Usuario no encontrado", 404);
    return actualizado;
  },
  { soloDueño: true },
);
