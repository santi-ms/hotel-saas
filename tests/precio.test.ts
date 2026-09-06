import { afterEach, describe, expect, it } from "vitest";
import { MONEDA_DE_LISTA, precioDeLista } from "@/lib/precio";

/*
 * Tests del precio de lista.
 *
 * Existen por un caso concreto: la validación anterior usaba
 * z.coerce.number(), o sea Number(), y Number("25.000") devuelve 25. Escribir
 * el precio tal como la landing lo muestra pasaba la validación y dejaba el
 * cobro en veinticinco pesos en vez de veinticinco mil, sin ningún error en
 * ningún log. Un test que no pruebe ese caso no sirve para nada acá.
 *
 * `precioDeLista` lee process.env, así que cada caso la pisa y la restaura.
 */

const ORIGINAL = process.env.MP_PRECIO_MENSUAL;

afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.MP_PRECIO_MENSUAL;
  else process.env.MP_PRECIO_MENSUAL = ORIGINAL;
});

function con(valor: string | undefined) {
  if (valor === undefined) delete process.env.MP_PRECIO_MENSUAL;
  else process.env.MP_PRECIO_MENSUAL = valor;
  return precioDeLista();
}

describe("precioDeLista", () => {
  it("sin variable devuelve el precio por defecto en la moneda de lista", () => {
    expect(con(undefined)).toEqual({ monto: 25_000, moneda: MONEDA_DE_LISTA });
  });

  it("vacía o solo espacios cae también al valor por defecto", () => {
    expect(con("")).toEqual({ monto: 25_000, moneda: MONEDA_DE_LISTA });
    expect(con("   ")).toEqual({ monto: 25_000, moneda: MONEDA_DE_LISTA });
  });

  it("lee un número pelado", () => {
    expect(con("48000")).toEqual({ monto: 48_000, moneda: MONEDA_DE_LISTA });
    expect(con(" 48000 ")).toEqual({ monto: 48_000, moneda: MONEDA_DE_LISTA });
  });

  /*
   * El caso que motivó todo. Si alguien rompe la validación y la vuelve a
   * dejar en Number(), "25.000" pasa a valer 25 y esto se pone rojo.
   */
  it("rechaza el punto como separador de miles en vez de leerlo como 25", () => {
    expect(con("25.000")).toBeNull();
  });

  it("rechaza todo lo que Number() aceptaría por su cuenta", () => {
    expect(con("2e4")).toBeNull(); // 20000
    expect(con("0x10")).toBeNull(); // 16
    expect(con("25,000")).toBeNull(); // NaN
    expect(con("1_000")).toBeNull();
  });

  it("rechaza lo que no es un importe cobrable", () => {
    expect(con("0")).toBeNull();
    expect(con("-5")).toBeNull();
    expect(con("abc")).toBeNull();
    expect(con("$25000")).toBeNull();
  });

  it("nunca devuelve un monto sin su moneda", () => {
    const precio = con("30000");
    expect(precio).not.toBeNull();
    expect(precio?.moneda).toBe(MONEDA_DE_LISTA);
  });
});
