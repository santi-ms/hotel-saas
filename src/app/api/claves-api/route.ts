import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { clavesApi } from "@/db/schema";
import { rutaProtegida, ErrorApi } from "@/lib/api";
import { generarClave } from "@/lib/claves-api";
import { partesEn } from "@/lib/fechas";
import { configHotel } from "@/lib/hotel";
import { POLITICAS, registrarIntento } from "@/lib/rate-limit";

/*
 * Claves de API del chatbot: listado y emisión.
 *
 * Sin esta ruta el chatbot de WhatsApp no se puede encender: los tres endpoints
 * de /api/bot exigen una clave en el header `X-Clave-Api` (ver rutaBot en
 * src/lib/api.ts) y hasta acá la única forma de emitir una era calcular el
 * SHA-256 a mano e insertarlo en la base. Un producto que se vende solo no
 * puede depender de que alguien corra un comando por cada cliente nuevo.
 *
 * AISLAMIENTO — leer antes de tocar cualquier query de este archivo:
 * `claves_api` está FUERA de RLS a propósito (ver drizzle/siempre/aislamiento.sql). Es la
 * tabla que traduce una clave a un hotel, o sea que se consulta ANTES de saber
 * de qué tenant se habla, y por eso Postgres no la filtra sola. Acá el
 * `where hotelId` es obligatorio y explícito en cada consulta: sin él, un dueño
 * lista las claves de otro hotel. Es el mismo criterio que usan `usuarios`
 * (src/app/api/usuarios/route.ts) y `hoteles` (src/lib/hotel.ts).
 *
 * El hash NUNCA sale en una respuesta. La clave en claro se devuelve una sola
 * vez, en el POST que la crea, porque de la base no se puede recuperar: eso es
 * justamente la propiedad que se busca, no una limitación a compensar.
 */

/**
 * Tope de claves activas por hotel.
 *
 * No es una restricción de negocio: es higiene. Cada clave viva es una puerta
 * abierta a los endpoints del bot, y una lista de treinta claves sin revocar es
 * una lista que nadie va a auditar. Con este tope, para emitir una nueva hay
 * que revocar alguna que ya no se use — que es exactamente lo que se quiere.
 */
const MAX_CLAVES_ACTIVAS = 10;

const NuevaClave = z.object({
  // El nombre es obligatorio aunque la columna sea nullable: cuando haya que
  // revocar una clave apurado, "n8n producción" y "pruebas de Martín" es la
  // diferencia entre saber cuál cortar y apagar el bot entero por las dudas.
  nombre: z
    .string()
    .trim()
    .min(2, "Poné un nombre para reconocer la clave (mínimo 2 caracteres)")
    .max(60, "El nombre no puede tener más de 60 caracteres"),
});

/**
 * Instante → ISO en la zona horaria del hotel: "2026-09-04T22:40:00-03:00".
 *
 * Mismo criterio que el resto de la API (aIsoLocal en el dominio stock). Un
 * toISOString() pelado devuelve el instante en UTC, así que una clave creada a
 * las 22:40 en Buenos Aires se mostraría como del día siguiente.
 */
function aIsoLocal(instante: Date, zonaHoraria: string): string {
  const p = partesEn(instante, zonaHoraria);
  const dd = (n: number) => String(n).padStart(2, "0");

  const comoUtc = Date.UTC(p.año, p.mes - 1, p.dia, p.hora, p.minuto, p.segundo);
  const desfaseMin = Math.round((comoUtc - instante.getTime()) / 60_000);
  const signo = desfaseMin < 0 ? "-" : "+";
  const abs = Math.abs(desfaseMin);

  return (
    `${p.año}-${dd(p.mes)}-${dd(p.dia)}` +
    `T${dd(p.hora)}:${dd(p.minuto)}:${dd(p.segundo)}` +
    `${signo}${dd(Math.floor(abs / 60))}:${dd(abs % 60)}`
  );
}

const fechaOpcional = (valor: Date | null, zonaHoraria: string): string | null =>
  valor === null ? null : aIsoLocal(valor, zonaHoraria);

/** Body JSON roto ⇒ 422, no un 500 con el stack adentro. */
async function leerJson(req: NextRequest): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new ErrorApi("Body JSON inválido", 422);
  }
}

/*
 * Listado.
 *
 * Además de las claves devuelve si el hotel tiene cargado lo que el bot precisa
 * para cerrar una reserva. Sin el número de WhatsApp no se puede resolver el
 * tenant desde el webhook, y sin alias ni CBU el bot le dice al huésped que
 * después lo llama alguien (ver mensajeReservaCreada en la máquina de estados).
 * Va en esta respuesta y no en una ruta aparte porque es la misma pregunta:
 * "¿puedo encender el chatbot?".
 */
