import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { usuarios } from "@/db/schema";
import { tokensPassword } from "@/db/schema";
import { hashearPassword } from "@/lib/auth";
import { rutaPublica, ErrorApi } from "@/lib/api";
import { limitar } from "@/lib/rate-limit";
import { hashearTokenRecuperacion } from "@/lib/recuperacion";

/*
 * Confirma el cambio de contraseña a partir del enlace del mail.
 *
 * `tokens_password` (como `usuarios` y `claves_api`) está fuera de RLS: esta
 * consulta corre antes de que exista cualquier sesión, así que el filtro por
 * hash + vencimiento + uso va explícito acá, sin red de contención de
 * Postgres debajo.
 */

const Restablecer = z.object({
  token: z.string().min(1, "Falta el token"),
  password: z
    .string()
    .min(10, "La contraseña necesita al menos 10 caracteres")
    .max(200),
});

const ENLACE_INVALIDO =
  "El enlace no es válido o ya venció. Pedí uno nuevo desde 'Olvidé mi contraseña'.";

export const POST = rutaPublica(async (req) => {
  const datos = Restablecer.parse(await req.json());

  // Por IP. El espacio de 32 bytes hace inviable adivinar un token a fuerza
  // bruta de todos modos, pero no cuesta nada limitar también esto.
  await limitar(req, "restablecer");

  const hash = hashearTokenRecuperacion(datos.token);

  const [fila] = await db
    .select({
      usuarioId: tokensPassword.usuarioId,
      expiraEn: tokensPassword.expiraEn,
      usadoEn: tokensPassword.usadoEn,
    })
    .from(tokensPassword)
    .where(eq(tokensPassword.hash, hash))
    .limit(1);

  // Un solo mensaje para las tres formas de fallar (no existe, vencido, ya
  // usado): distinguirlas no le sirve a quien está del otro lado, y sí le
  // serviría a alguien que esté probando tokens al azar.
  if (!fila || fila.usadoEn || fila.expiraEn.getTime() < Date.now()) {
    throw new ErrorApi(ENLACE_INVALIDO, 400);
  }

  const passwordHash = await hashearPassword(datos.password);

  await db.transaction(async (tx) => {
    await tx
      .update(usuarios)
      .set({ passwordHash })
      .where(eq(usuarios.id, fila.usuarioId));

    // Marca como usados TODOS los tokens pendientes del usuario, no sólo
    // éste: si había pedido dos o tres enlaces seguidos (cosa común: "no me
    // llegó, pido de nuevo"), usar uno no puede dejar los otros vivos y
    // utilizables después.
    await tx
      .update(tokensPassword)
      .set({ usadoEn: new Date() })
      .where(
        and(eq(tokensPassword.usuarioId, fila.usuarioId), isNull(tokensPassword.usadoEn)),
      );
  });

  return { ok: true };
});
