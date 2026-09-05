import { randomInt } from "node:crypto";
import { after } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { usuarios } from "@/db/schema";
import { hashearPassword } from "@/lib/auth";
import { rutaProtegida, ErrorApi } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import { enviarCorreo, escaparHtml } from "@/lib/correo";
import { POLITICAS, registrarIntento } from "@/lib/rate-limit";

/*
 * El dueño le reinicia la contraseña a un empleado.
 *
 * EL PROBLEMA QUE RESUELVE: hasta acá la contraseña de un empleado la tipeaba
 * el dueño al darlo de alta y no se podía cambiar nunca más desde esta
 * pantalla. En la práctica eso termina siempre igual: una sola contraseña que
 * saben todos, que nadie cambia cuando alguien renuncia, y que el dueño no
 * puede resetear sin llamar por teléfono a quien programó el sistema.
 *
 * Se devuelve una contraseña TEMPORAL en claro, una única vez, para que el
 * dueño se la pase. Es la única variante que funciona sin configurar nada: no
 * depende de que ande el correo ni de que el empleado tenga acceso a su casilla
 * (en un hotel, muchas veces el email del empleado lo lee el dueño). Después
 * cada uno cambia la suya desde Mi cuenta, con POST /api/auth/password.
 *
 * Por correo se manda solo el AVISO de que se reinició, nunca la contraseña:
 * cuando falta RESEND_API_KEY, enviarCorreo() imprime el mensaje entero en la
 * consola del servidor, y una contraseña en claro en los logs es exactamente lo
 * que se está tratando de evitar. El aviso igual sirve: si a alguien le
 * reinician la contraseña y no la pidió, se entera.
 *
 * OJO con `usuarios`: está fuera de RLS (ver drizzle/siempre/aislamiento.sql), así que el
 * WHERE por hotelId va explícito en cada consulta. Sin eso, un UUID de otro
 * hotel alcanzaría para tomarle la cuenta a un usuario ajeno.
 */

type Params = { id: string };

const idUsuario = z.string().uuid("Identificador de usuario inválido");

/*
 * Alfabeto sin 0/O, 1/l/I ni ñ: esta contraseña se dicta en voz alta, se copia
 * a mano en un papel o se manda por WhatsApp, y un cero que se lee como O es un
 * llamado más al soporte que no existe.
 *
 * 12 caracteres de 56 posibles son ~70 bits de entropía, de sobra para algo que
 * además está pensado para durar hasta el primer ingreso. Van en tres grupos de
 * cuatro porque así se dicta sin perder la cuenta.
 */
const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
const GRUPOS = 3;
const LARGO_GRUPO = 4;

function generarPasswordTemporal(): string {
  const grupos: string[] = [];

  for (let grupo = 0; grupo < GRUPOS; grupo++) {
    let letras = "";
    for (let i = 0; i < LARGO_GRUPO; i++) {
      // randomInt del módulo crypto, no Math.random: es aleatoriedad
      // criptográfica y además sin el sesgo que mete un módulo sobre el largo
      // del alfabeto.
      letras += ALFABETO[randomInt(ALFABETO.length)];
    }
    grupos.push(letras);
  }

  return grupos.join("-");
}

