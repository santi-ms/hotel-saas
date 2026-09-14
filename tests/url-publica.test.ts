import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { origenPublico, urlReservasDe } from "@/lib/url-publica";

/*
 * Tests de la dirección pública de reservas.
 *
 * Es lo que el dueño copia y comparte con sus huéspedes: si sale mal, sale
 * mal en el WhatsApp de cada uno de ellos. Lo que se prueba es la decisión de
 * fuente (APP_URL contra el host del request) y que el slug viaje escapado.
 */

const ORIGINAL = process.env.APP_URL;

afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.APP_URL;
  else process.env.APP_URL = ORIGINAL;
  vi.restoreAllMocks();
});

const pedido = (url = "https://hotel-saas-nine.vercel.app/api/auth/sesion") =>
  new NextRequest(url);

describe("origenPublico", () => {
  it("usa APP_URL cuando está, aunque el request venga por otro host", () => {
    process.env.APP_URL = "https://noctel.com.ar";
    expect(origenPublico(pedido())).toBe("https://noctel.com.ar");
  });

  it("se queda con el origen de APP_URL aunque traiga camino o barra final", () => {
    process.env.APP_URL = "https://noctel.com.ar/algo/";
    expect(origenPublico(pedido())).toBe("https://noctel.com.ar");
  });

  it("sin APP_URL cae al host del request", () => {
    delete process.env.APP_URL;
    expect(origenPublico(pedido())).toBe("https://hotel-saas-nine.vercel.app");
  });

  it("con APP_URL inválida avisa por consola y cae al host del request", () => {
    process.env.APP_URL = "noctel.com.ar";
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(origenPublico(pedido())).toBe("https://hotel-saas-nine.vercel.app");
    expect(error).toHaveBeenCalledOnce();
  });
});

describe("urlReservasDe", () => {
  it("arma la página pública del hotel", () => {
    process.env.APP_URL = "https://noctel.com.ar";
    expect(urlReservasDe(pedido(), "hotel-los-alamos")).toBe(
      "https://noctel.com.ar/h/hotel-los-alamos/reservar",
    );
  });

  it("escapa el slug por si alguna vez trae algo que no sea slug", () => {
    process.env.APP_URL = "https://noctel.com.ar";
    expect(urlReservasDe(pedido(), "a b")).toBe("https://noctel.com.ar/h/a%20b/reservar");
  });
});
