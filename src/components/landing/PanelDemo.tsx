"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { formatearMoneda } from "@/lib/moneda";

/*
 * El panel del día, funcionando, en la landing.
 *
 * POR QUÉ ESTO Y NO UNA CAPTURA
 *
 * Había una maqueta estática: un dibujo del calendario del día que no hacía
 * nada. Cualquiera dibuja eso, y se nota que es un dibujo. El producto entero
 * está construido, así que lo honesto —y lo que ninguna plantilla puede
 * copiar— es dejar que la persona lo use antes de registrarse.
 *
 * El bucle es el del sistema real: llegás a la mañana, tenés una lista de cosas
 * del día, y las vas resolviendo. Cada una que resolvés mueve los números de
 * arriba, que es exactamente lo que pasa adentro. Cuando no queda ninguna, el
 * panel lo dice y ahí recién aparece la invitación a registrarse: se la ganó
 * mostrando, no pidiendo.
 *
 * LOS DATOS SON INVENTADOS Y ESTÁ ESCRITO EN PANTALLA. No se toca ninguna API
 * ni se guarda nada: es estado de React y se pierde al recargar. Un demo que
 * simula ser real sin decirlo es una mentira chica que después se paga cara.
 */

/*
 * Cuenta desde el valor anterior hasta el nuevo, en vez de saltar.
 *
 * Cobrar una seña y ver el número TREPAR es la diferencia entre "cambió algo"
 * y "entró plata". Es la única animación del panel que no es decorativa: dice
 * lo mismo que dice el sistema cuando cobrás de verdad.
 *
 * Respeta prefers-reduced-motion: quien lo pidió ve el número final directo.
 */
function useConteo(valor: number, ms = 650): number {
  const [mostrado, setMostrado] = useState(valor);
  const anterior = useRef(valor);
  const cuadro = useRef<number | undefined>(undefined);

  useEffect(() => {
    const desde = anterior.current;
    anterior.current = valor;
    if (desde === valor) return;

    const quieto =
      typeof matchMedia === "function" &&
      matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (quieto) {
      setMostrado(valor);
      return;
    }

    const arranque = performance.now();
    const paso = (ahora: number) => {
      const t = Math.min(1, (ahora - arranque) / ms);
      // Salida exponencial: arranca rápido y frena, como un contador real.
      const suave = 1 - Math.pow(1 - t, 3);
      setMostrado(Math.round(desde + (valor - desde) * suave));
      if (t < 1) cuadro.current = requestAnimationFrame(paso);
    };

    cuadro.current = requestAnimationFrame(paso);
    return () => {
      if (cuadro.current !== undefined) cancelAnimationFrame(cuadro.current);
    };
  }, [valor, ms]);

  return mostrado;
}

type Tipo = "llega" | "sale" | "sena" | "consumo";

type Pendiente = {
  id: string;
  tipo: Tipo;
  habitacion: number;
  huesped: string;
  detalle: string;
  /** Lo que entra a la caja al resolverlo. 0 si no mueve plata. */
  importe: number;
  /** Texto del botón. Verbo + objeto, como en el sistema. */
  accion: string;
  /** Qué queda dicho una vez resuelto. */
  resuelto: string;
  /** Sumar o restar a las habitaciones ocupadas. */
  ocupacion: number;
};

const DIA: Pendiente[] = [
  {
    id: "sale-9",
    tipo: "sale",
    habitacion: 9,
    huesped: "Carlos Rivas",
    detalle: "Se va hoy · salida 10:00",
    importe: 0,
    accion: "Hacer el check-out",
    resuelto: "Se fue. La 9 queda libre.",
    ocupacion: -1,
  },
  {
    id: "sena-12",
    tipo: "sena",
    habitacion: 12,
    huesped: "Familia Duarte",
    detalle: "Reservó para el finde y debe la seña",
    importe: 15000,
    accion: "Cobrar la seña",
    resuelto: "Seña cobrada. La reserva queda confirmada.",
    ocupacion: 0,
  },
  {
    id: "llega-4",
    tipo: "llega",
    habitacion: 4,
    huesped: "María Gauna",
    detalle: "Llega hoy · entrada 15:00 · 3 noches",
    importe: 0,
    accion: "Hacer el check-in",
    resuelto: "Entró. La 4 está ocupada.",
    ocupacion: 1,
  },
  {
    id: "consumo-4",
    tipo: "consumo",
    habitacion: 4,
    huesped: "María Gauna",
    detalle: "Pidió dos cafés y una tostada al restobar",
    importe: 8400,
    accion: "Cargar a la habitación",
    resuelto: "Cargado a la cuenta de la 4.",
    ocupacion: 0,
  },
];

const HABITACIONES = 12;
const OCUPADAS_INICIAL = 8;
const CAJA_INICIAL = 47_600;

/*
 * Etiqueta y color por tipo. El color informa: verde lo que ya está resuelto,
 * ámbar lo que espera plata, coral lo que se va. No es para alegrar la caja.
 */
