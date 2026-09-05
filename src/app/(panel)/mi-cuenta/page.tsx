"use client";

import { useState } from "react";
import { KeyRound, Lock, LoaderCircle } from "lucide-react";
import { useTituloPanel } from "@/components/CabeceraPanel";
import { useToast } from "@/components/Toast";
import { api, mensajeDeError } from "@/lib/cliente-api";

/*
 * Cambio de la propia contraseña. No existía en el original: nadie podía
 * cambiar la suya, y si el dueño se la olvidaba quedaba afuera de su propio
 * hotel para siempre (ver POST /api/auth/password).
 *
 * OJO: esta ruta no está en el menú lateral (src/components/Sidebar.tsx) ni
 * en el mapa de títulos del layout (src/app/(panel)/layout.tsx) — ninguno de
 * los dos se puede tocar desde este frente. El título igual sale bien gracias
 * a useTituloPanel(); falta agregar un link visible en el menú, que va como
 * pendiente para quien integre este frente.
 */

const CLASE_CAMPO =
  "w-full bg-slate-50 border border-slate-300 rounded-xl pl-12 pr-4 py-3 text-slate-700 " +
  "focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent placeholder-slate-400";

export default function PaginaMiCuenta() {
  useTituloPanel("Mi Cuenta");
  const toast = useToast();

  const [actual, setActual] = useState("");
  const [nueva, setNueva] = useState("");
  const [confirmar, setConfirmar] = useState("");
  const [guardando, setGuardando] = useState(false);

  const puedeGuardar =
    !guardando && actual !== "" && nueva.length >= 10 && nueva === confirmar;

  const guardar = async (evento: React.FormEvent<HTMLFormElement>) => {
    evento.preventDefault();

    if (nueva.length < 10) {
      toast.error("La contraseña nueva necesita al menos 10 caracteres");
      return;
    }
    if (nueva !== confirmar) {
      toast.error("Las contraseñas nuevas no coinciden");
      return;
    }

    setGuardando(true);
    try {
      await api.post("/api/auth/password", { actual, nueva });
      toast.success("Contraseña actualizada correctamente");
      setActual("");
      setNueva("");
      setConfirmar("");
    } catch (e) {
      toast.error(mensajeDeError(e, "No se pudo cambiar la contraseña"));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto space-y-6">
      <section className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
        <div className="flex items-center gap-3 mb-6">
          <div className="bg-green-100 p-2.5 rounded-xl">
            <KeyRound className="w-5 h-5 text-green-600" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-lg font-semibold text-slate-800">Cambiar contraseña</h3>
            <p className="text-sm text-slate-500">
              Necesitás tu contraseña actual para confirmar el cambio.
            </p>
          </div>
        </div>

        <form onSubmit={guardar} noValidate className="space-y-5">
          <div>
            <label
              htmlFor="password-actual"
              className="block text-sm font-medium text-slate-700 mb-2"
            >
              Contraseña actual
            </label>
            <div className="relative">
              <Lock
                className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="password-actual"
                type="password"
                autoComplete="current-password"
                value={actual}
                onChange={(e) => setActual(e.target.value)}
                className={CLASE_CAMPO}
              />
            </div>
          </div>

          <div className="pt-1 border-t border-slate-100" />

          <div>
            <label
              htmlFor="password-nueva"
              className="block text-sm font-medium text-slate-700 mb-2"
            >
              Contraseña nueva
            </label>
            <div className="relative">
              <Lock
                className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="password-nueva"
                type="password"
                autoComplete="new-password"
                minLength={10}
                placeholder="Mínimo 10 caracteres"
                value={nueva}
                onChange={(e) => setNueva(e.target.value)}
                className={CLASE_CAMPO}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="password-confirmar"
              className="block text-sm font-medium text-slate-700 mb-2"
            >
              Confirmar contraseña nueva
            </label>
            <div className="relative">
              <Lock
                className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="password-confirmar"
                type="password"
                autoComplete="new-password"
                minLength={10}
                value={confirmar}
                onChange={(e) => setConfirmar(e.target.value)}
                className={CLASE_CAMPO}
              />
            </div>
            {confirmar !== "" && nueva !== confirmar && (
              <p className="text-xs text-red-600 mt-1.5">Las contraseñas no coinciden</p>
            )}
          </div>

          <button
            type="submit"
            disabled={!puedeGuardar}
            className="w-full flex items-center justify-center gap-2 bg-green-600 hover:bg-green-700 text-white px-6 py-3 rounded-xl font-medium transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl"
          >
            {guardando && (
              <LoaderCircle className="w-4 h-4 animate-spin" aria-hidden="true" />
            )}
            Guardar contraseña
          </button>
        </form>
      </section>
    </div>
  );
}
