"use client";

import { seleccionarMejorHabitacion } from "@/app/api/reservas/_lib/seleccion";

/*
 * Todo lo que esta pantalla sabe de los endpoints, en un solo lugar: las formas
 * que devuelven, cómo se les habla y las cuentas de fechas que se hacen sin
 * preguntarle nada al servidor.
 *
 * No usa src/lib/cliente-api.ts a propósito. Ese cliente está hecho para el
 * panel: ante un 401 hace window.location.href = "/login" y tiene toda la
 * maquinaria del aviso de suscripción vencida. Acá del otro lado hay un huésped
 * sin cuenta; mandarlo al login sería mandarlo a la nada.
 *
 * Lleva "use client" aunque no tenga JSX: las llamadas usan window.location.
 * Sin la marca, un server component podría importarlo sin que nada se queje
 * hasta que reviente en producción.
 */

/* ─────────── FORMAS QUE DEVUELVEN LOS ENDPOINTS ─────────── */

/** Una habitación tal como la serializa /api/publico/disponibilidad. */
export type HabitacionPublica = {
  id: string;
  numero: number;
  tipo: string;
  capacidad: number;
  precio: number;
  precio_fijo: number | null;
  descripcion: string | null;
};

export type RespuestaDisponibilidad = {
  disponible: boolean;
  /** Presente solo cuando algo salió mal. El endpoint responde 200 igual. */
  error?: string;
  habitaciones_libres: number;
  total_habitaciones_adecuadas?: number;
  habitaciones_disponibles: HabitacionPublica[];
  disponibles_por_tipo?: Record<string, HabitacionPublica[]>;
  recomendacion?: {
    habitacion_recomendada: HabitacionPublica;
    razon: string;
  } | null;
};

export type ReservaConfirmada = {
  success: true;
  mensaje: string;
  confirmacion: string;
  habitacion_asignada: { numero: number; tipo: string; capacidad: number };
  precio_total: number;
  precio_por_noche: number;
  // Con ñ: es la clave que devuelve el servidor y es un identificador válido.
  seña_requerida: number;
  estado_pago: string;
  noches: number;
  checkin: string;
  checkout: string;
  huespedes: number;
  cliente: string;
  reserva_id: string;
  mascota: boolean;
  tipo_pago: string;
};

/** Falta de disponibilidad: viaja con HTTP 200 y success:false. */
type ReservaRechazada = {
  success: false;
  error?: string;
  alternativas?: string;
};

export type RespuestaReserva = ReservaConfirmada | ReservaRechazada;

export type DatosPago = {
  alias: string | null;
  cbu_cvu: string | null;
  titular: string | null;
};

export type HotelPublico = {
  nombre: string;
  moneda: string;
  /** Si el hotel recibe mascotas. Sin esto la página no ofrece la casilla. */
  aceptaMascotas: boolean;
  pago: DatosPago | null;
  /* WhatsApp del hotel. Llega solo con un codigo de confirmacion valido, igual
     que los datos de cobro: es el canal para el huesped que ya reservo. */
  contacto: string | null;
};

/**
 * Lo que la pantalla le prometió al huésped en el momento de apretar
 * "Confirmar", para poder compararlo contra lo que devolvió el servidor.
 *
 * El precio de la tarjeta y el de la reserva NO son necesariamente el mismo:
 * `calcularPrecioDinamico` depende de la ocupación del rango, así que basta con
 * que alguien reserve entre la búsqueda y la confirmación para que suba. Y si
 * se llevan justo la habitación elegida, el servidor asigna otra de la misma
 * categoría, que puede tener otro precio fijo. Mostrar el total nuevo sin decir
 * que cambió es cobrarle al huésped un número distinto del que aceptó.
 */
export type Cotizacion = {
  tipo: string;
  precioPorNoche: number;
};

/* ─────────── LO QUE ESCRIBE EL HUÉSPED ─────────── */

/*
 * El formulario guarda los números como texto, igual que la pantalla de
 * configuración: un input controlado atado a un number no se puede vaciar
 * —al borrar el último dígito se rellenaría solo con un 0— y no hay forma de
 * escribir "12" sin pasar por el 1.
 */
