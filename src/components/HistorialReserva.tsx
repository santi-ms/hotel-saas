"use client";

import { useEffect, useState } from "react";
import {
  Bot,
  Ban,
  CircleAlert,
  Globe,
  LoaderCircle,
  LogOut,
  Monitor,
  Pencil,
  Plus,
  Timer,
  Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Modal } from "@/components/Modal";
import { api, mensajeDeError } from "@/lib/cliente-api";
import { formatearMoneda } from "@/lib/moneda";

/*
 * Línea de tiempo de una reserva: quién la tocó, cuándo, desde dónde y qué
 * valor tenía cada campo ANTES del cambio.
 *
 * Es la pantalla que contesta "perdí una reserva" sin que nadie tenga que abrir
 * la base. Consume GET /api/reservas/{id}/historial, que ya devuelve el nombre
 * del usuario resuelto y las fechas en la zona del hotel: acá no se convierte
 * ninguna fecha ni se arma ningún join, solo se pinta.
 *
 * Se carga al abrir y no antes: el historial no le interesa a nadie hasta que
 * hay un problema, y la grilla lista 20 reservas por página.
 */

export type EntradaHistorial = {
  id: string;
  accion: "creada" | "editada" | "cancelada" | "checkout" | "pago";
  origen: string;
  /** "YYYY-MM-DDTHH:mm:ss" en la zona del hotel. */
  fecha: string;
  usuario_id: string | null;
  usuario_nombre: string | null;
  cambios: {
    campo: string;
    etiqueta: string;
    anterior: string | number | boolean | null;
  }[];
};

type Respuesta = {
  reserva_id: string;
  total: number;
  historial: EntradaHistorial[];
};

export type PropsHistorialReserva = {
  /** null ⇒ cerrado. El id de la reserva cuyo historial se muestra. */
  reservaId: string | null;
  alCerrar: () => void;
  /** El código de confirmación o el #abcd1234, para el título. */
  etiqueta?: string;
  /** Moneda del hotel, para los montos anteriores. */
  moneda?: string;
};

/* ─────────── PRESENTACIÓN POR ACCIÓN ─────────── */

const ACCIONES: Record<
  EntradaHistorial["accion"],
  { titulo: string; icono: LucideIcon; clases: string }
> = {
  creada: {
    titulo: "Reserva creada",
    icono: Plus,
    clases: "bg-blue-100 text-blue-700",
  },
  editada: {
    titulo: "Reserva editada",
    icono: Pencil,
    clases: "bg-amber-100 text-amber-700",
  },
  cancelada: {
    titulo: "Reserva cancelada",
    icono: Ban,
    clases: "bg-red-100 text-red-700",
  },
  checkout: {
    titulo: "Check-out",
    icono: LogOut,
    clases: "bg-slate-200 text-slate-700",
  },
  pago: {
    titulo: "Pago / seña",
    icono: Wallet,
    clases: "bg-green-100 text-green-700",
  },
};

const ORIGENES: Record<string, { texto: string; icono: LucideIcon }> = {
  panel: { texto: "desde el panel", icono: Monitor },
  web: { texto: "desde la web", icono: Globe },
  whatsapp: { texto: "desde WhatsApp", icono: Bot },
  cron: { texto: "checkout automático", icono: Timer },
};

/** Los campos cuyo valor anterior es plata y se muestra formateado. */
const CAMPOS_MONTO = new Set(["totalEstadia", "sena"]);

/*
 * Los campos cuyo valor anterior es un instante. Se decide POR CAMPO y no
 * mirando si el texto parece una fecha: `observaciones` es texto libre y una
 * nota que arranca con "2025-12-24 llega tarde" se mostraría como "24/12/2025",
 * o sea que el historial mentiría sobre el valor que había. En una auditoría un
 * valor mal mostrado es peor que uno feo. Es la misma lista que CAMPOS_FECHA de
 * src/lib/auditoria.ts, que es la que decide qué se guarda en ISO.
 */
const CAMPOS_FECHA = new Set(["fechaCheckin", "fechaCheckout"]);

const PARTES_FECHA = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/;

/** "2025-01-15T14:00:00" → "15/01/2025 14:00". Ya viene local, no pasa por Date. */
function cuando(iso: string): string {
  const m = PARTES_FECHA.exec(iso);
  if (!m) return iso;
  const dia = `${m[3]}/${m[2]}/${m[1]}`;
  return m[4] ? `${dia} ${m[4]}:${m[5]}` : dia;
}

