import { describe, expect, it } from "vitest";
import { evaluarAcceso, DIAS_GRACIA } from "@/lib/suscripcion";
import type { Suscripcion } from "@/db/schema";

/*
 * Tests de la máquina de estados de la suscripción.
 *
 * Es la lógica que decide si un hotel puede cargar una reserva. Un error acá
 * tiene dos formas y las dos son caras: dejar trabajar gratis al que no paga, o
 * —mucho peor— bloquear a un hotel que sí pagó, con la recepción llena de gente
 * y sin poder hacer nada.
 *
 * `evaluarAcceso` es una función pura, así que se prueba sin base.
 */

const AHORA = new Date("2026-06-15T12:00:00Z");

function enDias(dias: number): Date {
  return new Date(AHORA.getTime() + dias * 86_400_000);
}

/** Una suscripción con lo mínimo, para pisarle solo lo que importa en cada caso. */
function suscripcion(campos: Partial<Suscripcion>): Suscripcion {
  return {
    id: "00000000-0000-0000-0000-000000000001",
    hotelId: "00000000-0000-0000-0000-000000000002",
    estado: "prueba",
    pruebaHasta: null,
    inicioPeriodo: null,
    finPeriodo: null,
    graciaHasta: null,
    proveedorId: null,
    montoMensual: null,
    moneda: "ARS",
    canceladaEn: null,
    creadoEn: AHORA,
    actualizadoEn: AHORA,
    ...campos,
  } as Suscripcion;
}