export type Busqueda = {
  checkin: string;
  checkout: string;
  huespedes: string;
  mascota: boolean;
};

export type DatosHuesped = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  requests: string;
};

/* ─────────── ERRORES ─────────── */

export class ErrorPublico extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ErrorPublico";
  }
}

const SIN_CONEXION =
  "No pudimos conectarnos con el hotel. Revisá tu conexión y probá de nuevo.";
const TARDO_DEMASIADO =
  "El hotel tardó demasiado en responder. Probá de nuevo en un momento.";
const RESPUESTA_RARA =
  "El hotel no está respondiendo bien en este momento. Probá de nuevo en un rato.";

/*
 * NUNCA decirle "probá de nuevo" a alguien cuyo POST se cortó sin respuesta.
 *
 * Abortar el fetch NO cancela nada del lado del servidor: la transacción sigue
 * y puede haber insertado la reserva. Si el corte llega después del COMMIT, el
 * huésped ve un error, aprieta otra vez y termina con DOS reservas —dos
 * habitaciones bloqueadas, una seña, y un hotel que no entiende nada—. El
 * endpoint no acepta clave de idempotencia, así que lo único que se puede hacer
 * desde acá es no empujarlo a reintentar a ciegas.
 */
const RESERVA_SIN_RESPUESTA =
  "Se cortó la conexión antes de que el hotel confirmara, así que no sabemos " +
  "si la reserva quedó tomada. Antes de mandarla de nuevo, escribile al hotel " +
  "para chequear: si ya está, reintentar crea una segunda.";

const MS_LIMITE = 15_000;

/*
 * El POST tiene su propio presupuesto, tres veces más largo que el de las
 * lecturas. Crear una reserva son varias consultas más dos INSERT, y sobre un
 * arranque en frío con la base dormida —y una conexión de celular en el
 * pasillo de un hotel— quince segundos se alcanzan sin que nada esté roto.
 * Cada corte prematuro es una reserva duplicada en potencia (ver arriba), así
 * que acá conviene esperar de más y no de menos.
 */
const MS_LIMITE_RESERVA = 45_000;

/* ─────────── LLAMADAS ─────────── */

/** El nombre del hotel. Con `confirmacion`, además los datos de transferencia. */
export async function traerHotel(
  slug: string,
  confirmacion?: string,
): Promise<HotelPublico> {
  const url = new URL("/api/publico/hotel", window.location.origin);
  url.searchParams.set("hotel", slug);
  if (confirmacion) url.searchParams.set("confirmacion", confirmacion);

  const { respuesta, cuerpo } = await pedir(url);

  if (!respuesta.ok) {
    throw new ErrorPublico(mensajeDeError(cuerpo, respuesta.status), respuesta.status);
  }

  const hotel = cuerpo as HotelPublico | null;
  if (!hotel || typeof hotel.nombre !== "string") {
    throw new ErrorPublico(RESPUESTA_RARA, respuesta.status);
  }
  return hotel;
}

export async function consultarDisponibilidad(
  slug: string,
  busqueda: Busqueda,
): Promise<RespuestaDisponibilidad> {
  const url = new URL("/api/publico/disponibilidad", window.location.origin);
  url.searchParams.set("hotel", slug);
  url.searchParams.set("checkin", busqueda.checkin);
  url.searchParams.set("checkout", busqueda.checkout);
  url.searchParams.set("huespedes", busqueda.huespedes);

  const { respuesta, cuerpo } = await pedir(url);

  /*
   * El límite de este endpoint es por IP y se corta en 10 minutos, pero el
   * mensaje del servidor ("Demasiados intentos. Probá de nuevo en 10 minutos.")
   * suena a bloqueo. Para alguien que solo estaba probando fechas es un
   * "esperá", no un error del sistema.
   */
  if (respuesta.status === 429) {
    throw new ErrorPublico(
      "Estás consultando muy seguido. Probá de nuevo en un momento.",
      429,
    );
  }

  // El contrato de este endpoint es responder 200 con `disponible:false` ante
  // casi todo; los 4xx que sí salen (slug ausente, hotel dado de baja) traen el
  // mismo sobre con `error` adentro.
  const datos = cuerpo as RespuestaDisponibilidad | null;
  if (!datos || typeof datos.disponible !== "boolean") {
    throw new ErrorPublico(
      datos?.error ?? mensajeDeError(cuerpo, respuesta.status),
      respuesta.status,
    );
  }
  if (!respuesta.ok) {
    throw new ErrorPublico(datos.error ?? RESPUESTA_RARA, respuesta.status);
  }

  return datos;
}

