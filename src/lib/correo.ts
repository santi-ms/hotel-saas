import { Resend } from "resend";

/*
 * Envío de correo transaccional (recuperación de contraseña, por ahora).
 *
 * Resend porque es la opción con menos fricción para un SaaS chico: sin
 * servidor SMTP propio y una librería de un solo método.
 *
 * DECISIÓN A PROPÓSITO: si falta RESEND_API_KEY, esta función NO falla. En
 * cambio imprime el contenido completo por consola con un aviso bien visible.
 * Dos motivos:
 *   1. En desarrollo nadie quiere crear una cuenta de Resend sólo para probar
 *      "olvidé mi contraseña" — el enlace queda ahí, en la terminal.
 *   2. En producción, si quien despliega se olvidó la variable, el flujo
 *      entero (menos el mail) sigue andando y el log lo delata al instante,
 *      en vez de que cada pedido de recuperación reviente con un 500 opaco.
 *
 * La inicialización es perezosa por el mismo motivo que db/index.ts: si se
 * validara al importar el módulo, `next build` fallaría en cualquier entorno
 * sin la variable cargada todavía.
 */

export type Correo = {
  para: string;
  asunto: string;
  html: string;
  /** Alternativa en texto plano, para clientes de correo que no rendericen HTML. */
  texto: string;
};

let clienteCache: Resend | null = null;

function obtenerCliente(): Resend | null {
  const clave = process.env.RESEND_API_KEY;
  if (!clave) return null;
  if (!clienteCache) clienteCache = new Resend(clave);
  return clienteCache;
}

export async function enviarCorreo(correo: Correo): Promise<void> {
  const cliente = obtenerCliente();

  if (!cliente) {
    console.warn(
      "\n[correo] RESEND_API_KEY no está configurada: el correo de abajo NO " +
        "se mandó de verdad, sólo se imprime acá. En producción esta variable " +
        "es obligatoria — sin ella nadie recibe el enlace y queda afuera del " +
        "sistema.\n" +
        `  Para:    ${correo.para}\n` +
        `  Asunto:  ${correo.asunto}\n` +
        "  ------------------------------------------------------------\n" +
        correo.texto
          .split("\n")
          .map((linea) => "  " + linea)
          .join("\n") +
        "\n  ------------------------------------------------------------\n",
    );
    return;
  }

  const desde = process.env.CORREO_DESDE;
  if (!desde) {
    // Mismo criterio: no tirar la operación abajo por una variable que falta,
    // pero dejarlo bien visible en el log de producción.
    console.error(
      `[correo] Falta CORREO_DESDE: no se pudo enviar el correo a ${correo.para}.`,
    );
    return;
  }

  const { error } = await cliente.emails.send({
    from: desde,
    to: correo.para,
    subject: correo.asunto,
    html: correo.html,
    text: correo.texto,
  });

  if (error) {
    // No se relanza como ErrorApi: si Resend está caído, el pedido de
    // recuperación ya quedó guardado en la base (el enlace es válido), así
    // que romper la respuesta acá sólo confundiría más. Queda en el log para
    // notar la falla del proveedor.
    console.error("[correo] Resend no pudo enviar el mensaje:", error);
  }
}

/** Escapa texto de usuario (nombre, nombre del hotel) antes de insertarlo en HTML. */
export function escaparHtml(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
