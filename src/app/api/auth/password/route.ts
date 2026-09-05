import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { usuarios } from "@/db/schema";
import { hashearPassword, verificarPassword } from "@/lib/auth";
import { rutaProtegida, ErrorApi } from "@/lib/api";
import { POLITICAS, registrarIntento } from "@/lib/rate-limit";

/*
 * Cambio de la propia contraseña, con sesión. Sirve para dueño y empleado por
 * igual: no lleva `soloDueño`, cada uno cambia la suya.
 *
 * No usa el `tx` de rutaProtegida: `usuarios` está fuera de RLS (se consulta
 * en el login antes de saber quién es quien llama), así que también acá el
 * filtro va explícito — por `sesion.usuarioId`, nunca por nada que venga del
 * body.
 *
 * Y por `sesion.hotelId` además del id. Con `usuarios` fuera de RLS no hay red
 * de contención de Postgres debajo: la regla de la casa es que TODA consulta a
 * esas tablas lleve el hotel de la sesión en el WHERE, aunque el id alcance por
 * ser único. Si algún día `usuarios.id` deja de ser la clave (una tabla
 * `membresias`, un id reciclado, un merge de bases), el filtro sigue puesto en
 * vez de haber que acordarse de agregarlo.
 */

const CambiarPassword = z.object({
  actual: z.string().min(1, "Falta la contraseña actual"),
  nueva: z
    .string()
    .min(10, "La contraseña nueva necesita al menos 10 caracteres")
    .max(200),
});

export const POST = rutaProtegida(async ({ req, sesion }) => {
  const datos = CambiarPassword.parse(await req.json());

  // Se registra el intento ANTES de comparar nada, igual que en el login: así
  // alguien con la sesión (robada o compartida) no puede usar esto para
  // adivinar la contraseña actual a fuerza bruta sin que cuente como intento.
  await registrarIntento(`password:usuario:${sesion.usuarioId}`, POLITICAS.password);

  const soyYo = and(
    eq(usuarios.id, sesion.usuarioId),
    eq(usuarios.hotelId, sesion.hotelId),
  );

  const [fila] = await db
    .select({ passwordHash: usuarios.passwordHash })
    .from(usuarios)
    .where(soyYo)
    .limit(1);

  const actualOk = fila ? await verificarPassword(datos.actual, fila.passwordHash) : false;

  if (!actualOk) {
    /*
     * 400 y no 401 a propósito. src/lib/cliente-api.ts trata CUALQUIER 401
     * como sesión vencida y fuerza una navegación dura a /login — correcto
     * cuando la cookie es inválida, un desastre acá: la persona escribe mal
     * su contraseña actual y el sistema la echa del panel en vez de mostrarle
     * el error en esta misma pantalla.
     */
    throw new ErrorApi("La contraseña actual no es correcta", 400);
  }

  const passwordHash = await hashearPassword(datos.nueva);

  await db.update(usuarios).set({ passwordHash }).where(soyYo);

  return { ok: true };
});
