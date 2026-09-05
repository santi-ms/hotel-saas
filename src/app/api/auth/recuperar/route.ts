import { after } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { hoteles, usuarios } from "@/db/schema";
import { tokensPassword } from "@/db/schema";
import { rutaPublica } from "@/lib/api";
import { limitar } from "@/lib/rate-limit";
import { DURACION_TOKEN_MS, generarTokenRecuperacion } from "@/lib/recuperacion";
import { enviarCorreo, escaparHtml } from "@/lib/correo";

/*
 * Pedido de recuperación de contraseña.
 *
 * LO QUE MÁS IMPORTA ACÁ: la respuesta es SIEMPRE la misma, exista la cuenta
 * o no. Si dijera "no encontramos esa cuenta" para el caso negativo, cualquiera
 * podría usar este endpoint para averiguar qué emails son clientes de la
 * plataforma, probando uno por uno. Por eso no hay early return ni diferencia
 * de status entre "existe" y "no existe": la única rama que cambia (mandar o
 * no el mail) pasa después de decidir la respuesta, nunca antes.
 *
 * Y el cuerpo igual no alcanza: el RELOJ también contesta. El envío del mail es
 * una llamada HTTPS a Resend de varios cientos de milisegundos. Si se esperara
 * adentro del request, un email que existe tardaría ~600 ms y uno que no ~40 ms,
 * y esa diferencia es un enumerador tan bueno como el mensaje de error que se
 * evitó con tanto cuidado — es la misma trampa que el login esquiva corriendo un
 * bcrypt contra un hash descartable. Por eso el envío va adentro de after():
 * Next manda la respuesta y recién después ejecuta el callback, así que las dos
 * ramas terminan de responder en el mismo tiempo.
 */

const Recuperar = z.object({
  email: z.string().trim().toLowerCase().email("Email inválido"),
});

const RESPUESTA_GENERICA = {
  ok: true as const,
  mensaje: "Si hay una cuenta con ese email, te mandamos un enlace para recuperarla.",
};

export const POST = rutaPublica(async (req) => {
  const datos = Recuperar.parse(await req.json());

  // Por IP y por email: sin esto, cualquiera podría hacer que la plataforma
  // le mande correos en cadena a una casilla ajena.
  await limitar(req, "recuperar", datos.email);

  const [fila] = await db
    .select({
      id: usuarios.id,
      nombre: usuarios.nombre,
      email: usuarios.email,
      activo: usuarios.activo,
      hotelNombre: hoteles.nombre,
      hotelActivo: hoteles.activo,
    })
    .from(usuarios)
    .innerJoin(hoteles, eq(hoteles.id, usuarios.hotelId))
    .where(eq(usuarios.email, datos.email))
    .limit(1);

  if (fila && fila.activo && fila.hotelActivo) {
    const { token, hash } = generarTokenRecuperacion();

    await db.insert(tokensPassword).values({
      usuarioId: fila.id,
      hash,
      expiraEn: new Date(Date.now() + DURACION_TOKEN_MS),
    });

    // req.nextUrl.origin y no una variable de entorno nueva: ya viene bien
    // armado con el host real de la request (Vercel incluido) y es un
    // requisito menos para poner en producción.
    const enlace = new URL("/restablecer", req.nextUrl.origin);
    enlace.searchParams.set("token", token);

    const nombre = fila.nombre?.trim();
    const saludo = nombre ? `Hola, ${nombre}.` : "Hola.";
    const saludoHtml = nombre ? `Hola, ${escaparHtml(nombre)}.` : "Hola.";
    const hotelHtml = escaparHtml(fila.hotelNombre);

    // Fuera del camino de la respuesta (ver el comentario de arriba). Si el
    // envío falla, enviarCorreo ya lo loguea y no tira: el token quedó guardado
    // y la persona puede pedir otro enlace.
    after(async () => {
      await enviarCorreo({
        para: fila.email,
        asunto: `Recuperar contraseña — ${fila.hotelNombre}`,
        texto:
          `${saludo}\n\n` +
          `Recibimos un pedido para restablecer la contraseña de tu cuenta en ${fila.hotelNombre}.\n\n` +
          "Para elegir una nueva, entrá a este enlace (vence en una hora):\n" +
          `${enlace.toString()}\n\n` +
          "Si no fuiste vos, ignorá este mensaje: tu contraseña actual sigue funcionando.",
        html:
          `<p>${saludoHtml}</p>` +
          `<p>Recibimos un pedido para restablecer la contraseña de tu cuenta en <strong>${hotelHtml}</strong>.</p>` +
          "<p>Para elegir una nueva, entrá a este enlace (vence en una hora):</p>" +
          `<p><a href="${enlace.toString()}">${enlace.toString()}</a></p>` +
          "<p>Si no fuiste vos, ignorá este mensaje: tu contraseña actual sigue funcionando.</p>",
      });
    });
  }

  return RESPUESTA_GENERICA;
});
