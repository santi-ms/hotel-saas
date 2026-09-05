import { eq, sql } from "drizzle-orm";
import type { NextRequest } from "next/server";
import type { TenantDb } from "@/db";
import {
  clientes,
  habitaciones,
  limitesIntentos,
  reservas,
  type Hotel,
} from "@/db/schema";
import { ErrorApi } from "@/lib/api";
import { registrarCambioReserva } from "@/lib/auditoria";
import {
  habitacionEstaLibre,
  type HabitacionDisponible,
} from "@/lib/disponibilidad";
import {
  fechaLocalAInstante,
  formatearYMD,
  hoyEn,
  nochesEntre,
} from "@/lib/fechas";
import { formatearMoneda } from "@/lib/moneda";
import {
  calcularPrecioDinamico,
  calcularTasaDisponibilidad,
} from "@/lib/precios";

/*
 * Servicio del bot de WhatsApp: máquina de estados conversacional + las piezas
 * que comparten los tres endpoints del dominio.
 *
 * Portado de app/services/bot_service.py y de la lógica que hotel.py duplicaba
 * inline dentro de /api/bot/handle-message. Los textos que ve el huésped se
 * mantienen carácter por carácter (emojis y tildes incluidos) salvo donde la
 * spec marca un bug; cada desvío está comentado en el lugar donde ocurre.
 *
 * La función es pura: no toca la base ni la sesión. Devuelve qué responder, a
 * qué estado pasar y qué cambios aplicarle a la sesión. Quien persiste es la
 * ruta, en una sola transacción y con un solo UPDATE.
 */

/* ─────────── ESTADOS Y VOCABULARIOS ─────────── */

export const ESTADOS = {
  INICIO: "INICIO",
  ESPERANDO_CHECKIN: "ESPERANDO_CHECKIN",
  ESPERANDO_CHECKOUT: "ESPERANDO_CHECKOUT",
  ESPERANDO_PERSONAS: "ESPERANDO_PERSONAS",
  ESPERANDO_MASCOTA: "ESPERANDO_MASCOTA",
  MOSTRANDO_DISPONIBILIDAD: "MOSTRANDO_DISPONIBILIDAD",
  ESPERANDO_CONFIRMACION: "ESPERANDO_CONFIRMACION",
  // Nuevo. El original inventaba nombre y DNI a partir del teléfono
  // ("Cliente WhatsApp 4567" / dni "WA-91234567"), y dos teléfonos terminados
  // igual colisionaban en un mismo cliente. Ahora el nombre se pregunta y el
  // DNI queda null: el cliente se identifica por celular.
  ESPERANDO_NOMBRE: "ESPERANDO_NOMBRE",
  // El original lo usaba como literal sin declararlo ni darle rama, así que
  // caía en "estado desconocido" y el huésped leía "Hubo un error".
  RESERVA_CREADA: "RESERVA_CREADA",
  DERIVADO_A_HUMANO: "DERIVADO_A_HUMANO",
} as const;

// OJO con "persona" suelto: el original lo tenía y, con match por substring,
// "somos 4 personas" derivaba la conversación a un humano. El match por token
// arregla el plural pero NO el singular: "1 persona" es la respuesta natural a
// "¿Cuántas personas serían?" y seguía derivando — y como no hay endpoint que
// despause la sesión, esa conversación queda muda para siempre. La intención de
// escalar se expresa igual con el resto de las entradas.
const PALABRAS_HUMANO = [
  "humano",
  "asesor",
  "recepcion",
  "hablar con alguien",
  "hablar con una persona",
  "atencion humana",
];
const PALABRAS_RESET = ["reset", "reiniciar", "empezar de nuevo"];
// El original listaba "reservá" y "reserva" por separado; acá el texto se
// compara sin tildes, así que una sola entrada cubre las dos.
const PALABRAS_CONFIRMACION = [
  "confirmo",
  "confirmar",
  "reserva",
  "dale",
  "ok",
  "si",
];
const PALABRAS_CANCELACION = ["no", "cancelar", "cancelar reserva"];

const SI = ["si", "yes", "y", "s", "1", "true"];
const NO = ["no", "n", "0", "false"];

/** Tope de noches que el bot toma solo. El original no tenía ninguno. */
const MAX_NOCHES = 30;

/* ─────────── TIPOS ─────────── */

