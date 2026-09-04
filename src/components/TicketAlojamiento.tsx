"use client";

import { useState } from "react";
import {
  MarcoTicket,
  SEPARADOR,
  SEPARADOR_FUERTE,
  centrar,
  centrarVarias,
  envolver,
  fechaCorta,
  fechaHoraCorta,
  fila,
  formateadorDeImportes,
  nochesDeEstadia,
  numeroCorto,
  useHotelDelTicket,
  type DatosHotelTicket,
} from "./TicketTermico";

/*
 * Comprobante térmico de 80mm de una RESERVA de alojamiento.
 *
 * Mismo mecanismo que TicketTermico (ver el comentario de aquel archivo: se
 * imprime dentro de `.area-impresion` con las reglas de globals.css en vez de
 * abrir un popup con su propio CSS) y mismas piezas compartidas, importadas de
 * ahí porque este port son dos archivos y todavía no hay un `ticket-comun`.
 *
 * TRES DIFERENCIAS DE DATOS CON EL ORIGINAL, TODAS DELIBERADAS:
 *
 * 1. HABITACIÓN. El original imprimía `reserva.habitacion_id`, que en la API
 *    vieja era el número de la habitación. Ahora es un uuid: imprimirlo sería
 *    entregarle al huésped 36 caracteres de basura. Se usa `habitacion_numero`,
 *    que es lo que serializa el backend junto a la reserva, y si no viene la
 *    línea directamente no se imprime.
 *
 * 2. PERSONAS. El original ya intentaba imprimir `cantidad_personas` y la API
 *    vieja nunca lo devolvía, así que la línea jamás salía. Ahora la columna
 *    existe (`reservas.cantidad_personas`) y el comprobante la imprime de
 *    verdad. No es una funcionalidad nueva: es la que estaba escrita y no
 *    funcionaba.
 *
 * 3. MASCOTA Y OBSERVACIONES. El original leía `observaciones_mascota`, un
 *    campo que el backend recibía y tiraba. El esquema nuevo separa `mascota`
 *    (booleano) de `observaciones` (texto libre de la reserva), así que se
 *    imprimen las dos cosas: el aviso de mascota y, aparte, las observaciones
 *    envueltas a 32 columnas para que no las corte el papel.
 */

/**
 * Reserva imprimible.
 *
 * Las claves canónicas son las que devuelve el backend en snake_case —incluida
 * `seña` con eñe, que es el contrato real, no un descuido— y además se aceptan
 * los equivalentes en camelCase, igual que hace `conAlias()` del lado del
 * servidor. Una pantalla puede pasar la respuesta de /api/reservas/dia tal cual.
 */
export type ReservaImprimible = {
  id: string | number;
  codigo_confirmacion?: string | null;
  codigoConfirmacion?: string | null;

  nombre_huesped?: string | null;
  nombreHuesped?: string | null;
  /** Fallback: el backend lo agrega cuando la reserva tiene cliente cargado. */
  cliente_nombre?: string | null;

  cantidad_personas?: number | null;
  cantidadPersonas?: number | null;

  /** Número visible de la habitación. El uuid (`habitacion_id`) NO se imprime. */
  habitacion_numero?: number | null;
  habitacionNumero?: number | null;

  fecha_checkin?: string | Date | null;
  fechaCheckin?: string | Date | null;
  fecha_checkout?: string | Date | null;
  fechaCheckout?: string | Date | null;

  total_estadia?: number | string | null;
  totalEstadia?: number | string | null;
  seña?: number | string | null;
  sena?: number | string | null;

  forma_pago?: string | null;
  formaPago?: string | null;

  mascota?: boolean | null;
  observaciones?: string | null;
};

export type PropsTicketAlojamiento = {
  reserva: ReservaImprimible;
  /** Config del hotel. Si no viene, el componente la pide a /api/auth/sesion. */
  hotel?: DatosHotelTicket | null;
  /** Se llama cuando se cierra el diálogo de impresión o el panel. */
  onClose?: () => void;
  /** Dispara la impresión sola al montar, como el original. Default: true. */
  autoImprimir?: boolean;
};

/** Campos ya resueltos entre las dos convenciones de nombres. */
type DatosReserva = {
  numero: string;
  huesped: string;
  personas: number | null;
  habitacion: number | null;
  checkin: string | Date | null;
  checkout: string | Date | null;
  total: number;
  sena: number;
  formaPago: string | null;
  mascota: boolean;
  observaciones: string | null;
};