export async function crearReserva(
  slug: string,
  entrada: {
    busqueda: Busqueda;
    tipo: string;
    datos: DatosHuesped;
  },
): Promise<RespuestaReserva> {
  const url = new URL("/api/reservas/web", window.location.origin);
  url.searchParams.set("hotel", slug);

  const { busqueda, tipo, datos } = entrada;

  const cuerpoPedido = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      firstName: datos.firstName.trim(),
      lastName: datos.lastName.trim(),
      email: datos.email.trim(),
      phone: datos.phone.trim(),
      checkin: busqueda.checkin,
      checkout: busqueda.checkout,
      roomType: tipo,
      guests: Number(busqueda.huespedes),
      // Vacío se omite: el servidor lo guardaría como "" en observaciones.
      requests: datos.requests.trim() || undefined,
      pet: busqueda.mascota,
      // tipoPago no se manda: el servidor pone "transferencia" por defecto, que
      // es el único medio que esta pantalla sabe explicar.
      // montoSeña TAMPOCO se manda: la seña la calcula el servidor.
    }),
  } satisfies RequestInit;

  let respuesta: Response;
  let cuerpo: unknown;

  try {
    ({ respuesta, cuerpo } = await pedir(url, cuerpoPedido, MS_LIMITE_RESERVA));
  } catch (error) {
    /*
     * status 0 es el que pone `pedir` cuando NO hubo respuesta: se cortó la red
     * o venció el reloj. En una lectura eso es "probá de nuevo"; en este POST
     * es "puede que ya esté hecha". Se cambia el texto por el que no invita a
     * duplicar la reserva.
     */
    if (error instanceof ErrorPublico && error.status === 0) {
      throw new ErrorPublico(RESERVA_SIN_RESPUESTA, 0);
    }
    throw error;
  }

  /*
   * TAMPOCO ALCANZA CON MIRAR EL status 0.
   *
   * Arriba se atrapa el caso en que el navegador no recibió NADA. Pero hay un
   * segundo caso con exactamente la misma consecuencia y con status propio: la
   * función se pasó del tiempo máximo y la mató la plataforma (504), o el
   * gateway contestó 502/503. En todos esos la transacción del servidor ya
   * pudo haber hecho COMMIT y la respuesta se perdió después. El cuerpo ni
   * siquiera lo escribió la aplicación —es el HTML del gateway—, así que
   * mensajeDeError cae en el genérico "probá de nuevo en un rato": justo la
   * frase que no hay que decirle a alguien que quizá ya tiene la reserva.
   *
   * Un 4xx, y un 5xx que SÍ trae nuestro sobre JSON, son seguros: si el
   * handler tira, withTenant deshace la transacción y no quedó nada escrito.
   */
  if (!respuesta.ok && puedeHaberQuedadoTomada(respuesta.status, cuerpo)) {
    throw new ErrorPublico(RESERVA_SIN_RESPUESTA, respuesta.status);
  }

  /*
   * Acá el 429 sí sale con el mensaje del servidor: su ventana es de una hora y
   * decirle "probá en un momento" a alguien que tiene que esperar sesenta
   * minutos lo deja recargando en vano.
   */
  if (!respuesta.ok) {
    throw new ErrorPublico(mensajeDeError(cuerpo, respuesta.status), respuesta.status);
  }

  const datosRespuesta = cuerpo as RespuestaReserva | null;
  if (!datosRespuesta || typeof datosRespuesta.success !== "boolean") {
    throw new ErrorPublico(RESPUESTA_RARA, respuesta.status);
  }

  return datosRespuesta;
}