export type DatosSesion = {
  estado: string;
  checkin: string | null;
  checkout: string | null;
  personas: number | null;
  mascota: boolean | null;
  habitacionId: string | null;
  nombreHuesped: string | null;
  botPausado: boolean;
};

/** Lo que el bot necesita saber del hotel para armar los textos. */
export type ContextoBotHotel = {
  zonaHoraria: string;
  moneda: string;
  porcentajeSena: number;
  /** Derivado de max(habitaciones.capacidad): el original tenía 1-7 fijo. */
  maxPersonas: number;
};

export type Cotizacion = {
  precioPorNoche: number;
  noches: number;
  precioBase: number;
  extraMascota: number;
  precioTotal: number;
};

export type Disponibilidad =
  | {
      disponible: true;
      habitacion: {
        id: string;
        numero: number;
        tipo: string;
        capacidad: number;
        descripcion: string | null;
      };
      cotizacion: Cotizacion;
    }
  | { disponible: false; mensaje: string };

export type Cambios = {
  resetCampos?: boolean;
  resetFechas?: boolean;
  limpiarReservaId?: boolean;
  pausarBot?: boolean;
  necesitaDisponibilidad?: boolean;
  confirmarReserva?: boolean;
  checkin?: string;
  checkout?: string;
  personas?: number;
  mascota?: boolean;
  habitacionId?: string;
  nombreHuesped?: string;
};

export type Resultado = {
  reply: string | null;
  estado: string;
  cambios: Cambios;
};

/* ─────────── PARSEO DE TEXTO DEL HUÉSPED ─────────── */

/** Minúsculas y sin tildes: "Recepción" ⇒ "recepcion", "sí" ⇒ "si". */
function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/**
 * ¿Alguna de esas palabras aparece como palabra completa?
 *
 * El original usaba `palabra in texto` (substring), y eso creaba reservas de
 * verdad: "necesito pensarlo" contiene "si" y confirmaba; "somos 4 personas"
 * contiene "persona" y derivaba a un humano. Acá se comparan tokens completos.
 */
function contienePalabra(texto: string, palabras: readonly string[]): boolean {
  const limpio = ` ${normalizar(texto).replace(/[^a-z0-9]+/g, " ").trim()} `;
  return palabras.some((p) => limpio.includes(` ${normalizar(p)} `));
}

/** "YYYY-MM-DD" válido y existente ⇒ el mismo string. Si no, null. */
function parsearFecha(texto: string, zonaHoraria: string): string | null {
  const limpio = texto.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(limpio)) return null;

  // instanteLocal desborda en silencio: "2025-02-31" daría el 3 de marzo. El
  // strptime del original lo rechazaba y acá también.
  const instante = fechaLocalAInstante(limpio, zonaHoraria);
  if (formatearYMD(instante, zonaHoraria) !== limpio) return null;
  return limpio;
}

function parsearEntero(texto: string): number | null {
  const limpio = texto.trim();
  if (!/^-?\d+$/.test(limpio)) return null;
  return Number(limpio);
}

function parsearBool(texto: string): boolean | null {
  const limpio = normalizar(texto).trim();
  if (SI.includes(limpio)) return true;
  if (NO.includes(limpio)) return false;
  return null;
}

/* ─────────── TEXTOS ─────────── */

const TXT = {
  humano: "Perfecto, ahora te atiende una persona 🙂",
  reset: "Listo, reiniciamos 😊 ¿Para qué fecha sería el check-in? (AAAA-MM-DD)",
  inicio: "¡Hola! 😊 ¿Para qué fecha sería el check-in? (AAAA-MM-DD)",
  checkinFormato:
    "Por favor, ingresá la fecha en formato AAAA-MM-DD. Ejemplo: 2025-02-15",
  checkinPasado:
    "La fecha de check-in no puede ser en el pasado. Por favor, ingresá una fecha válida (AAAA-MM-DD):",
  checkoutFormato:
    "Por favor, ingresá la fecha en formato AAAA-MM-DD. Ejemplo: 2025-02-17",
  checkoutAnterior:
    "La fecha de check-out debe ser posterior a la fecha de check-in. Por favor, ingresá una fecha válida (AAAA-MM-DD):",
  mascota: "¿Viajás con mascota pequeña? (si/no)",
  mascotaFormato: "Por favor, respondé 'si' o 'no':",
  consultando: "Consultando disponibilidad...",
  cancelacion:
    "No hay problema. Si querés, podés consultar otras fechas. ¿Para qué fecha sería el check-in? (AAAA-MM-DD)",
  confirmacionAmbigua:
    "Por favor, respondé 'confirmo' para reservar o 'no' para cancelar:",
  nombre: "¡Genial! 😊 ¿A nombre de quién hago la reserva? (nombre y apellido)",
  nombreInvalido:
    "Necesito el nombre y el apellido del huésped para tomar la reserva:",
  desconocido: "Hubo un error. Por favor, escribí 'reset' para reiniciar.",
} as const;