function aNumero(valor: number | string | null | undefined): number {
  const n = Number(valor ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function resolver(reserva: ReservaImprimible): DatosReserva {
  return {
    numero: numeroCorto(
      reserva.codigo_confirmacion ?? reserva.codigoConfirmacion ?? reserva.id,
    ),
    huesped:
      reserva.nombre_huesped ??
      reserva.nombreHuesped ??
      reserva.cliente_nombre ??
      "N/A",
    personas: reserva.cantidad_personas ?? reserva.cantidadPersonas ?? null,
    habitacion: reserva.habitacion_numero ?? reserva.habitacionNumero ?? null,
    checkin: reserva.fecha_checkin ?? reserva.fechaCheckin ?? null,
    checkout: reserva.fecha_checkout ?? reserva.fechaCheckout ?? null,
    total: aNumero(reserva.total_estadia ?? reserva.totalEstadia),
    sena: aNumero(reserva.seña ?? reserva.sena),
    formaPago: reserva.forma_pago ?? reserva.formaPago ?? null,
    mascota: Boolean(reserva.mascota),
    observaciones: reserva.observaciones ?? null,
  };
}

function armarComprobante(
  datos: DatosReserva,
  hotel: DatosHotelTicket,
  emitido: Date,
): string {
  const { moneda, zonaHoraria } = hotel;

  const pendiente = datos.total - datos.sena;
  // Mismo criterio que el ticket de pedido: el comprobante entero se imprime
  // con decimales o sin ellos, nunca mezclado, para que seña + pendiente
  // siempre sumen el total impreso.
  const importe = formateadorDeImportes(moneda, [
    datos.total,
    datos.sena,
    pendiente,
  ]);

  const l: string[] = [];

  l.push(SEPARADOR_FUERTE);
  l.push(...centrarVarias(hotel.nombre.toUpperCase()));
  l.push(SEPARADOR_FUERTE);
  l.push("");
  l.push(centrar("COMPROBANTE DE ALOJAMIENTO"));
  l.push("");
  l.push(SEPARADOR);
  l.push(`Reserva #${datos.numero}`);
  l.push(`Fecha: ${fechaHoraCorta(emitido, zonaHoraria)}`);
  l.push(SEPARADOR);
  l.push("");

  l.push("DATOS DEL HUESPED");
  l.push(SEPARADOR);
  l.push(`Nombre: ${datos.huesped}`);
  if (datos.personas) l.push(`Personas: ${datos.personas}`);
  l.push(SEPARADOR);
  l.push("");

  l.push("DATOS DE LA RESERVA");
  l.push(SEPARADOR);
  if (datos.habitacion !== null) l.push(`Habitacion: ${datos.habitacion}`);
  l.push(`Check-in: ${fechaCorta(datos.checkin, zonaHoraria)}`);
  l.push(`Check-out: ${fechaCorta(datos.checkout, zonaHoraria)}`);
  const noches = nochesDeEstadia(datos.checkin, datos.checkout, zonaHoraria);
  if (noches > 0) l.push(`Noches: ${noches}`);
  l.push(SEPARADOR);
  l.push("");

  l.push("INFORMACION DE PAGO");
  l.push(SEPARADOR);
  l.push(fila("TOTAL:", importe(datos.total)));
  if (datos.sena > 0) {
    // "Sena" sin eñe en el papel: el ticket es ASCII a propósito, no todas las
    // térmicas resuelven bien los acentos. El CAMPO sí se llama "seña".
    l.push(fila("Sena:", importe(datos.sena)));
    if (pendiente > 0) l.push(fila("Pendiente:", importe(pendiente)));
  }
  l.push(
    `Forma de Pago: ${
      datos.formaPago ? datos.formaPago.toUpperCase() : "PENDIENTE"
    }`,
  );
  l.push(SEPARADOR);
  l.push("");

  if (datos.mascota) {
    l.push("NOTA: Viaja con mascota");
    l.push("");
  }

  if (datos.observaciones?.trim()) {
    l.push("OBSERVACIONES");
    for (const linea of envolver(datos.observaciones)) l.push(linea);
    l.push("");
  }

  l.push(SEPARADOR);
  l.push("Gracias por elegirnos");
  l.push(hotel.nombre);
  l.push(SEPARADOR);
  l.push(`Emitido: ${fechaHoraCorta(emitido, zonaHoraria)}`);
  l.push(SEPARADOR_FUERTE);

  return l.join("\n");
}

export default function TicketAlojamiento({
  reserva,
  hotel: hotelProp,
  onClose,
  autoImprimir = true,
}: PropsTicketAlojamiento) {
  const { hotel, cargando, error, reintentar } = useHotelDelTicket(hotelProp);

  // Congelado al montar: la hora del comprobante no puede moverse entre
  // re-renders mientras el diálogo de impresión está abierto.
  const [emitido] = useState(() => new Date());

  const datos = resolver(reserva);

  // Un comprobante sin fechas, sin habitación, sin importe y sin huésped no es
  // un comprobante: es una hoja con el membrete. Mejor decirlo que imprimirlo.
  const hayAlgoQueImprimir =
    Boolean(datos.checkin) ||
    Boolean(datos.checkout) ||
    datos.habitacion !== null ||
    datos.total > 0 ||
    datos.huesped !== "N/A";

  const vacio = hayAlgoQueImprimir
    ? null
    : "La reserva no tiene datos cargados: no hay comprobante para imprimir.";

  const texto = hotel && !vacio ? armarComprobante(datos, hotel, emitido) : null;

  return (
    <MarcoTicket
      titulo={`Comprobante · Reserva #${datos.numero}`}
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
