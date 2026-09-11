import { describe, expect, it } from "vitest";
import { escalasDePila, recorridoEnViewport } from "@/lib/landing-scroll";

/*
 * Tests de la aritmética de scroll de la landing.
 *
 * Los componentes que la usan no se pueden probar en el panel de vista previa
 * de la sesión (un documento oculto no dispara requestAnimationFrame), así que
 * lo que se prueba acá es lo que decide el movimiento: cuándo es cero, hasta
 * dónde llega, y cuánto se encoge cada tarjeta. Si estos números están bien,
 * lo único que puede fallar en el navegador es el cableado, que es trivial.
 */

describe("recorridoEnViewport", () => {
  const VH = 900;
  const ALTO = 360;

  it("es cero mientras la sección está entera por debajo del viewport", () => {
    expect(recorridoEnViewport(VH, ALTO, VH)).toBe(0);
    expect(recorridoEnViewport(VH + 500, ALTO, VH)).toBe(0);
  });

  it("crece píxel a píxel a medida que la sección sube", () => {
    expect(recorridoEnViewport(VH - 1, ALTO, VH)).toBe(1);
    expect(recorridoEnViewport(600, ALTO, VH)).toBe(300);
    expect(recorridoEnViewport(0, ALTO, VH)).toBe(VH);
  });

  it("se clava cuando la sección ya salió por arriba", () => {
    const maximo = VH + ALTO;
    expect(recorridoEnViewport(-ALTO, ALTO, VH)).toBe(maximo);
    expect(recorridoEnViewport(-5000, ALTO, VH)).toBe(maximo);
  });
});

describe("escalasDePila", () => {
  const TOPES = [24, 38, 52];
  const TRAMO = 540;
  const ENCOGE = 0.04;

  it("con todas las tarjetas lejos por abajo, ninguna se encoge", () => {
    const lejos = TOPES.map((t) => t + TRAMO + 1000);
    expect(escalasDePila(lejos, TOPES, TRAMO, ENCOGE)).toEqual([1, 1, 1]);
  });

  it("la segunda a mitad de camino encoge a la primera la mitad de un paso", () => {
    const tops = [24, 38 + TRAMO / 2, 52 + TRAMO + 1000];
    const [primera, segunda, tercera] = escalasDePila(tops, TOPES, TRAMO, ENCOGE);
    expect(primera).toBeCloseTo(1 - ENCOGE / 2, 6);
    expect(segunda).toBe(1);
    expect(tercera).toBe(1);
  });

  it("con las tres pegadas, cada una se encoge por las que tiene encima", () => {
    expect(escalasDePila(TOPES, TOPES, TRAMO, ENCOGE)).toEqual([
      1 - 2 * ENCOGE,
      1 - ENCOGE,
      1,
    ]);
  });

  it("la última tarjeta nunca se encoge, esté donde esté", () => {
    for (const tops of [TOPES, [24, 38, 52 + 200], [24, 38, 52 - 200]]) {
      expect(escalasDePila(tops, TOPES, TRAMO, ENCOGE)[2]).toBe(1);
    }
  });

  it("una tarjeta que pasó su tope no encoge de más a las de atrás", () => {
    // El pasado de rosca (top por encima del tope) cuenta como llegada = 1, no
    // como más de 1: si contara de más, la primera terminaría más chica que
    // 1 − 2·encoge y el borde que asoma dejaría de coincidir con la que sigue.
    const tops = [24, 38 - 300, 52 - 300];
    expect(escalasDePila(tops, TOPES, TRAMO, ENCOGE)[0]).toBeCloseTo(1 - 2 * ENCOGE, 6);
  });
});