/* ─────────── MÁQUINA DE ESTADOS ─────────── */

export function procesarMensaje(
  sesion: DatosSesion,
  texto: string,
  hotel: ContextoBotHotel,
  disponibilidad?: Disponibilidad | null,
): Resultado {
  // La ruta ya cortocircuita antes de llegar acá; se mantiene por las dudas de
  // que alguien llame a la máquina desde otro lado.
  if (sesion.botPausado || sesion.estado === ESTADOS.DERIVADO_A_HUMANO) {
    return { reply: null, estado: sesion.estado, cambios: {} };
  }

  if (contienePalabra(texto, PALABRAS_HUMANO)) {
    return {
      reply: TXT.humano,
      estado: ESTADOS.DERIVADO_A_HUMANO,
      cambios: { pausarBot: true },
    };
  }

  if (contienePalabra(texto, PALABRAS_RESET)) {
    // El original volvía a INICIO, y como la rama INICIO ignora el texto y
    // saluda de nuevo, la fecha que el huésped escribía después se descartaba
    // y se le repreguntaba. El mensaje ya pide el check-in: se pasa a
    // ESPERANDO_CHECKIN directamente.
    return {
      reply: TXT.reset,
      estado: ESTADOS.ESPERANDO_CHECKIN,
      cambios: { resetCampos: true },
    };
  }

  switch (sesion.estado) {
    case ESTADOS.INICIO:
      return { reply: TXT.inicio, estado: ESTADOS.ESPERANDO_CHECKIN, cambios: {} };

    case ESTADOS.ESPERANDO_CHECKIN: {
      const fecha = parsearFecha(texto, hotel.zonaHoraria);
      if (!fecha) {
        return {
          reply: TXT.checkinFormato,
          estado: ESTADOS.ESPERANDO_CHECKIN,
          cambios: {},
        };
      }
      if (fecha < hoyEn(hotel.zonaHoraria)) {
        return {
          reply: TXT.checkinPasado,
          estado: ESTADOS.ESPERANDO_CHECKIN,
          cambios: {},
        };
      }
      return {
        reply: `Perfecto, check-in: ${fecha}. ¿Cuál sería la fecha de check-out? (AAAA-MM-DD)`,
        estado: ESTADOS.ESPERANDO_CHECKOUT,
        cambios: { checkin: fecha },
      };
    }

    case ESTADOS.ESPERANDO_CHECKOUT: {
      const fecha = parsearFecha(texto, hotel.zonaHoraria);
      if (!fecha) {
        return {
          reply: TXT.checkoutFormato,
          estado: ESTADOS.ESPERANDO_CHECKOUT,
          cambios: {},
        };
      }
      // El original no validaba nada si checkin era null; acá no puede pasar,
      // pero si la sesión quedó a medias se vuelve a pedir el check-in.
      if (!sesion.checkin) {
        return {
          reply: TXT.reset,
          estado: ESTADOS.ESPERANDO_CHECKIN,
          cambios: { resetCampos: true },
        };
      }
      if (fecha <= sesion.checkin) {
        return {
          reply: TXT.checkoutAnterior,
          estado: ESTADOS.ESPERANDO_CHECKOUT,
          cambios: {},
        };
      }
      const noches = nochesEntre(
        fechaLocalAInstante(sesion.checkin, hotel.zonaHoraria),
        fechaLocalAInstante(fecha, hotel.zonaHoraria),
      );
      if (noches > MAX_NOCHES) {
        // El original aceptaba estadías de cualquier largo sin avisar.
        return {
          reply: `Por acá puedo reservar hasta ${MAX_NOCHES} noches. ¿Cuál sería la fecha de check-out? (AAAA-MM-DD)`,
          estado: ESTADOS.ESPERANDO_CHECKOUT,
          cambios: {},
        };
      }
      return {
        reply: `Perfecto, check-out: ${fecha}. ¿Cuántas personas serían? (1-${hotel.maxPersonas})`,
        estado: ESTADOS.ESPERANDO_PERSONAS,
        cambios: { checkout: fecha },
      };
    }

    case ESTADOS.ESPERANDO_PERSONAS: {
      const personas = parsearEntero(texto);
      // El tope salía de un 7 escrito en el código; ahora es la capacidad más
      // grande que tenga cargada ESTE hotel.
      if (personas === null || personas < 1 || personas > hotel.maxPersonas) {
        return {
          reply: `Por favor, ingresá un número entre 1 y ${hotel.maxPersonas}:`,
          estado: ESTADOS.ESPERANDO_PERSONAS,
          cambios: {},
        };
      }
      return {
        reply: TXT.mascota,
        estado: ESTADOS.ESPERANDO_MASCOTA,
        cambios: { personas },
      };
    }

    case ESTADOS.ESPERANDO_MASCOTA: {
      const mascota = parsearBool(texto);
      if (mascota === null) {
        return {
          reply: TXT.mascotaFormato,
          estado: ESTADOS.ESPERANDO_MASCOTA,
          cambios: {},
        };
      }
      // reply null a propósito: lo llena la ruta con el resultado de la
      // consulta de disponibilidad.
      return {
        reply: null,
        estado: ESTADOS.MOSTRANDO_DISPONIBILIDAD,
        cambios: { mascota, necesitaDisponibilidad: true },
      };
    }

    case ESTADOS.MOSTRANDO_DISPONIBILIDAD: {
      if (!disponibilidad) {
        return {
          reply: TXT.consultando,
          estado: ESTADOS.MOSTRANDO_DISPONIBILIDAD,
          cambios: { necesitaDisponibilidad: true },
        };
      }
      if (!disponibilidad.disponible) {
        return {
          reply: `${disponibilidad.mensaje}\n\nSi querés, probamos con otras fechas. ¿Para qué fecha sería el check-in? (AAAA-MM-DD)`,
          estado: ESTADOS.ESPERANDO_CHECKIN,
          cambios: { resetFechas: true },
        };
      }
      return {
        reply: mensajeOferta(disponibilidad, hotel.moneda),
        estado: ESTADOS.ESPERANDO_CONFIRMACION,
        // El original tenía acá un `pass` con el comentario "lo usaremos cuando
        // se confirme": nunca guardaba la habitación, así que al confirmar
        // volvía a buscar y podía reservar otra distinta de la cotizada.
        cambios: { habitacionId: disponibilidad.habitacion.id },
      };
    }

    case ESTADOS.ESPERANDO_CONFIRMACION: {
      // La cancelación se evalúa PRIMERO. Al revés (como el original) "no
      // quiero reserva" contiene "reserva" y terminaba confirmando.
      if (contienePalabra(texto, PALABRAS_CANCELACION)) {
        return {
          reply: TXT.cancelacion,
          estado: ESTADOS.ESPERANDO_CHECKIN,
          cambios: { resetCampos: true, limpiarReservaId: true },
        };
      }
      if (contienePalabra(texto, PALABRAS_CONFIRMACION)) {
        if (!sesion.nombreHuesped) {
          return {
            reply: TXT.nombre,
            estado: ESTADOS.ESPERANDO_NOMBRE,
            cambios: {},
          };
        }
        return {
          reply: null,
          estado: ESTADOS.RESERVA_CREADA,
          cambios: { confirmarReserva: true },
        };
      }
      return {
        reply: TXT.confirmacionAmbigua,
        estado: ESTADOS.ESPERANDO_CONFIRMACION,
        cambios: {},
      };
    }

    case ESTADOS.ESPERANDO_NOMBRE: {
      // Sin esta salida el estado es una trampa: cualquier texto de 3 letras
      // pasa como nombre y crea la reserva en el acto. Un "no, mejor no" o una
      // pregunta del huésped ("cuanto sale el desayuno") terminaban reservando
      // a nombre de esa frase, y era el único estado sin forma de cancelar.
      if (contienePalabra(texto, PALABRAS_CANCELACION)) {
        return {
          reply: TXT.cancelacion,
          estado: ESTADOS.ESPERANDO_CHECKIN,
          cambios: { resetCampos: true, limpiarReservaId: true },
        };
      }
      const nombre = texto.trim().replace(/\s+/g, " ");
      if (nombre.length < 3 || nombre.length > 80 || !/[a-z]{2}/.test(normalizar(nombre))) {
        return {
          reply: TXT.nombreInvalido,
          estado: ESTADOS.ESPERANDO_NOMBRE,
          cambios: {},
        };
      }
      return {
        reply: null,
        estado: ESTADOS.RESERVA_CREADA,
        cambios: { nombreHuesped: nombre, confirmarReserva: true },
      };
    }

    case ESTADOS.RESERVA_CREADA:
      // Estado transitorio: el camino feliz lo pisa con DERIVADO_A_HUMANO en la
      // misma request. Si el huésped igual escribe acá, lo atiende una persona
      // en vez de leer "Hubo un error" como en el original.
      return {
        reply: TXT.humano,
        estado: ESTADOS.DERIVADO_A_HUMANO,
        cambios: { pausarBot: true },
      };

    default:
      return { reply: TXT.desconocido, estado: ESTADOS.INICIO, cambios: {} };
  }
}

