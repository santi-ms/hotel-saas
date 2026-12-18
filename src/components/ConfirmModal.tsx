"use client";

import { useState, type ReactNode } from "react";
import { LoaderCircle, TriangleAlert } from "lucide-react";
import { mensajeDeError } from "@/lib/cliente-api";
import Modal from "./Modal";

/*
 * Port de components/ConfirmModal.jsx.
 *
 * Se aparta del original en un punto: el confirmar del original ejecutaba
 * onConfirm() y cerraba el diálogo en la línea siguiente, sin esperar nada. Con
 * una acción asíncrona eso significaba que un borrado que fallaba en el
 * servidor cerraba el modal igual, como si hubiera salido bien. Acá se espera
 * el resultado; si revienta, el diálogo queda abierto con el mensaje que
 * devolvió la API. Para un alConfirmar sincrónico el comportamiento es idéntico
 * al de siempre.
 */

export type TipoConfirmacion = "peligro" | "advertencia" | "info";

export type PropsConfirmModal = {
  abierto: boolean;
  /** Cancelar, X, Escape y click en el fondo. Se ignora mientras confirma. */
  alCerrar: () => void;
  /** Si devuelve una promesa, el diálogo espera: cierra al resolver, muestra el error al rechazar. */
  alConfirmar: () => void | Promise<void>;
  titulo?: string;
  mensaje: ReactNode;
  textoConfirmar?: string;
  textoCancelar?: string;
  /** Sólo cambia el color del botón de confirmar. */
  tipo?: TipoConfirmacion;
};

const estiloBotonPorTipo: Record<TipoConfirmacion, string> = {
  peligro: "bg-red-600 hover:bg-red-700 text-white",
  advertencia: "bg-yellow-600 hover:bg-yellow-700 text-white",
  info: "bg-blue-600 hover:bg-blue-700 text-white",
};

export function ConfirmModal({
  abierto,
  alCerrar,
  alConfirmar,
  titulo = "Confirmar acción",
  mensaje,
  textoConfirmar = "Confirmar",
  textoCancelar = "Cancelar",
  tipo = "advertencia",
}: PropsConfirmModal) {
  const [procesando, setProcesando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Al reabrir arranca limpio: el error del intento anterior no tiene por qué
  // seguir ahí cuando la persona vuelve a intentar. Se ajusta durante el render
  // al pasar de cerrado a abierto, en vez de en un efecto.
  const [abiertoPrevio, setAbiertoPrevio] = useState(abierto);
  if (abierto !== abiertoPrevio) {
    setAbiertoPrevio(abierto);
    if (abierto) {
      setProcesando(false);
      setError(null);
    }
  }

  const cerrarSiSePuede = () => {
    if (!procesando) alCerrar();
  };

  const confirmar = async () => {
    setError(null);
    setProcesando(true);
    try {
      await alConfirmar();
      alCerrar();
    } catch (excepcion) {
      setError(mensajeDeError(excepcion, "No se pudo completar la acción"));
    } finally {
      setProcesando(false);
    }
  };

  return (
    <Modal
      abierto={abierto}
      alCerrar={cerrarSiSePuede}
      titulo={titulo}
      tamaño="sm"
    >
      <div className="space-y-4">
        <div className="flex items-start gap-4">
          <div className="shrink-0">
            {/*
             * El triángulo es amarillo siempre, también con tipo="peligro".
             * Es como estaba en el original y se deja así a propósito: el color
             * del diálogo lo lleva el botón de confirmar.
             */}
            <TriangleAlert className="w-6 h-6 text-yellow-600" />
          </div>
          <p className="text-slate-700">{mensaje}</p>
        </div>

        {error && (
          <p
            role="alert"
            className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2"
          >
            {error}
          </p>
        )}

        <div className="flex gap-3 justify-end pt-4 border-t border-slate-200">
          <button
            type="button"
            onClick={cerrarSiSePuede}
            disabled={procesando}
            className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {textoCancelar}
          </button>
          <button
            type="button"
            onClick={confirmar}
            disabled={procesando}
            className={`px-4 py-2 rounded-lg font-medium transition-colors inline-flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed ${estiloBotonPorTipo[tipo]}`}
          >
            {procesando && (
              <LoaderCircle className="w-4 h-4 animate-spin" aria-hidden="true" />
            )}
            {textoConfirmar}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export default ConfirmModal;
