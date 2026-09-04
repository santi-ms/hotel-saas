"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, FileText, Printer, X } from "lucide-react";
import type { SesionCliente } from "@/hooks/useSesion";
import { api, mensajeDeError } from "@/lib/cliente-api";
import { partesEn } from "@/lib/fechas";
import { formatearMoneda, formatearMonedaDecimal } from "@/lib/moneda";

/*
 * Ticket térmico de 80mm de un PEDIDO del restobar.
 *
 * ────────── POR QUÉ CAMBIA EL MECANISMO DE IMPRESIÓN ──────────
 * El original abría `window.open("", "_blank", "width=400,height=600")` y le
 * escribía adentro un documento HTML completo con su propio CSS de impresión.
 * Dos problemas reales de mostrador: cualquier bloqueador de popups lo mata (y
 * el original NO avisaba nada cuando pasaba: se quedaban esperando un ticket
 * que nunca salía), y el CSS de impresión quedaba duplicado fuera de la app.
 *
 * Acá el ticket se renderiza en la misma página dentro de `.area-impresion` —
 * globals.css ya oculta todo lo demás al imprimir y fija @page a 80mm — y se
 * dispara `window.print()`. Sin popup, sin CSS duplicado, sin bloqueo posible.
 *
 * Se conserva todo lo que ve el huésped: 32 columnas monoespaciadas, el mismo
 * orden de datos, 10pt de tipografía y la impresión automática al montar.
 *
 * ────────── POR QUÉ VIVE ACÁ LO COMPARTIDO ──────────
 * Todo lo que está entre "PIEZAS COMPARTIDAS" y "TICKET DE PEDIDO" lo usan los
 * dos comprobantes. Vive en este archivo porque el port de esta tanda son
 * exactamente dos archivos; cuando exista `components/ticket-comun.tsx` hay que
 * mudarlo tal cual (ver `pendientes`). TicketAlojamiento.tsx lo importa de acá.
 */

/* ═════════════════ PIEZAS COMPARTIDAS ═════════════════ */

/** Ancho de la térmica en caracteres. Los separadores y el centrado dependen de esto. */
export const ANCHO_TICKET = 32;
export const SEPARADOR_FUERTE = "=".repeat(ANCHO_TICKET);
export const SEPARADOR = "-".repeat(ANCHO_TICKET);

/**
 * Lo que el ticket necesita saber del hotel. Es un subconjunto estructural de
 * `SesionCliente["hotel"]`, así que una pantalla que ya llamó a useSesion()
 * puede pasar su `hotel` tal cual.
 */
export type DatosHotelTicket = {
  nombre: string;
  moneda: string;
  zonaHoraria: string;
};

type EstadoHotel = {
  cargando: boolean;
  hotel: DatosHotelTicket | null;
  error: string | null;
};

export type ResultadoHotelTicket = EstadoHotel & { reintentar: () => void };

/**
 * Config del hotel para el ticket: la que le pasan por props o, si no vino, la
 * que devuelve GET /api/auth/sesion.
 *
 * El ticket NO puede imprimirse sin esto: el símbolo de moneda y la zona
 * horaria salen del hotel, no son más ARS y Buenos Aires fijos. Se prefiere la
 * prop porque el pedido de red demora la impresión y puede fallar justo cuando
 * el huésped está esperando el comprobante.
 */
export function useHotelDelTicket(
  provisto?: DatosHotelTicket | null,
): ResultadoHotelTicket {
  const [estado, setEstado] = useState<EstadoHotel>({
    cargando: true,
    hotel: null,
    error: null,
  });
  const [intento, setIntento] = useState(0);

  const reintentar = useCallback(() => {
    setEstado({ cargando: true, hotel: null, error: null });
    setIntento((n) => n + 1);
  }, []);

  const hayProvisto = Boolean(provisto);

  useEffect(() => {
    if (hayProvisto) return;

    let vivo = true;
    api
      .get<SesionCliente>("/api/auth/sesion")
      .then((sesion) => {
        if (!vivo) return;
        if (!sesion?.hotel) {
          setEstado({
            cargando: false,
            hotel: null,
            error: "La sesión no tiene un hotel asociado",
          });
          return;
        }
        setEstado({ cargando: false, hotel: sesion.hotel, error: null });
      })
      .catch((error: unknown) => {
        if (!vivo) return;
        setEstado({
          cargando: false,
          hotel: null,
          error: mensajeDeError(
            error,
            "No se pudo leer la configuración del hotel",
          ),
        });
      });

    return () => {
      vivo = false;
    };
  }, [hayProvisto, intento]);

  if (provisto) {
    return { hotel: provisto, cargando: false, error: null, reintentar };
  }
  return { ...estado, reintentar };
}