const ETIQUETA: Record<Tipo, { texto: string; fondo: string; tinta: string }> = {
  llega: {
    texto: "Llega",
    fondo: "var(--ok-fondo)",
    tinta: "var(--ok-tinta)",
  },
  sale: {
    texto: "Se va",
    fondo: "var(--falta-fondo)",
    tinta: "var(--falta-tinta)",
  },
  sena: {
    texto: "Seña",
    fondo: "var(--pendiente-fondo)",
    tinta: "var(--pendiente-tinta)",
  },
  consumo: {
    texto: "Restobar",
    fondo: "var(--pendiente-fondo)",
    tinta: "var(--pendiente-tinta)",
  },
};

export function PanelDemo() {
  const [hechos, setHechos] = useState<string[]>([]);

  const resolver = (id: string) =>
    setHechos((previos) =>
      previos.includes(id) ? previos : [...previos, id],
    );

  const { ocupadas, caja } = useMemo(() => {
    const resueltos = DIA.filter((p) => hechos.includes(p.id));
    return {
      ocupadas:
        OCUPADAS_INICIAL +
        resueltos.reduce((total, p) => total + p.ocupacion, 0),
      caja: CAJA_INICIAL + resueltos.reduce((total, p) => total + p.importe, 0),
    };
  }, [hechos]);

  const cajaMostrada = useConteo(caja);
  const quedan = DIA.length - hechos.length;
  const terminado = quedan === 0;

  return (
    <div
      className="rounded-xl overflow-hidden"
      style={{
        background: "var(--sistema)",
        border: "1px solid var(--linea)",
        // Apoyado sobre la hoja: la sombra es lo que dice que está encima.
        boxShadow: "0 18px 40px -18px rgb(20 25 40 / 0.28)",
      }}
    >
      {/* ── Encabezado: los números que se mueven ── */}
      <div
        className="px-6 py-5"
        style={{ borderBottom: "1px solid var(--linea)" }}
      >
        <div className="flex items-baseline justify-between gap-4 mb-3">
          <span
            className="text-base font-semibold"
            style={{ color: "var(--tinta)" }}
          >
            Hoy en Hostería Los Álamos
          </span>
          <span className="text-sm tabular-nums" style={{ color: "var(--tinta-media)" }}>
            {ocupadas} de {HABITACIONES} ocupadas
          </span>
        </div>

        <div
          className="h-2 w-full rounded-full overflow-hidden"
          style={{ background: "var(--linea)" }}
        >
          <div
            className="h-full rounded-full motion-safe:transition-[width] motion-safe:duration-500 motion-safe:ease-out"
            style={{
              width: `${(ocupadas / HABITACIONES) * 100}%`,
              background: "var(--tinta-ambar)",
            }}
          />
        </div>

        <div className="mt-3 flex items-baseline gap-2">
          <span className="text-sm" style={{ color: "var(--tinta-media)" }}>
            Caja del día
          </span>
          <span
            className="text-2xl font-bold tabular-nums"
            style={{ color: "var(--tinta)" }}
          >
            {formatearMoneda(cajaMostrada)}
          </span>
        </div>
      </div>

      {/* ── La lista del día ── */}
      <ul>
        {DIA.map((p) => {
          const listo = hechos.includes(p.id);
          return (
            <li
              key={p.id}
              className="px-6 py-4 flex items-center gap-4"
              style={{ borderBottom: "1px solid var(--linea)" }}
            >
              <span
                className="text-xs font-semibold px-2.5 py-1 rounded-md shrink-0 w-[76px] text-center"
                style={{
                  background: ETIQUETA[p.tipo].fondo,
                  color: ETIQUETA[p.tipo].tinta,
                }}
              >
                {ETIQUETA[p.tipo].texto}
              </span>

              <div className="min-w-0 flex-1">
                <div
                  className="text-[15px] font-semibold truncate"
                  style={{ color: "var(--tinta)" }}
                >
                  Hab. {p.habitacion} · {p.huesped}
                </div>
                <div
                  className="text-[13px] truncate"
                  style={{ color: "var(--tinta-media)" }}
                >
                  {listo ? p.resuelto : p.detalle}
                </div>
              </div>

              {listo ? (
                <span
                  className="text-sm font-semibold shrink-0"
                  style={{ color: "var(--ok-tinta)" }}
                >
                  Listo
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => resolver(p.id)}
                  className="shrink-0 text-[13px] font-semibold rounded-lg px-3.5 py-2 motion-safe:transition-all hover:brightness-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
                  style={{
                    background: "var(--noche)",
                    color: "var(--sobre-noche)",
                  }}
                >
                  {p.accion}
                  {p.importe > 0 ? ` ${formatearMoneda(p.importe)}` : ""}
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {/* ── Cierre ── */}
      <div className="px-6 py-5">
        {terminado ? (
          <p className="text-sm" style={{ color: "var(--tinta)" }}>
            <strong>Listo, el día está cerrado.</strong>{" "}
            <span style={{ color: "var(--tinta-media)" }}>
              Eso es todo lo que hay que hacer a la mañana. Con tu hotel adentro
              se ve igual, con tus habitaciones y tus huéspedes.
            </span>
          </p>
        ) : (
          <p className="text-[13px]" style={{ color: "var(--tinta-media)" }}>
            Tocá los botones: es el sistema de verdad.{" "}
            {quedan === 1 ? "Queda una cosa" : `Quedan ${quedan} cosas`} del día.
            Los datos son inventados y no se guarda nada.
          </p>
        )}
      </div>
    </div>
  );
}

export default PanelDemo;