function valorAnterior(
  campo: string,
  valor: string | number | boolean | null,
  moneda: string,
): string {
  // Distinto de "0" o de "": el campo estaba vacío, y decirlo importa.
  if (valor === null || valor === "") return "(vacío)";
  if (typeof valor === "boolean") return valor ? "sí" : "no";

  if (CAMPOS_MONTO.has(campo) && typeof valor === "number") {
    return formatearMoneda(valor, moneda);
  }

  if (CAMPOS_FECHA.has(campo) && typeof valor === "string") {
    return cuando(valor);
  }

  return String(valor);
}

/* ─────────── COMPONENTE ─────────── */

export function HistorialReserva({
  reservaId,
  alCerrar,
  etiqueta,
  moneda = "ARS",
}: PropsHistorialReserva) {
  const [entradas, setEntradas] = useState<EntradaHistorial[]>([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!reservaId) return;

    // Si el usuario cierra y abre otra reserva antes de que vuelva la primera
    // respuesta, la vieja no puede pintar sobre la nueva.
    let vigente = true;

    setCargando(true);
    setError(null);
    setEntradas([]);

    api
      .get<Respuesta>(`/api/reservas/${reservaId}/historial`)
      .then((datos) => {
        if (vigente) setEntradas(datos.historial);
      })
      .catch((e) => {
        if (vigente) setError(mensajeDeError(e, "No se pudo cargar el historial"));
      })
      .finally(() => {
        if (vigente) setCargando(false);
      });

    return () => {
      vigente = false;
    };
  }, [reservaId]);

  return (
    <Modal
      abierto={reservaId !== null}
      alCerrar={alCerrar}
      titulo={etiqueta ? `Historial de ${etiqueta}` : "Historial de la reserva"}
      tamaño="lg"
    >
      {cargando && (
        <div className="flex items-center justify-center gap-2 py-10 text-slate-500">
          {/* Con "reducir movimiento" activado el ícono se queda quieto: el
              texto de al lado ya dice que está cargando, así que no se pierde
              información y no se le pone a girar algo a quien pidió que no. */}
          <LoaderCircle
            className="w-5 h-5 animate-spin motion-reduce:animate-none"
            aria-hidden="true"
          />
          <span className="text-sm">Cargando historial…</span>
        </div>
      )}

      {!cargando && error && (
        <div
          role="alert"
          className="flex items-start gap-3 p-4 rounded-xl bg-red-50 border border-red-200"
        >
          <CircleAlert className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <p className="text-sm text-red-700">{error}</p>
        </div>
      )}

      {!cargando && !error && entradas.length === 0 && (
        <EstadoVacio
          titulo="Sin movimientos registrados"
          descripcion={
            "Esta reserva no cambió desde que se empezó a auditar. Los cambios " +
            "anteriores a esa fecha no quedaron registrados."
          }
          tamaño="sm"
        />
      )}

      {!cargando && !error && entradas.length > 0 && (
        <ol className="space-y-4">
          {entradas.map((entrada) => {
            const accion = ACCIONES[entrada.accion] ?? {
              titulo: entrada.accion,
              icono: Pencil,
              clases: "bg-slate-100 text-slate-700",
            };
            const Icono = accion.icono;
            const origen = ORIGENES[entrada.origen];
            const IconoOrigen = origen?.icono;

            return (
              <li key={entrada.id} className="flex gap-3">
                <div
                  className={`shrink-0 w-9 h-9 rounded-full flex items-center justify-center ${accion.clases}`}
                  aria-hidden="true"
                >
                  <Icono className="w-4 h-4" />
                </div>

                <div className="flex-1 min-w-0 pb-4 border-b border-slate-100 last:border-0">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span className="text-sm font-semibold text-slate-800">
                      {accion.titulo}
                    </span>
                    <span className="text-xs text-slate-500">
                      {cuando(entrada.fecha)}
                    </span>
                  </div>

                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-600">
                    {IconoOrigen && (
                      <IconoOrigen
                        className="w-3.5 h-3.5 text-slate-400"
                        aria-hidden="true"
                      />
                    )}
                    {/* Sin usuario el origen ES la respuesta: lo hizo la web,
                        el bot o el cron, no alguien del hotel. */}
                    {entrada.usuario_nombre ?? "Sin usuario"}
                    {origen ? ` · ${origen.texto}` : ` · ${entrada.origen}`}
                  </p>

                  {entrada.cambios.length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {entrada.cambios.map((cambio) => (
                        <li
                          key={cambio.campo}
                          className="text-xs text-slate-700 bg-slate-50 rounded-lg px-3 py-1.5"
                        >
                          <span className="font-medium">{cambio.etiqueta}</span>
                          <span className="text-slate-500"> — antes: </span>
                          <span className="font-mono">
                            {valorAnterior(cambio.campo, cambio.anterior, moneda)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Modal>
  );
}

export default HistorialReserva;