/** El mensaje de oferta, con los montos en la moneda del hotel. */
function mensajeOferta(
  disponibilidad: Extract<Disponibilidad, { disponible: true }>,
  moneda: string,
): string {
  const { habitacion, cotizacion } = disponibilidad;
  const $ = (n: number) => formatearMoneda(n, moneda);

  let mensaje =
    "✅ Habitación disponible:\n\n" +
    `🏨 Habitación ${habitacion.numero} (${habitacion.tipo})\n` +
    `👥 Capacidad: ${habitacion.capacidad} personas\n` +
    `🌙 Noches: ${cotizacion.noches}\n` +
    `💰 Precio por noche: ${$(cotizacion.precioPorNoche)}\n` +
    // El original ponía "Total estadía" sobre el precio SIN mascota y dos
    // líneas más abajo otro "Total" con la mascota incluida: dos totales
    // distintos en el mismo mensaje.
    `💵 Alojamiento: ${$(cotizacion.precioBase)}`;

  if (cotizacion.extraMascota > 0) {
    mensaje += `\n🐾 Extra mascota: ${$(cotizacion.extraMascota)}`;
  }

  mensaje += `\n💳 Total: ${$(cotizacion.precioTotal)}`;
  mensaje +=
    "\n\n¿Querés que te la reserve? Respondé 'confirmo' para crear la reserva (queda pendiente de seña).";

  return mensaje;
}

