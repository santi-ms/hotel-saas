import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { usuarios } from "@/db/schema";
import { hashearPassword } from "@/lib/auth";
import { rutaProtegida, ErrorApi } from "@/lib/api";

/*
 * Alta de empleados.
 *
 * Reemplaza al POST /registro abierto del original. Diferencias:
 *   - Exige sesión de dueño (soloDueño: true).
 *   - El hotel sale de la sesión, no del body: un dueño no puede crear
 *     usuarios en el hotel de otro ni mandándolo explícitamente.
 *   - El rol está fijo en "empleado". Los dueños se crean solo por signup.
 *
 * OJO: la tabla `usuarios` no está bajo RLS (ver drizzle/0001_rls.sql), así que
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

export const PATCH = rutaProtegida(
  async ({ req, sesion }) => {
    const { id, activo } = z
      .object({ id: z.string().uuid(), activo: z.boolean() })
      .parse(await req.json());

    if (id === sesion.usuarioId) {
      throw new ErrorApi("No podés desactivar tu propia cuenta", 400);
    }

    const [actualizado] = await db
      .update(usuarios)
      .set({ activo })
      // El AND con hotelId es lo que impide desactivar usuarios de otro hotel
      // mandando un UUID ajeno.
      .where(and(eq(usuarios.id, id), eq(usuarios.hotelId, sesion.hotelId)))
      .returning({ id: usuarios.id, activo: usuarios.activo });

    if (!actualizado) throw new ErrorApi("Usuario no encontrado", 404);
    return actualizado;
  },
  { soloDueño: true },
);
