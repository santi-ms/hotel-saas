import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { hoteles, usuarios } from "@/db/schema";
import { verificarPassword, guardarSesion } from "@/lib/auth";
import { rutaPublica, ErrorApi } from "@/lib/api";
import { limitar } from "@/lib/rate-limit";

const Login = z.object({
  email: z.string().trim().toLowerCase().email("Email inválido"),
  password: z.string().min(1, "Falta la contraseña"),
});

/*
 * Ésta es la única consulta legítimamente cross-tenant del sistema: hay que
 * encontrar al usuario por email ANTES de saber a qué hotel pertenece. Por eso
 * usa `db` y no `withTenant`. Cualquier otro uso de `db` en una ruta de dominio
 * es un bug.
 */
export const POST = rutaPublica(async (req) => {
  const datos = Login.parse(await req.json());

  // Antes de mirar la contraseña: 10 intentos cada 15 min por IP y por email.
  await limitar(req, "login", datos.email);

  const [fila] = await db
    .select({
      id: usuarios.id,
      hotelId: usuarios.hotelId,
      email: usuarios.email,
      passwordHash: usuarios.passwordHash,
      rol: usuarios.rol,
      activo: usuarios.activo,
      hotelActivo: hoteles.activo,
    })
    .from(usuarios)
    .innerJoin(hoteles, eq(hoteles.id, usuarios.hotelId))
    .where(eq(usuarios.email, datos.email))
    .limit(1);

  /*
   * Si el email no existe igual se corre un bcrypt contra un hash descartable.
   * Sin esto, un email inexistente responde en ~1ms y uno real en ~200ms, y esa
   * diferencia deja enumerar qué cuentas existen en la plataforma.
   */
  const hashParaComparar =
    fila?.passwordHash ??
    "$2a$12$C6UzMDM.H6dfI/f/IKcEe.7bWQVDdKDPZ8sTzGZ9zXKJHtGZ8QW.6";

  const passwordOk = await verificarPassword(datos.password, hashParaComparar);

  // Mensaje idéntico en todos los casos: no se le dice al que prueba si falló
  // el email, la contraseña, o si la cuenta está desactivada.
  if (!fila || !passwordOk || !fila.activo || !fila.hotelActivo) {
    throw new ErrorApi("Credenciales incorrectas", 401);
  }

  await guardarSesion({
    usuarioId: fila.id,
    hotelId: fila.hotelId,
    rol: fila.rol,
    email: fila.email,
  });

  return { ok: true, rol: fila.rol, hotelId: fila.hotelId };
});