/**
 * Mensaje final con los datos de transferencia.
 *
 * Los datos bancarios estaban escritos dentro de bot_service.py (alias, CVU y
 * titular de un hotel puntual). En multi-tenant eso significa que el hotel B le
 * pide a sus huéspedes que transfieran a la cuenta del hotel A, así que salen
 * del registro del hotel. Si el hotel no los cargó, el bot lo dice: no inventa
 * ni reutiliza los de nadie.
 */
export function mensajeReservaCreada(hotel: Hotel, sena: number): string {
  const porcentaje = Math.round(hotel.porcentajeSena * 100);

  const encabezado =
    "✅ Reserva creada correctamente!\n\n" +
    `Tu reserva está PENDIENTE DE SEÑA (${porcentaje}% del total).\n\n` +
    `💰 Seña a pagar: ${formatearMoneda(sena, hotel.moneda)}`;

  if (!hotel.pagoAlias && !hotel.pagoCbuCvu) {
    return (
      `${encabezado}\n\n` +
      "Todavía no puedo pasarte los datos para transferir. Ahora te escribe " +
      "una persona del hotel para coordinar la seña. 😊"
    );
  }

  const datos = [
    hotel.pagoAlias ? `Alias: ${hotel.pagoAlias}` : null,
    hotel.pagoCbuCvu ? `CBU/CVU: ${hotel.pagoCbuCvu}` : null,
    hotel.pagoTitular ? `Titular: ${hotel.pagoTitular}` : null,
  ]
    .filter((linea): linea is string => linea !== null)
    .join("\n");

  return (
    `${encabezado}\n\n💳 Datos para transferencia:\n${datos}\n\n` +
    "Enviame el comprobante por acá y lo confirmamos. 😊"
  );
}

/* ─────────── PIEZAS COMPARTIDAS DE LOS TRES ENDPOINTS ─────────── */

