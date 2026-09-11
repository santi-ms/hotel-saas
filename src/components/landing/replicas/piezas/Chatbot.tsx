import { CircleCheckBig } from "lucide-react";

/*
 * Pieza suelta del chatbot de WhatsApp para la landing: el checklist de
 * "las tres cosas que el bot necesita", con las tres en verde y el aviso de
 * que está todo listo. Sale de la tarjeta "Estado del chatbot" de
 * src/app/(panel)/chatbot/page.tsx (la sección de arriba de todo, con el
 * <ul> de ItemEstado y el <p> verde que aparece cuando listoParaEncender).
 *
 * Es el JSX de la página con el estado reemplazado por constantes: mismos
 * wrappers, mismas clases, mismo icono, mismos textos. Sin hooks, sin fetch,
 * sin handlers. Si la página cambia de aspecto, esto tiene que cambiar con
 * ella; si no, la landing muestra un chatbot que el sistema ya no tiene.
 *
 * POR QUÉ ESTE BLOQUE Y NO OTRO. La pieza tiene que decir "el bot está
 * conectado y atiende" en 268px de ancho y con unos 218px de alto a la
 * vista; lo que sobra se recorta por abajo. Tres tildes verdes con "Una
 * clave de API activa", "El número de WhatsApp del hotel" y "Los datos para
 * transferir la seña" lo dicen de un vistazo. La tabla de claves tiene cinco
 * columnas y en ese ancho se corta justo antes de la insignia "Activa", que
 * es lo único que importa de ella.
 *
 * QUÉ QUEDA AFUERA, y por qué:
 *   - El encabezado de la tarjeta (icono del bot, "Estado del chatbot" y el
 *     párrafo que explica qué hace el bot). A 268px, con el icono al lado, el
 *     párrafo ocupa cinco o seis renglones y empuja el primer tilde por
 *     debajo del recorte: la pieza quedaría siendo un párrafo. Lo que dice
 *     ese párrafo lo dice el texto de la landing al lado de la pieza.
 *   - El estado "falta" de cada ítem (icono amarillo, enlace a Configuración)
 *     y el skeleton de carga: no son la pantalla con el bot andando.
 *   - Las otras dos secciones (la tabla de claves y las instrucciones de n8n)
 *     y los tres modales.
 *
 * EL ALIAS NO SE VE Y ESTÁ BIEN. La página no muestra el alias de
 * transferencia ni el número de WhatsApp en este bloque: la API le devuelve
 * dos booleanos (whatsapp y transferencia) y el bloque dice "Cargado" o
 * "falta". Los valores viven en Configuración. El hotel de ejemplo tiene
 * cargado el alias losalamos.hotel, y por eso acá dice "Cargados".
 */

/** Claves sin revocar del hotel de ejemplo: una, la que usa n8n. */
const CLAVES_ACTIVAS = 1;

/** Lo que GET /api/claves-api devuelve en `configuracion`, ya cargado. */
const CONFIGURACION = { whatsapp: true, transferencia: true } as const;

/**
 * Una línea del checklist, en su estado "listo". La página tiene además la
 * rama "falta" (CircleAlert amarillo y un enlace a Configuración); acá no
 * está porque las tres cosas están cargadas.
 */
function ItemEstado({
  titulo,
  detalle,
}: {
  titulo: string;
  detalle: string;
}) {
  return (
    <li className="flex items-start gap-3">
      <CircleCheckBig
        className="w-5 h-5 text-green-600 shrink-0 mt-0.5"
        aria-hidden="true"
      />
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-800">
          {titulo}
          <span className="sr-only"> (listo)</span>
        </p>
        <p className="text-sm text-slate-600">{detalle}</p>
      </div>
    </li>
  );
}

export function PiezaChatbot() {
  // Misma cuenta que la página: con las tres cosas cargadas, aparece el aviso.
  const listoParaEncender =
    CLAVES_ACTIVAS > 0 && CONFIGURACION.whatsapp && CONFIGURACION.transferencia;

  return (
    <section className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
      <ul className="space-y-4">
        <ItemEstado
          titulo="Una clave de API activa"
          detalle={`Tenés ${CLAVES_ACTIVAS} ${CLAVES_ACTIVAS === 1 ? "clave activa" : "claves activas"}. Es la contraseña con la que n8n le habla al sistema.`}
        />

        <ItemEstado
          titulo="El número de WhatsApp del hotel"
          detalle="Cargado. Es lo que permite saber que un mensaje entrante es para tu hotel."
        />

        <ItemEstado
          titulo="Los datos para transferir la seña (alias o CBU)"
          detalle="Cargados. El bot se los pasa al huésped apenas queda hecha la reserva."
        />
      </ul>

      {listoParaEncender && (
        <p className="mt-5 flex items-start gap-2 text-sm text-green-700 bg-green-50 border border-green-200 rounded-xl px-4 py-3">
          <CircleCheckBig className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>
            Está todo listo de este lado. Lo que falta es pegar la clave en
            n8n, como se explica más abajo.
          </span>
        </p>
      )}
    </section>
  );
}