export const POST = rutaProtegida<Params>(
  async ({ sesion, tx, params }) => {
    const id = idUsuario.parse(params.id);

    /*
     * Cada reinicio cuesta un bcrypt de coste 12 (unos cientos de ms). Sin
     * límite, una sesión de dueño robada podría usarse para tener el servidor
     * ocupado, y de paso el contador deja rastro de un dueño reiniciando
     * contraseñas en cadena.
     */
    await registrarIntento(
      `password-reset:dueño:${sesion.usuarioId}`,
      POLITICAS.password,
    );

    if (id === sesion.usuarioId) {
      /*
       * Con la sesión abierta no hace falta una temporal: en Mi cuenta la
       * cambia por la que quiera. Dejarlo pasar solo lograría que el dueño ande
       * dando vueltas con una contraseña generada que no eligió.
       */
      throw new ErrorApi(
        "Para cambiar tu propia contraseña andá a Mi cuenta: ahí elegís la que " +
          "vos quieras.",
        400,
      );
    }

    const enMiHotel = and(
      eq(usuarios.id, id),
      eq(usuarios.hotelId, sesion.hotelId),
    );

    const [objetivo] = await db
      .select({
        id: usuarios.id,
        nombre: usuarios.nombre,
        email: usuarios.email,
        activo: usuarios.activo,
      })
      .from(usuarios)
      .where(enMiHotel)
      .limit(1);

    if (!objetivo) throw new ErrorApi("Usuario no encontrado", 404);

    /*
     * Reiniciarle la contraseña a alguien desactivado no lo deja entrar (el
     * login exige activo), así que la contraseña nueva no serviría para nada y
     * el dueño creería que sí. Se dice qué falta hacer primero.
     */
    if (!objetivo.activo) {
      throw new ErrorApi(
        "Esa persona está desactivada: no puede entrar al sistema aunque le " +
          "cambies la contraseña. Activala primero.",
        409,
      );
    }

    const temporal = generarPasswordTemporal();
    const passwordHash = await hashearPassword(temporal);

    const [actualizado] = await db
      .update(usuarios)
      .set({ passwordHash })
      .where(enMiHotel)
      .returning({ id: usuarios.id });

    // Si entre la lectura y el UPDATE alguien borró la fila, el returning viene
    // vacío: sin esto se devolvería una contraseña temporal de una cuenta que
    // ya no existe.
    if (!actualizado) throw new ErrorApi("Usuario no encontrado", 404);

    /*
     * DE ACÁ PARA ABAJO NADA PUEDE TIRAR.
     *
     * La contraseña YA cambió en la base y el objeto que se devuelve es la
     * única copia en claro que va a existir. Si algo de la preparación del
     * aviso reventara —configHotel no encuentra el hotel, after() no se puede
     * registrar—, manejarError contestaría 4xx/500 y el dueño se quedaría sin
     * la contraseña de una cuenta a la que ya le rompimos la anterior: el
     * empleado no puede entrar y nadie sabe con qué. Por eso el aviso entero,
     * incluida su preparación, va adentro de un try: falla el aviso, no la
     * operación.
     *
     * El envío en sí va adentro de after(): Next manda la respuesta y recién
     * después ejecuta el callback, así que el llamado HTTPS a Resend no le suma
     * medio segundo a la pantalla.
     */
    try {
      const { nombre: nombreHotel } = await configHotel(tx, sesion.hotelId);

      const destinatario = objetivo.email;
      const nombreEmpleado = objetivo.nombre?.trim();
      const saludo = nombreEmpleado ? `Hola, ${nombreEmpleado}.` : "Hola.";
      const saludoHtml = nombreEmpleado
        ? `Hola, ${escaparHtml(nombreEmpleado)}.`
        : "Hola.";
      const hotelHtml = escaparHtml(nombreHotel);

      after(async () => {
        try {
          await enviarCorreo({
            para: destinatario,
            asunto: `Te reiniciaron la contraseña — ${nombreHotel}`,
            texto:
              `${saludo}\n\n` +
              `El dueño de ${nombreHotel} reinició la contraseña de tu cuenta, ` +
              "así que la anterior dejó de funcionar.\n\n" +
              "La contraseña nueva te la pasa él en persona: por seguridad no " +
              "viaja en este mensaje. Apenas entres, cambiala por una tuya desde " +
              "Mi cuenta.\n\n" +
              "Si no esperabas esto, avisale al dueño del hotel.",
            html:
              `<p>${saludoHtml}</p>` +
              `<p>El dueño de <strong>${hotelHtml}</strong> reinició la contraseña ` +
              "de tu cuenta, así que la anterior dejó de funcionar.</p>" +
              "<p>La contraseña nueva te la pasa él en persona: por seguridad no " +
              "viaja en este mensaje. Apenas entres, cambiala por una tuya desde " +
              "<strong>Mi cuenta</strong>.</p>" +
              "<p>Si no esperabas esto, avisale al dueño del hotel.</p>",
          });
        } catch (error) {
          console.error(
            "[usuarios] no se pudo avisar por correo del reinicio de contraseña:",
            error,
          );
        }
      });
    } catch (error) {
      console.error(
        "[usuarios] no se pudo preparar el aviso del reinicio de contraseña " +
          "(la contraseña sí se cambió):",
        error,
      );
    }

    return {
      // La contraseña en claro sale de acá una sola vez y no se guarda en
      // ningún lado: en la base queda únicamente el hash de bcrypt.
      password: temporal,
      usuario: {
        id: objetivo.id,
        nombre: objetivo.nombre,
        email: objetivo.email,
      },
    };
  },
  { soloDueño: true },
);