export type Politica = { maxIntentos: number; ventanaMinutos: number };

/**
 * Límite de intentos, contado con la MISMA conexión de la transacción.
 *
 * El original no tenía ninguno: los tres endpoints eran públicos y escribían.
 * Acá hace falta igual, aunque exijan clave de API, porque una clave filtrada
 * alcanza para llenar un hotel de reservas basura.
 *
 * No se usa registrarIntento() de src/lib/rate-limit.ts a propósito: esa función
 * escribe con el `db` global, o sea pide una SEGUNDA conexión del pool mientras
 * la ruta ya tiene tomada la de withTenant. Con el pool lleno, todos los
 * requests esperan una conexión que nadie va a soltar. Contrapartida conocida:
 * si la transacción termina en error, el intento tampoco queda contado.
 *
 * `limites_intentos` es tabla de plataforma y está fuera de RLS, así que se
 * puede escribir desde adentro del tenant sin que la policy la filtre.
 */
export async function limitarEnTx(
  tx: TenantDb,
  clave: string,
  politica: Politica,
): Promise<void> {
  const ventana = sql`${politica.ventanaMinutos} * interval '1 minute'`;

  const [fila] = await tx
    .insert(limitesIntentos)
    .values({ clave, intentos: 1 })
    .onConflictDoUpdate({
      target: limitesIntentos.clave,
      set: {
        // Ventana vencida ⇒ arranca de nuevo en 1. Vigente ⇒ suma uno.
        intentos: sql`case
          when ${limitesIntentos.ventanaDesde} < now() - ${ventana} then 1
          else ${limitesIntentos.intentos} + 1
        end`,
        ventanaDesde: sql`case
          when ${limitesIntentos.ventanaDesde} < now() - ${ventana} then now()
          else ${limitesIntentos.ventanaDesde}
        end`,
      },
    })
    .returning({ intentos: limitesIntentos.intentos });

  if (fila.intentos > politica.maxIntentos) {
    throw new ErrorApi(
      `Demasiados intentos. Probá de nuevo en ${politica.ventanaMinutos} minutos.`,
      429,
    );
  }
}

/** Body JSON roto ⇒ 422, no un 500 con el stack adentro. */
export async function leerJson(req: NextRequest): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new ErrorApi("Body JSON inválido", 422);
  }
}

/**
 * Fecha calendaria del body ⇒ medianoche local del hotel.
 *
 * El original hacía strptime("%Y-%m-%d") + tzinfo=-03:00 fijo. La zona sale de
 * `hoteles.zona_horaria`, así que un hotel fuera de Argentina no corre los días.
 */
export function fechaDelBot(
  texto: string,
  zonaHoraria: string,
  campo: string,
): Date {
  const fecha = parsearFecha(texto, zonaHoraria);
  if (!fecha) {
    throw new ErrorApi(`Formato de fecha inválido en ${campo}: "${texto}"`, 400);
  }
  return fechaLocalAInstante(fecha, zonaHoraria);
}

/**
 * La mejor habitación de las disponibles: capacidad más ajustada, a igualdad la
 * más barata, a igualdad la de número más bajo.
 *
 * Es el ORDER BY del repositorio original (capacidad ASC, precio ASC, numero
 * ASC) seguido de rooms[0]. Lo mismo hace seleccionarMejorHabitacion() del
 * dominio reservas; queda duplicado a propósito hasta que ese helper suba a
 * src/lib/disponibilidad.ts (ver `necesitaCompartido`).
 */
export function elegirHabitacion(
  disponibles: HabitacionDisponible[],
  personas: number,
): HabitacionDisponible | null {
  if (disponibles.length === 0) return null;

  const puntaje = (h: HabitacionDisponible): [number, number, number] => {
    const sobra = h.capacidad - personas;
    return [sobra < 0 ? 100 : sobra, h.precio, h.numero];
  };

  return disponibles.reduce((mejor, actual) => {
    const [a1, a2, a3] = puntaje(actual);
    const [m1, m2, m3] = puntaje(mejor);
    if (a1 !== m1) return a1 < m1 ? actual : mejor;
    if (a2 !== m2) return a2 < m2 ? actual : mejor;
    return a3 < m3 ? actual : mejor;
  });
}