/* ─────────── ARMADO DEL TEXTO ─────────── */

/** Centra en el ancho del ticket. El original clavaba los espacios a mano; con
 *  el nombre del hotel variable eso ya no sirve. */
export function centrar(texto: string, ancho = ANCHO_TICKET): string {
  const limpio = texto.trim();
  if (limpio.length >= ancho) return limpio.slice(0, ancho);
  return " ".repeat(Math.floor((ancho - limpio.length) / 2)) + limpio;
}

/**
 * Centra un texto que puede no entrar en una línea, repartiéndolo en varias.
 *
 * `centrar()` sola trunca a 32 caracteres, y el membrete del comprobante es el
 * nombre del hotel: en un SaaS eso es texto de largo desconocido, y cortarlo
 * dejaría a "Hostería Los Álamos de Purmamarca" impresa por la mitad en el
 * papel que se le entrega al huésped.
 */
export function centrarVarias(texto: string, ancho = ANCHO_TICKET): string[] {
  return envolver(texto, ancho).map((linea) => centrar(linea, ancho));
}

/**
 * Elige cómo se imprimen los importes de UN ticket.
 *
 * `formatearMoneda` redondea a entero, que es lo correcto para un hotel en
 * pesos y es lo que se ve hoy en pantalla. Pero este papel se le entrega al
 * huésped: si hay centavos y se redondea línea por línea, las líneas dejan de
 * sumar el total impreso —dos ítems de 0,75 aparecen como "1" cada uno y el
 * total como "2"—. Con la moneda saliendo de la configuración del hotel eso
 * deja de ser hipotético: en USD o BRL los centavos se usan.
 *
 * Por eso la decisión se toma una sola vez por ticket y mirando TODOS sus
 * importes: si son todos enteros se imprime sin decimales (idéntico a lo que
 * ve hoy un hotel en ARS); si alguno tiene centavos, el ticket entero va con
 * dos decimales. Nunca una mezcla, que sería peor que cualquiera de las dos.
 */
export function formateadorDeImportes(
  moneda: string,
  importes: number[],
): (valor: number) => string {
  const hayCentavos = importes.some(
    (n) => Number.isFinite(n) && !Number.isInteger(n),
  );
  return hayCentavos
    ? (valor) => formatearMonedaDecimal(valor, moneda)
    : (valor) => formatearMoneda(valor, moneda);
}

/**
 * Etiqueta a la izquierda, importe pegado al borde derecho.
 *
 * Reemplaza al padding fijo del original (`'TOTAL:' + 20 espacios`), que
 * asumía importes de ancho conocido en pesos. Con la moneda del hotel el
 * importe puede medir cualquier cosa, y un monto cortado en un comprobante que
 * se le entrega al huésped no es una opción: si no entra, se separa con un solo
 * espacio y el `pre-wrap` lo baja de línea.
 */
export function fila(
  izquierda: string,
  derecha: string,
  ancho = ANCHO_TICKET,
): string {
  const relleno = ancho - izquierda.length - derecha.length;
  return relleno > 0
    ? izquierda + " ".repeat(relleno) + derecha
    : `${izquierda} ${derecha}`;
}