describe("evaluarAcceso", () => {
  describe("prueba", () => {
    it("deja escribir mientras no venció", () => {
      const a = evaluarAcceso(
        suscripcion({ estado: "prueba", pruebaHasta: enDias(20) }),
        AHORA,
      );
      expect(a.puedeEscribir).toBe(true);
      expect(a.estado).toBe("prueba");
    });

    it("no molesta con avisos cuando todavía falta mucho", () => {
      const a = evaluarAcceso(
        suscripcion({ estado: "prueba", pruebaHasta: enDias(20) }),
        AHORA,
      );
      // El panel se mira todos los días: un aviso permanente es ruido y deja
      // de leerse justo cuando importa.
      expect(a.aviso).toBeNull();
    });

    it("avisa en la última semana, con los días que quedan", () => {
      const a = evaluarAcceso(
        suscripcion({ estado: "prueba", pruebaHasta: enDias(3) }),
        AHORA,
      );
      expect(a.puedeEscribir).toBe(true);
      expect(a.aviso).toMatch(/3 días/);
    });

    it("dice 'día' en singular cuando queda uno", () => {
      const a = evaluarAcceso(
        suscripcion({ estado: "prueba", pruebaHasta: enDias(1) }),
        AHORA,
      );
      expect(a.aviso).toMatch(/1 día\b/);
    });

    it("corta la escritura apenas vence, sin esperar al cron", () => {
      // El cron corre una vez por día. Sin esta comprobación, alguien cuya
      // prueba venció a la medianoche seguiría escribiendo hasta la mañana.
      const a = evaluarAcceso(
        suscripcion({ estado: "prueba", pruebaHasta: enDias(-1) }),
        AHORA,
      );
      expect(a.puedeEscribir).toBe(false);
      expect(a.estado).toBe("suspendida");
    });

    it("trata el vencimiento exacto como vencido", () => {
      const a = evaluarAcceso(
        suscripcion({ estado: "prueba", pruebaHasta: AHORA }),
        AHORA,
      );
      expect(a.puedeEscribir).toBe(false);
    });
  });

  describe("activa", () => {
    it("deja escribir y no muestra ningún aviso", () => {
      const a = evaluarAcceso(
        suscripcion({ estado: "activa", finPeriodo: enDias(25) }),
        AHORA,
      );
      expect(a.puedeEscribir).toBe(true);
      expect(a.aviso).toBeNull();
    });

    it("sigue dejando escribir aunque el período figure vencido", () => {
      // El estado lo mueven el webhook y el cron. Si el período venció y nadie
      // lo movió todavía, el beneficio de la duda va para el hotel: cobrar de
      // menos un día se arregla, bloquear a un cliente que pagó no.
      const a = evaluarAcceso(
        suscripcion({ estado: "activa", finPeriodo: enDias(-2) }),
        AHORA,
      );
      expect(a.puedeEscribir).toBe(true);
    });
  });

  describe("pago_fallido", () => {
    it("sigue dejando trabajar durante la gracia", () => {
      // Es el punto de la decisión de producto: un cobro que rebota no puede
      // frenar la operación del hotel de un día para el otro.
      const a = evaluarAcceso(
        suscripcion({ estado: "pago_fallido", graciaHasta: enDias(DIAS_GRACIA) }),
        AHORA,
      );
      expect(a.puedeEscribir).toBe(true);
    });

    it("avisa cuántos días quedan antes de pasar a solo lectura", () => {
      const a = evaluarAcceso(
        suscripcion({ estado: "pago_fallido", graciaHasta: enDias(2) }),
        AHORA,
      );
      expect(a.aviso).toMatch(/2 días/);
      expect(a.aviso).toMatch(/solo lectura/);
    });

    it("no dice un número raro si no hay fecha de gracia", () => {
      const a = evaluarAcceso(
        suscripcion({ estado: "pago_fallido", graciaHasta: null }),
        AHORA,
      );
      expect(a.puedeEscribir).toBe(true);
      expect(a.aviso).not.toMatch(/null|NaN|undefined/);
    });
  });

  describe("suspendida y cancelada", () => {
    it("suspendida: no escribe, pero el aviso dice que puede consultar", () => {
      const a = evaluarAcceso(suscripcion({ estado: "suspendida" }), AHORA);
      expect(a.puedeEscribir).toBe(false);
      expect(a.aviso).toMatch(/consultar/);
    });

    it("cancelada sin período pago: no escribe, y aclara que los datos siguen ahí", () => {
      // Alguien que se dio de baja tiene que saber que no perdió nada: es la
      // diferencia entre volver en tres meses y no volver nunca.
      const a = evaluarAcceso(
        suscripcion({ estado: "cancelada", canceladaEn: enDias(-10) }),
        AHORA,
      );
      expect(a.puedeEscribir).toBe(false);
      expect(a.aviso).toMatch(/datos siguen/);
    });

    it("cancelada con el mes ya pagado: sigue escribiendo hasta que termine", () => {
      // Dar de baja el día 3 de un mes pagado y perder el acceso ese mismo día
      // es cobrar un mes por tres días. Se respeta lo que ya pagó.
      const a = evaluarAcceso(
        suscripcion({
          estado: "cancelada",
          canceladaEn: enDias(-1),
          finPeriodo: enDias(18),
        }),
        AHORA,
      );
      expect(a.puedeEscribir).toBe(true);
      expect(a.aviso).toMatch(/03\/07\/2026/);
    });

    it("cancelada con el período ya vencido: deja de escribir", () => {
      const a = evaluarAcceso(
        suscripcion({
          estado: "cancelada",
          canceladaEn: enDias(-40),
          finPeriodo: enDias(-10),
        }),
        AHORA,
      );
      expect(a.puedeEscribir).toBe(false);
    });
  });

  describe("invariantes", () => {
    const todos = [
      suscripcion({ estado: "prueba", pruebaHasta: enDias(5) }),
      suscripcion({ estado: "prueba", pruebaHasta: enDias(-5) }),
      suscripcion({ estado: "activa", finPeriodo: enDias(5) }),
      suscripcion({ estado: "pago_fallido", graciaHasta: enDias(3) }),
      suscripcion({ estado: "suspendida" }),
      suscripcion({ estado: "cancelada" }),
    ];

    it("siempre devuelve un estado y un booleano, nunca undefined", () => {
      for (const s of todos) {
        const a = evaluarAcceso(s, AHORA);
        expect(typeof a.puedeEscribir).toBe("boolean");
        expect(a.estado).toBeTruthy();
      }
    });

    it("ningún aviso filtra 'undefined', 'null' ni 'NaN' al usuario", () => {
      for (const s of todos) {
        const { aviso } = evaluarAcceso(s, AHORA);
        if (aviso) expect(aviso).not.toMatch(/undefined|null|NaN/);
      }
    });

    it("todo estado que no deja escribir explica por qué", () => {
      // Un bloqueo sin explicación es un llamado telefónico asegurado.
      for (const s of todos) {
        const a = evaluarAcceso(s, AHORA);
        if (!a.puedeEscribir) expect(a.aviso).toBeTruthy();
      }
    });
  });
});