/**
 * Desglose de precios de una estadía.
 *
 * El recargo por mascota era un 7000 escrito tres veces en el código original;
 * ahora es `hoteles.extra_mascota_por_noche`. Como en el original, no hay
 * redondeo acá: el único monto que se redondea es la seña.
 */
export function cotizar(
  precioPorNoche: number,
  noches: number,
  mascota: boolean,
  extraMascotaPorNoche: number,
): Cotizacion {
  const precioBase = precioPorNoche * noches;
  const extraMascota = mascota ? extraMascotaPorNoche * noches : 0;
  return {
    precioPorNoche,
    noches,
    precioBase,
    extraMascota,
    precioTotal: precioBase + extraMascota,
  };
}

/**
 * La nota de mascota como observación de la reserva.
 *
 * El original la concatenaba dentro de `nombre_huesped` — "Juan Pérez (🐾
 * Viaja con mascota pequeña)" — y ese string terminaba en el panel y en los
 * reportes. Ahora van a `observaciones` y a la columna booleana `mascota`.
 */
function observacionesDeMascota(
  mascota: boolean,
  detalle?: string | null,
): string | null {
  if (!mascota) return detalle?.trim() || null;
  const partes = ["🐾 Viaja con mascota pequeña"];
  if (detalle?.trim()) partes.push(`Detalles mascota: ${detalle.trim()}`);
  return partes.join(" | ");
}

export type DatosReservaBot = {
  habitacionId: string;
  checkin: Date;
  checkout: Date;
  personas: number;
  mascota: boolean;
  nombreHuesped: string;
  celular: string;
  dni?: string | null;
  patente?: string | null;
  observacionesMascota?: string | null;
};

export type ClienteDelBot = {
  id: string;
  nombre: string;
  dni: string | null;
  celular: string;
};

export type ReservaDelBot = {
  reservaId: string;
  cliente: ClienteDelBot;
  habitacion: { id: string; numero: number; tipo: string; capacidad: number };
  cotizacion: Cotizacion;
  sena: number;
  observaciones: string | null;
};

/**
 * Alta de reserva desde el bot. La usan los dos endpoints que crean reservas,
 * así que hay UNA sola versión de las reglas.
 *
 * Todo corre dentro del `tx` que abre rutaBot: cliente y reserva se guardan o
 * no se guarda nada. El original commiteaba el cliente antes de crear la
 * reserva, así que un fallo intermedio dejaba clientes huérfanos.
 */
export async function crearReservaDelBot(
  tx: TenantDb,
  hotel: Hotel,
  datos: DatosReservaBot,
): Promise<ReservaDelBot> {
  const [habitacion] = await tx
    .select()
    .from(habitaciones)
    .where(eq(habitaciones.id, datos.habitacionId))
    .limit(1);

  if (!habitacion) {
    throw new ErrorApi(`Habitación ${datos.habitacionId} no encontrada`, 404);
  }

  if (habitacion.capacidad < datos.personas) {
    throw new ErrorApi(
      `La habitación ${habitacion.numero} tiene capacidad para ` +
        `${habitacion.capacidad} personas, se solicitaron ${datos.personas}`,
      400,
    );
  }

  // El original usaba tres criterios de solapamiento distintos en el mismo
  // dominio (por forma_pago, sin filtro, y por estado). Acá hay uno solo, el
  // del resto del sistema: bloquea todo lo que no esté cancelado. Chequeo e
  // INSERT van en la misma transacción, así que la carrera del original —dos
  // mensajes simultáneos creando dos reservas— queda cerrada.
  const libre = await habitacionEstaLibre(
    tx,
    habitacion.id,
    datos.checkin,
    datos.checkout,
  );
  if (!libre) {
    throw new ErrorApi(
      `La habitación ${habitacion.numero} ya está ocupada en las fechas solicitadas`,
      409,
    );
  }

  const noches = nochesEntre(datos.checkin, datos.checkout);
  const tasa = await calcularTasaDisponibilidad(tx, datos.checkin, datos.checkout);
  const cotizacion = cotizar(
    calcularPrecioDinamico(habitacion, tasa),
    noches,
    datos.mascota,
    hotel.extraMascotaPorNoche,
  );

  // El 50% estaba escrito en el código en dos lugares. Se redondea (el original
  // guardaba floats tipo 63750.5, que nadie puede transferir en efectivo).
  const sena = Math.round(cotizacion.precioTotal * hotel.porcentajeSena);
  const observaciones = observacionesDeMascota(
    datos.mascota,
    datos.observacionesMascota,
  );

  const cliente = await resolverCliente(tx, hotel.id, datos);

  const [creada] = await tx
    .insert(reservas)
    .values({
      hotelId: hotel.id,
      clienteId: cliente.id,
      habitacionId: habitacion.id,
      fechaCheckin: datos.checkin,
      fechaCheckout: datos.checkout,
      sena,
      totalEstadia: cotizacion.precioTotal,
      // `forma_pago` sigue haciendo de estado de pago, como en el original: es
      // el valor que lee el panel para cobrar la seña.
      formaPago: "PENDIENTE_SEÑA",
      nombreHuesped: datos.nombreHuesped,
      origen: "whatsapp",
      observaciones,
      mascota: datos.mascota,
      cantidadPersonas: datos.personas,
    })
    .returning({ id: reservas.id });

  /*
   * La auditoría va acá adentro y no en las rutas a propósito: por esta función
   * pasan los DOS caminos del bot (POST /api/bot/reservas y el flujo
   * conversacional de POST /api/bot/mensaje). Enganchada en cada ruta, el día
   * que aparezca un tercer camino nadie se va a acordar.
   *
   * Sin usuario: del otro lado hay un huésped por WhatsApp, no alguien del
   * hotel. Lo que identifica el canal es el origen.
   */
  await registrarCambioReserva(tx, {
    hotelId: hotel.id,
    reservaId: creada.id,
    accion: "creada",
    usuarioId: null,
    origen: "whatsapp",
  });

  return {
    reservaId: creada.id,
    cliente,
    habitacion: {
      id: habitacion.id,
      numero: habitacion.numero,
      tipo: habitacion.tipo,
      capacidad: habitacion.capacidad,
    },
    cotizacion,
    sena,
    observaciones,
  };
}

