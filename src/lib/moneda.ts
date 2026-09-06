/*
 * Formateo de moneda.
 *
 * Portado de utils/moneda.js del original, con una diferencia: la moneda ya no
 * es siempre ARS. Sale de `hoteles.moneda`, así que cada función la recibe (con
 * ARS como default para que el port de las pantallas sea mecánico).
 *
 * Los formateadores de Intl son caros de construir, por eso se cachean.
 */

const cache = new Map<string, Intl.NumberFormat>();

function formateador(moneda: string, decimales: number): Intl.NumberFormat {
  const clave = `${moneda}:${decimales}`;
  let f = cache.get(clave);
  if (!f) {
    f = new Intl.NumberFormat(localePara(moneda), {
      style: "currency",
      currency: moneda,
      minimumFractionDigits: decimales,
      maximumFractionDigits: decimales,
    });
    cache.set(clave, f);
  }
  return f;
}

function localePara(moneda: string): string {
  switch (moneda) {
    case "ARS":
      return "es-AR";
    case "BRL":
      return "pt-BR";
    case "UYU":
      return "es-UY";
    case "CLP":
      return "es-CL";
    case "USD":
      return "en-US";
    default:
      return "es-AR";
  }
}

/** 1500 → "$ 1.500" (sin decimales, para montos de hotel). */
export function formatearMoneda(valor: number | string | null | undefined, moneda = "ARS"): string {
  const n = Number(valor ?? 0);
  if (Number.isNaN(n)) return formateador(moneda, 0).format(0);
  return formateador(moneda, 0).format(n);
}

/**
 * 1500 → "1.500". El número con separadores y SIN símbolo.
 *
 * Para cuando no se sabe en qué moneda está el importe. Suena a detalle y no lo
 * es: la página pública de reservas sigue funcionando si el endpoint que trae la
 * configuración del hotel falla, y ahí caer en el símbolo de peso por defecto
 * haría que un hotel brasileño muestre sus reales como "$ 1.500" — justo en el
 * número contra el cual el huésped está por transferir. Sin símbolo el monto es
 * ambiguo; con el símbolo equivocado es incorrecto, que es peor.
 */
export function formatearMontoNeutro(
  valor: number | string | null | undefined,
): string {
  const n = Number(valor ?? 0);
  return new Intl.NumberFormat("es-AR", {
    maximumFractionDigits: 0,
  }).format(Number.isNaN(n) ? 0 : n);
}

/** 1500.5 → "$ 1.500,50" (con decimales, para cálculos de vuelto). */
export function formatearMonedaDecimal(valor: number | string | null | undefined, moneda = "ARS"): string {
  const n = Number(valor ?? 0);
  if (Number.isNaN(n)) return formateador(moneda, 2).format(0);
  return formateador(moneda, 2).format(n);
}

/**
 * Alias con el nombre que usaban las pantallas originales, para que el port no
 * tenga que renombrar cada llamada. Nuevo código: usar formatearMoneda.
 */
export const formatARS = (valor: number | string | null | undefined) => formatearMoneda(valor, "ARS");
export const formatUSD = (valor: number | string | null | undefined) => formatearMonedaDecimal(valor, "USD");
export const formatBRL = (valor: number | string | null | undefined) => formatearMonedaDecimal(valor, "BRL");

/** "1.500,50" o "1500.50" → 1500.5. Para inputs de texto con separadores locales. */
export function parsearMonto(texto: string): number {
  const limpio = texto
    .replace(/[^\d,.-]/g, "")
    .replace(/\.(?=\d{3}(?:\D|$))/g, "") // saca puntos de miles
    .replace(",", ".");
  const n = Number(limpio);
  return Number.isNaN(n) ? 0 : n;
}