/**
 * Si un POST que falló pudo, aun así, haber creado la reserva.
 *
 * 408/502/503/504 los pone la infraestructura, no la aplicación: la función se
 * quedó sin tiempo o el gateway se cansó de esperarla, y para entonces el
 * INSERT ya pudo estar commiteado. Y cualquier otro 5xx SIN nuestro sobre JSON
 * tampoco lo escribió la aplicación —si lo hubiera escrito manejarError,
 * vendría un `error` de texto—, así que se trata igual de indeterminado.
 *
 * Ante la duda se elige el falso positivo: decirle "chequeá antes de mandarla
 * de nuevo" a alguien cuya reserva nunca se creó cuesta un mensaje; decirle
 * "probá otra vez" a alguien que ya la tiene cuesta dos habitaciones
 * bloqueadas y una seña.
 */
function puedeHaberQuedadoTomada(status: number, cuerpo: unknown): boolean {
  if (status === 408 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  if (status < 500) return false;

  const esNuestro =
    typeof cuerpo === "object" &&
    cuerpo !== null &&
    typeof (cuerpo as { error?: unknown }).error === "string";

  return !esNuestro;
}

/* ─────────── PLOMERÍA HTTP ─────────── */

async function pedir(
  url: URL,
  opciones?: RequestInit,
  ms: number = MS_LIMITE,
): Promise<{ respuesta: Response; cuerpo: unknown }> {
  let respuesta: Response;

  try {
    respuesta = await fetch(url, {
      ...opciones,
      signal: AbortSignal.timeout(ms),
    });
  } catch (error) {
    const venció = error instanceof Error && error.name === "TimeoutError";
    throw new ErrorPublico(venció ? TARDO_DEMASIADO : SIN_CONEXION, 0);
  }

  // Un cuerpo que no es JSON no es nuestro: el portal cautivo de un wifi
  // devuelve 200 con su propio HTML. Se trata como respuesta ausente.
  const texto = await respuesta.text();
  let cuerpo: unknown = null;
  if (texto) {
    try {
      cuerpo = JSON.parse(texto);
    } catch {
      cuerpo = null;
    }
  }

  return { respuesta, cuerpo };
}

/** Etiquetas de los campos del POST, para que un 422 no hable en inglés. */
const ETIQUETAS: Record<string, string> = {
  firstName: "Nombre",
  lastName: "Apellido",
  email: "Email",
  phone: "Teléfono",
  checkin: "Fecha de entrada",
  checkout: "Fecha de salida",
  guests: "Cantidad de huéspedes",
  requests: "Pedidos especiales",
  roomType: "Tipo de habitación",
};

/**
 * El texto del servidor, tal cual. Los endpoints escriben mensajes pensados
 * para una persona ("La fecha de salida tiene que ser posterior a la de
 * entrada"), así que taparlos con un genérico sería perder información.
 */
function mensajeDeError(cuerpo: unknown, status: number): string {
  if (typeof cuerpo === "object" && cuerpo !== null) {
    const { error, detalles } = cuerpo as {
      error?: unknown;
      detalles?: unknown;
    };

    if (Array.isArray(detalles) && detalles.length > 0) {
      const lista = (detalles as { campo?: string; mensaje?: string }[])
        .map((d) => {
          const etiqueta = d.campo ? (ETIQUETAS[d.campo] ?? d.campo) : "";
          return etiqueta ? `${etiqueta}: ${d.mensaje}` : (d.mensaje ?? "");
        })
        .filter(Boolean);
      if (lista.length > 0) return lista.join(" · ");
    }

    if (typeof error === "string" && error) return error;
  }

  // Sin cuerpo útil: el que contestó puede no haber sido la aplicación.
  if (status === 404) return "No encontramos este hotel.";
  return RESPUESTA_RARA;
}

/** El texto mostrable de cualquier cosa que caiga en un catch. */
export function textoDeError(error: unknown, porDefecto: string): string {
  if (error instanceof ErrorPublico) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return porDefecto;
}

/* ─────────── FECHAS (aaaa-mm-dd, sin librerías) ─────────── */

/*
 * Las fechas van y vuelven como texto "aaaa-mm-dd" y nunca se convierten a Date
 * local: `new Date("2026-03-15")` se interpreta en UTC y en Argentina devuelve
 * el 14 a las 21:00, que es como se corren los días de una estadía sin que
 * nadie entienda por qué. Las cuentas se hacen sobre las partes.
 */

function aMediodiaUTC(iso: string): number {
  const [a, m, d] = iso.split("-").map(Number);
  return Date.UTC(a, m - 1, d, 12);
}

/** Hoy según el reloj del celular del huésped, que es el que él ve. */
export function hoyISO(): string {
  const ahora = new Date();
  const dd = (n: number) => String(n).padStart(2, "0");
  return `${ahora.getFullYear()}-${dd(ahora.getMonth() + 1)}-${dd(ahora.getDate())}`;
}

export function sumarDias(iso: string, dias: number): string {
  const fecha = new Date(aMediodiaUTC(iso) + dias * 86_400_000);
  const dd = (n: number) => String(n).padStart(2, "0");
  return `${fecha.getUTCFullYear()}-${dd(fecha.getUTCMonth() + 1)}-${dd(fecha.getUTCDate())}`;
}

export function nochesEntre(checkin: string, checkout: string): number {
  if (!esFecha(checkin) || !esFecha(checkout)) return 0;
  const noches = Math.round(
    (aMediodiaUTC(checkout) - aMediodiaUTC(checkin)) / 86_400_000,
  );
  return noches > 0 ? noches : 0;
}

/** "2026-03-15" ⇒ "dom, 15 mar". Para los resúmenes, donde el ancho es de 375px. */
export function fechaCorta(iso: string): string {
  return formatear(iso, { weekday: "short", day: "numeric", month: "short" });
}

/**
 * "2026-03-15" ⇒ "dom, 15 de marzo de 2026". Con año: la confirmación es lo
 * único que el huésped guarda, y una reserva para el verano que viene sin año
 * es ambigua justo cuando importa.
 */
export function fechaLarga(iso: string): string {
  return formatear(iso, {
    weekday: "short",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatear(iso: string, opciones: Intl.DateTimeFormatOptions): string {
  if (!esFecha(iso)) return iso;
  return new Intl.DateTimeFormat("es-AR", {
    // El instante se armó al mediodía UTC, así que se lee en UTC: cualquier
    // otra zona correría el día.
    timeZone: "UTC",
    ...opciones,
  }).format(new Date(aMediodiaUTC(iso)));
}

/**
 * Forma aaaa-mm-dd Y día que existe de verdad.
 *
 * El regex solo no alcanza: "2026-02-31" lo pasa, y Date.UTC(2026, 1, 31) se
 * corre en silencio al 3 de marzo. En un navegador con <input type="date">
 * nativo eso no llega nunca, pero donde el input degrada a texto (o si alguien
 * pega el valor) la pantalla mostraría —y el servidor recibiría— un día
 * distinto del que se tipeó, sin un solo error a la vista.
 */
function esFecha(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;

  const [a, m, d] = iso.split("-").map(Number);
  const fecha = new Date(Date.UTC(a, m - 1, d, 12));

  return (
    fecha.getUTCFullYear() === a &&
    fecha.getUTCMonth() === m - 1 &&
    fecha.getUTCDate() === d
  );
}

/* ─────────── VALIDACIÓN, ANTES DE MOLESTAR AL SERVIDOR ─────────── */

export function validarBusqueda(busqueda: Busqueda): string | null {
  if (!esFecha(busqueda.checkin)) return "Elegí la fecha de entrada.";
  if (!esFecha(busqueda.checkout)) return "Elegí la fecha de salida.";

  // Comparación de texto: "aaaa-mm-dd" ordena igual como cadena que como fecha.
  if (busqueda.checkin < hoyISO()) {
    return "La fecha de entrada no puede ser anterior a hoy.";
  }
  if (busqueda.checkout <= busqueda.checkin) {
    return "La fecha de salida tiene que ser posterior a la de entrada.";
  }

  const huespedes = Number(busqueda.huespedes);
  if (!Number.isInteger(huespedes) || huespedes < 1 || huespedes > 30) {
    return "La cantidad de huéspedes tiene que ser un número entre 1 y 30.";
  }

  return null;
}

export function validarDatos(datos: DatosHuesped): string | null {
  if (!datos.firstName.trim()) return "Escribí tu nombre.";
  if (!datos.lastName.trim()) return "Escribí tu apellido.";

  // Deliberadamente laxa: quien valida el email de verdad es el servidor con
  // Zod. Acá solo se atajan los dedos evidentes sin rechazar direcciones raras
  // pero válidas.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(datos.email.trim())) {
    return "Revisá el email: le falta algo.";
  }

  // El mismo criterio que el servidor: seis dígitos reales, sin contar
  // paréntesis, guiones ni espacios.
  if (datos.phone.replace(/\D/g, "").length < 6) {
    return "El teléfono tiene que tener al menos 6 números.";
  }

  return null;
}

/* ─────────── OPCIONES QUE SE LE MUESTRAN AL HUÉSPED ─────────── */

export type OpcionTipo = {
  tipo: string;
  /** La habitación que el servidor va a asignar si elige este tipo. */
  habitacion: HabitacionPublica;
  /** Cuántas quedan libres de este tipo. */
  libres: number;
  precioPorNoche: number;
  total: number;
  recomendada: boolean;
};

/**
 * Las habitaciones libres agrupadas por categoría, una tarjeta por categoría.
 *
 * POR QUÉ POR CATEGORÍA Y NO UNA POR HABITACIÓN
 * POST /api/reservas/web no acepta un id de habitación: acepta `roomType` y la
 * habitación concreta la elige el servidor. Mostrar "Habitación 12" y que la
 * reserva salga con la 7 sería mentirle al huésped en la única pantalla donde
 * no hay nadie para explicarle.
 *
 * POR QUÉ IMPORTA seleccionarMejorHabitacion EN VEZ DE COPIAR EL CRITERIO
 * Es LA MISMA función que corre el servidor cuando decide qué habitación
 * asignar (capacidad más ajustada, después la más barata, después el número más
 * bajo). Reescribir acá el desempate significaría que un día el precio de la
 * tarjeta y el de la confirmación dejan de coincidir sin que nadie lo note. Es
 * pura y no toca la base, así que entra al bundle del navegador sin arrastrar
 * nada — pero su lugar natural es src/lib (ver `necesitaNucleo`).
 */
export function opcionesPorTipo(
  respuesta: RespuestaDisponibilidad,
  huespedes: number,
  noches: number,
): OpcionTipo[] {
  const porTipo = respuesta.disponibles_por_tipo ?? agrupar(respuesta.habitaciones_disponibles);
  const idRecomendada = respuesta.recomendacion?.habitacion_recomendada.id ?? null;

  const opciones: OpcionTipo[] = [];

  for (const [tipo, habitaciones] of Object.entries(porTipo)) {
    if (habitaciones.length === 0) continue;

    /*
     * El rango de precios (precio_minimo/precio_maximo) NO viaja en la
     * respuesta pública, a propósito: revela el piso al que el hotel vende. La
     * selección no lo mira, así que van en null.
     */
    const elegida = seleccionarMejorHabitacion(
      habitaciones.map((h) => ({
        id: h.id,
        numero: h.numero,
        tipo: h.tipo,
        capacidad: h.capacidad,
        precio: h.precio,
        precioFijo: h.precio_fijo,
        precioMinimo: null,
        precioMaximo: null,
        descripcion: h.descripcion,
      })),
      huespedes,
      tipo,
    );
    if (!elegida) continue;

    const habitacion = habitaciones.find((h) => h.id === elegida.id) ?? habitaciones[0];

    opciones.push({
      tipo,
      habitacion,
      libres: habitaciones.length,
      precioPorNoche: habitacion.precio,
      total: habitacion.precio * noches,
      recomendada: habitacion.id === idRecomendada,
    });
  }

  return opciones.sort((a, b) => a.precioPorNoche - b.precioPorNoche);
}

function agrupar(
  habitaciones: HabitacionPublica[],
): Record<string, HabitacionPublica[]> {
  const porTipo: Record<string, HabitacionPublica[]> = {};
  for (const h of habitaciones) (porTipo[h.tipo] ??= []).push(h);
  return porTipo;
}