/** Parte un texto libre en líneas de 32 columnas, sin cortar palabras al medio. */
export function envolver(texto: string, ancho = ANCHO_TICKET): string[] {
  const lineas: string[] = [];
  let actual = "";

  for (const palabra of texto.trim().split(/\s+/)) {
    if (!palabra) continue;

    let resto = palabra;
    while (resto.length > ancho) {
      if (actual) {
        lineas.push(actual);
        actual = "";
      }
      lineas.push(resto.slice(0, ancho));
      resto = resto.slice(ancho);
    }

    if (!actual) actual = resto;
    else if (actual.length + 1 + resto.length <= ancho) actual += ` ${resto}`;
    else {
      lineas.push(actual);
      actual = resto;
    }
  }

  if (actual) lineas.push(actual);
  return lineas;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Número visible del comprobante.
 *
 * El original imprimía `Pedido #12`: el id era un entero. Ahora es un uuid de
 * 36 caracteres que no entra en el ancho del ticket y que nadie puede dictar
 * por teléfono, así que se muestran los primeros 8 en mayúsculas — la misma
 * convención que usa el backend en los mensajes de conflicto de reservas.
 * Cualquier otro id (un "TEMP" de vista previa) se imprime tal cual.
 */
export function numeroCorto(id: string | number | null | undefined): string {
  const texto = String(id ?? "").trim();
  if (!texto) return "-";
  return UUID.test(texto) ? texto.slice(0, 8).toUpperCase() : texto;
}

type PartesFecha = { año: number; mes: number; dia: number; hora: number; minuto: number };

// Fecha-hora local del hotel sin offset: es como serializa las reservas
// `fechaLocalISO()` en el backend. Sin zona explícita NO hay que construir un
// Date: `new Date("2025-09-03T14:00:00")` lo interpretaría en la zona del
// dispositivo, que puede no ser la del hotel.
const SIN_ZONA =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?$/;

function partesDeFecha(
  valor: string | Date | null | undefined,
  zonaHoraria: string,
): PartesFecha | null {
  if (!valor) return null;

  if (valor instanceof Date) {
    return Number.isNaN(valor.getTime()) ? null : partesEn(valor, zonaHoraria);
  }

  const crudo = valor.trim();
  const m = SIN_ZONA.exec(crudo);
  if (m) {
    return {
      año: Number(m[1]),
      mes: Number(m[2]),
      dia: Number(m[3]),
      hora: m[4] ? Number(m[4]) : 0,
      minuto: m[5] ? Number(m[5]) : 0,
    };
  }

  // Con Z u offset explícito (así serializa los pedidos el backend) sí hay un
  // instante absoluto que hay que llevar a la zona del hotel.
  const fecha = new Date(crudo);
  return Number.isNaN(fecha.getTime()) ? null : partesEn(fecha, zonaHoraria);
}

const dd = (n: number) => String(n).padStart(2, "0");

/** "DD/MM/YYYY" en la zona del hotel, o "N/A". */
export function fechaCorta(
  valor: string | Date | null | undefined,
  zonaHoraria: string,
): string {
  const p = partesDeFecha(valor, zonaHoraria);
  return p ? `${dd(p.dia)}/${dd(p.mes)}/${p.año}` : "N/A";
}

/** "HH:mm" en la zona del hotel, o "N/A". */
export function horaCorta(
  valor: string | Date | null | undefined,
  zonaHoraria: string,
): string {
  const p = partesDeFecha(valor, zonaHoraria);
  return p ? `${dd(p.hora)}:${dd(p.minuto)}` : "N/A";
}

/** "DD/MM/YYYY HH:mm" en la zona del hotel, o "N/A". */
export function fechaHoraCorta(
  valor: string | Date | null | undefined,
  zonaHoraria: string,
): string {
  const p = partesDeFecha(valor, zonaHoraria);
  return p ? `${dd(p.dia)}/${dd(p.mes)}/${p.año} ${dd(p.hora)}:${dd(p.minuto)}` : "N/A";
}

/**
 * Noches de una estadía, contadas como días de calendario en la zona del hotel.
 *
 * El original hacía `Math.ceil((new Date(out) - new Date(in)) / 86400000)`, que
 * depende de la zona del dispositivo y del horario de verano. Contando días
 * calendarios el resultado es el mismo para las reservas de medianoche a
 * medianoche y deja de correrse un día en un hotel con otra zona horaria.
 * Devuelve 0 si falta alguna fecha (el original tampoco imprimía la línea).
 */
export function nochesDeEstadia(
  checkin: string | Date | null | undefined,
  checkout: string | Date | null | undefined,
  zonaHoraria: string,
): number {
  const a = partesDeFecha(checkin, zonaHoraria);
  const b = partesDeFecha(checkout, zonaHoraria);
  if (!a || !b) return 0;

  const ms =
    Date.UTC(b.año, b.mes - 1, b.dia) - Date.UTC(a.año, a.mes - 1, a.dia);
  return Math.max(0, Math.round(ms / 86_400_000));
}

/* ─────────── MARCO VISUAL Y DISPARO DE LA IMPRESIÓN ─────────── */

export type PropsMarcoTicket = {
  /** Título del panel en pantalla. No se imprime. */
  titulo: string;
  /** Ticket ya armado. `null` mientras no haya nada imprimible. */
  texto: string | null;
  cargando: boolean;
  error: string | null;
  /** Mensaje del estado vacío. Si viene, no se imprime nada. */
  vacio: string | null;
  autoImprimir: boolean;
  onReintentar?: () => void;
  onClose?: () => void;
};

/**
 * Panel de impresión: vista previa en pantalla (marcada `sin-imprimir`) y, en
 * paralelo, el único bloque que sale por la térmica (`area-impresion`).
 *
 * Los dos van en un portal a <body> para que ningún contenedor `relative` de la
 * pantalla que monta el ticket se convierta en el origen del `position:absolute`
 * que globals.css le aplica al área de impresión y le corra el papel.
 */
export function MarcoTicket({
  titulo,
  texto,
  cargando,
  error,
  vacio,
  autoImprimir,
  onReintentar,
  onClose,
}: PropsMarcoTicket) {
  const [montado, setMontado] = useState(false);
  const [errorImpresion, setErrorImpresion] = useState<string | null>(null);
  const yaImprimio = useRef(false);

  useEffect(() => setMontado(true), []);

  const listo = texto !== null && !cargando && !error && !vacio;

  const imprimir = useCallback(() => {
    setErrorImpresion(null);
    try {
      window.print();
    } catch (e: unknown) {
      setErrorImpresion(
        mensajeDeError(e, "No se pudo abrir el diálogo de impresión"),
      );
    }
  }, []);

  // Impresión automática, una sola vez por montaje y recién cuando el texto
  // está pintado: si el diálogo abre antes, imprime una hoja en blanco.
  useEffect(() => {
    if (!montado || !listo || !autoImprimir || yaImprimio.current) return;
    yaImprimio.current = true;
    const id = window.setTimeout(imprimir, 120);
    return () => window.clearTimeout(id);
  }, [montado, listo, autoImprimir, imprimir]);

  // El original desmontaba el componente con un setTimeout de 1000ms elegido a
  // ojo, que a veces se lo llevaba puesto antes de que el usuario tocara
  // "Imprimir". `afterprint` avisa cuando el diálogo se cerró de verdad.
  useEffect(() => {
    if (!onClose) return;
    const alTerminar = () => onClose();
    window.addEventListener("afterprint", alTerminar);
    return () => window.removeEventListener("afterprint", alTerminar);
  }, [onClose]);

  useEffect(() => {
    if (!onClose) return;
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [onClose]);

  if (!montado) return null;

  return createPortal(
    <>
      <div
        className="sin-imprimir fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        onClick={() => onClose?.()}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={titulo}
          className="w-full max-w-sm overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <header className="flex items-center justify-between gap-3 border-b border-outline-variant/60 px-4 py-3">
            <div className="flex items-center gap-2">
              <Printer className="h-4 w-4 text-primary" />
              <h2 className="text-sm font-bold text-on-surface">{titulo}</h2>
            </div>
            <button
              type="button"
              onClick={() => onClose?.()}
              aria-label="Cerrar"
              className="rounded-lg p-1.5 text-on-surface-variant transition-colors hover:bg-surface-container-high"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div className="p-4">
            {cargando ? (
              <div className="space-y-2" aria-busy="true" aria-label="Cargando">
                <div className="h-3 w-2/3 animate-pulse rounded bg-surface-container-high" />
                <div className="h-3 w-full animate-pulse rounded bg-surface-container-high" />
                <div className="h-3 w-1/2 animate-pulse rounded bg-surface-container-high" />
                <div className="h-3 w-5/6 animate-pulse rounded bg-surface-container-high" />
              </div>
            ) : error ? (
              <div className="flex items-start gap-2 rounded-lg border border-error/40 bg-error-container p-3 text-on-error-container">
                <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                <div className="space-y-2">
                  <p className="text-sm font-medium">{error}</p>
                  {onReintentar ? (
                    <button
                      type="button"
                      onClick={onReintentar}
                      className="rounded-lg bg-surface-container-lowest px-3 py-1.5 text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container"
                    >
                      Reintentar
                    </button>
                  ) : null}
                </div>
              </div>
            ) : vacio ? (
              <div className="flex flex-col items-center gap-2 py-6 text-center">
                <FileText className="h-8 w-8 text-outline" />
                <p className="max-w-xs text-sm text-on-surface-variant">{vacio}</p>
              </div>
            ) : (
              <>
                <pre className="max-h-[45vh] overflow-y-auto rounded-lg border border-outline-variant bg-white p-3 font-mono text-[11px] leading-tight break-words whitespace-pre-wrap text-black">
                  {texto}
                </pre>
                <p className="mt-3 text-xs text-on-surface-variant">
                  Elegí la impresora térmica de 80mm en el diálogo. No uses
                  &quot;Guardar como PDF&quot;.
                </p>
              </>
            )}

            {errorImpresion ? (
              <p className="mt-3 text-xs font-medium text-error">{errorImpresion}</p>
            ) : null}
          </div>

          <footer className="flex items-center justify-end gap-2 border-t border-outline-variant/60 px-4 py-3">
            <button
              type="button"
              onClick={() => onClose?.()}
              className="rounded-lg px-3 py-2 text-sm font-medium text-on-surface-variant transition-colors hover:bg-surface-container-high"
            >
              Cerrar
            </button>
            <button
              type="button"
              onClick={imprimir}
              disabled={!listo}
              className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-container disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Printer className="h-4 w-4" />
              Imprimir
            </button>
          </footer>
        </div>
      </div>

      {/*
        Lo único que llega al papel. `hidden print:block` lo saca de la pantalla
        sin usar visibility ni estilos inline, que le ganarían por especificidad
        a la regla de globals.css que lo hace visible al imprimir.
      */}
      {listo ? (
        <div className="area-impresion hidden print:block">
          <pre className="m-0 w-[80mm] p-[2mm] font-mono text-[10pt] leading-[1.2] break-words whitespace-pre-wrap text-black">
            {texto}
          </pre>
        </div>
      ) : null}
    </>,
    document.body,
  );
}

/* ═════════════════ TICKET DE PEDIDO ═════════════════ */

/** Item tal cual lo devuelve GET /api/pedidos (y tal cual lo arma el carrito). */
export type ItemTicket = {
  descripcion: string;
  cantidad: number;
  precio: number | string;
};

/**
 * Pedido imprimible. Los nombres son los de `PedidoSerializado` del backend
 * (snake_case), así que la respuesta de /api/pedidos y /api/pedidos-dia se pasa
 * tal cual.
 *
 * OJO con `habitacion_id`: en pedidos ES el número de habitación (el backend lo
 * traduce del uuid antes de responder), por eso se imprime directo.
 */
export type PedidoImprimible = {
  id: string | number;
  fecha?: string | Date | null;
  habitacion_id?: number | null;
  externo?: boolean | null;
  items: ItemTicket[];
  /** Si no viene, se calcula sumando los items (vista previa sin guardar). */
  monto?: number | string | null;
  forma_pago?: string | null;
};

export type PropsTicketTermico = {
  pedido: PedidoImprimible;
  /** Config del hotel. Si no viene, el componente la pide a /api/auth/sesion. */
  hotel?: DatosHotelTicket | null;
  /** Se llama cuando se cierra el diálogo de impresión o el panel. */
  onClose?: () => void;
  /** Dispara la impresión sola al montar, como el original. Default: true. */
  autoImprimir?: boolean;
};

function armarTicketPedido(
  pedido: PedidoImprimible,
  items: ItemTicket[],
  hotel: DatosHotelTicket,
  emitido: Date,
): string {
  const { moneda, zonaHoraria } = hotel;

  // Los items se normalizan ANTES de escribir la primera línea porque para
  // elegir el formato de los importes hay que conocerlos a todos.
  const renglones = items.map((item) => {
    const cantidad = Number(item.cantidad) || 0;
    const precio = Number(item.precio) || 0;
    return {
      cantidad,
      precio,
      subtotal: cantidad * precio,
      // Se corta a 20 caracteres, igual que el original: es lo que entra sin
      // empujar el importe fuera del ancho del papel.
      descripcion: (item.descripcion ?? "").substring(0, 20),
    };
  });

  const suma = renglones.reduce((acc, r) => acc + r.subtotal, 0);
  const declarado = Number(pedido.monto);
  const total =
    pedido.monto === null ||
    pedido.monto === undefined ||
    pedido.monto === "" ||
    !Number.isFinite(declarado)
      ? suma
      : declarado;

  const importe = formateadorDeImportes(moneda, [
    ...renglones.map((r) => r.precio),
    ...renglones.map((r) => r.subtotal),
    total,
  ]);

  const l: string[] = [];

  l.push(SEPARADOR_FUERTE);
  l.push(...centrarVarias(hotel.nombre.toUpperCase()));
  l.push(centrar("Sistema de Gestion"));
  l.push(SEPARADOR_FUERTE);
  l.push("");
  l.push(`Pedido #${numeroCorto(pedido.id)}`);
  l.push(fechaHoraCorta(pedido.fecha ?? emitido, zonaHoraria));
  if (pedido.habitacion_id) l.push(`Habitacion: ${pedido.habitacion_id}`);
  l.push(`Tipo: ${pedido.externo ? "Pedido Externo" : "Pedido Interno"}`);
  l.push(SEPARADOR);
  l.push("");
  l.push("DETALLE DEL PEDIDO");
  l.push(SEPARADOR);

  for (const r of renglones) {
    l.push(fila(`${r.cantidad}x ${r.descripcion}`, importe(r.subtotal)));
    l.push(`    ${importe(r.precio)} c/u`);
  }

  l.push(SEPARADOR);
  l.push(fila("TOTAL:", importe(total)));
  l.push(SEPARADOR);
  l.push("");
  l.push(
    `Forma de Pago: ${
      pedido.forma_pago ? pedido.forma_pago.toUpperCase() : "NO ESPECIFICADA"
    }`,
  );
  l.push("");
  l.push(SEPARADOR);
  l.push("Gracias por su compra");
  l.push(
    `${fechaCorta(emitido, zonaHoraria)} - ${horaCorta(emitido, zonaHoraria)}`,
  );
  l.push(SEPARADOR_FUERTE);

  return l.join("\n");
}

export default function TicketTermico({
  pedido,
  hotel: hotelProp,
  onClose,
  autoImprimir = true,
}: PropsTicketTermico) {
  const { hotel, cargando, error, reintentar } = useHotelDelTicket(hotelProp);

  // Se congela el instante de emisión al montar: si se re-renderiza mientras el
  // diálogo está abierto, la hora del pie no puede cambiar bajo el papel.
  const [emitido] = useState(() => new Date());

  const items = pedido?.items ?? [];
  const vacio =
    items.length === 0
      ? "El pedido no tiene items cargados: no hay nada para imprimir."
      : null;

  const texto =
    hotel && !vacio ? armarTicketPedido(pedido, items, hotel, emitido) : null;

  return (
    <MarcoTicket
      titulo={`Ticket · Pedido #${numeroCorto(pedido?.id)}`}
      texto={texto}
      cargando={cargando}
      error={error}
      vacio={vacio}
      autoImprimir={autoImprimir}
      onReintentar={hotelProp ? undefined : reintentar}
      onClose={onClose}
    />
  );
}