/**
 * El cliente de WhatsApp, buscado por celular.
 *
 * El original lo buscaba por DNI y le pisaba nombre, celular y patente: con
 * solo saber un DNI se podía reescribir la ficha de cualquier huésped desde un
 * endpoint sin autenticación. Acá se busca por teléfono (que es el dato que el
 * canal verifica) y solo se completan los campos que están vacíos.
 */
async function resolverCliente(
  tx: TenantDb,
  hotelId: string,
  datos: DatosReservaBot,
): Promise<ClienteDelBot> {
  const digitos = datos.celular.replace(/\D/g, "");

  const [existente] = await tx
    .select({
      id: clientes.id,
      nombre: clientes.nombre,
      dni: clientes.dni,
      celular: clientes.celular,
      patente: clientes.patente,
    })
    .from(clientes)
    .where(sql`regexp_replace(${clientes.celular}, '[^0-9]', '', 'g') = ${digitos}`)
    .limit(1);

  if (existente) {
    const parche: { dni?: string; patente?: string } = {};
    if (!existente.dni && datos.dni) parche.dni = datos.dni;
    if (!existente.patente && datos.patente) parche.patente = datos.patente;

    if (Object.keys(parche).length > 0) {
      await tx.update(clientes).set(parche).where(eq(clientes.id, existente.id));
    }

    return {
      id: existente.id,
      nombre: existente.nombre,
      dni: parche.dni ?? existente.dni,
      celular: existente.celular,
    };
  }

  const [creado] = await tx
    .insert(clientes)
    .values({
      hotelId,
      nombre: datos.nombreHuesped,
      // dni null y origen "whatsapp": el original inventaba "WA-" + los últimos
      // 8 dígitos del teléfono, y dos teléfonos terminados igual quedaban
      // pegados al mismo cliente compartiendo reservas.
      dni: datos.dni ?? null,
      celular: datos.celular,
      patente: datos.patente ?? null,
      origen: "whatsapp",
    })
    .returning({
      id: clientes.id,
      nombre: clientes.nombre,
      dni: clientes.dni,
      celular: clientes.celular,
    });

  return creado;
}

/** Capacidad más grande cargada en el hotel: el tope de personas del bot. */
export async function maxPersonasDelHotel(tx: TenantDb): Promise<number> {
  const [fila] = await tx
    .select({ maxima: sql<number | null>`max(${habitaciones.capacidad})` })
    .from(habitaciones);

  return Math.max(1, fila?.maxima ?? 1);
}