export const GET = rutaProtegida(
  async ({ sesion, tx }) => {
    const hotel = await configHotel(tx, sesion.hotelId);

    const claves = await tx
      .select({
        id: clavesApi.id,
        nombre: clavesApi.nombre,
        creadaEn: clavesApi.creadaEn,
        ultimoUsoEn: clavesApi.ultimoUsoEn,
        revocadaEn: clavesApi.revocadaEn,
      })
      .from(clavesApi)
      // Tabla fuera de RLS: este where es lo único que separa un hotel de otro.
      .where(eq(clavesApi.hotelId, sesion.hotelId))
      .orderBy(desc(clavesApi.creadaEn));

    return {
      claves: claves.map((clave) => ({
        ...clave,
        creadaEn: aIsoLocal(clave.creadaEn, hotel.zonaHoraria),
        ultimoUsoEn: fechaOpcional(clave.ultimoUsoEn, hotel.zonaHoraria),
        revocadaEn: fechaOpcional(clave.revocadaEn, hotel.zonaHoraria),
      })),
      configuracion: {
        // Se mira por verdadero/falso y no por `!== null` para que el "" que
        // deja un formulario vacío cuente como faltante. Es el mismo criterio
        // que usa el bot al decidir si puede pasar los datos de pago
        // (mensajeReservaCreada), y si acá dijera otra cosa la pantalla
        // afirmaría que está todo listo mientras el huésped no recibe el alias.
        whatsapp: Boolean(hotel.whatsappNumero),
        // Con uno de los dos alcanza: el bot manda los que haya.
        transferencia: Boolean(hotel.pagoAlias) || Boolean(hotel.pagoCbuCvu),
      },
    };
  },
  { soloDueño: true },
);

/*
 * Emisión.
 *
 * `generarClave()` devuelve el texto plano y su hash; solo el hash toca la base.
 * El hotel sale de la sesión, nunca del body: aceptarlo sería dejar que un dueño
 * emita claves para el hotel de otro, que es el mismo agujero que tenía el
 * registro del sistema original.
 */
export const POST = rutaProtegida(
  async ({ req, sesion, tx }) => {
    const datos = NuevaClave.parse(await leerJson(req));

    /*
     * El contador se escribe con el `tx` de la ruta, no con el `db` global.
     * Acá ya hay una transacción con una conexión del pool tomada: pedir una
     * segunda sin soltar la primera es la receta para que, con varios requests
     * simultáneos, todos queden esperando una conexión que nadie va a liberar
     * (el mismo motivo por el que el bot usa limitarEnTx).
     *
     * Se cuenta por HOTEL y no por IP. Emitir una clave es una acción con
     * sesión, así que el sujeto natural del límite es el hotel; y contar por IP
     * sería peor que no contar: cuando no hay proxy que ponga
     * x-forwarded-for, ipDe() devuelve "local" para todo el mundo y un hotel le
     * agotaría el cupo a todos los demás. Existe para que una sesión robada no
     * pueda sembrar cientos de claves válidas —cada una un acceso permanente a
     * los endpoints del bot— en el rato que tarda alguien en darse cuenta.
     */
    await registrarIntento(
      `clave:hotel:${sesion.hotelId}`,
      POLITICAS.clave,
      tx,
    );

    const [{ activas }] = await tx
      .select({ activas: sql<number>`count(*)::int` })
      .from(clavesApi)
      .where(
        and(eq(clavesApi.hotelId, sesion.hotelId), isNull(clavesApi.revocadaEn)),
      );

    if (activas >= MAX_CLAVES_ACTIVAS) {
      throw new ErrorApi(
        `Ya tenés ${MAX_CLAVES_ACTIVAS} claves activas. Revocá alguna que no ` +
          "estés usando antes de crear otra.",
        409,
      );
    }

    const { clave, hash } = generarClave();

    const [creada] = await tx
      .insert(clavesApi)
      .values({
        hotelId: sesion.hotelId, // de la sesión, nunca del body
        hash,
        nombre: datos.nombre,
      })
      .returning({ id: clavesApi.id, nombre: clavesApi.nombre });

    // Única vez que la clave en claro sale del servidor. La pantalla la muestra
    // en un modal con el aviso de que no se puede volver a ver.
    return { id: creada.id, nombre: creada.nombre, clave };
  },
  { soloDueño: true },
);
