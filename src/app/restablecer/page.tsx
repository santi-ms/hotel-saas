"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, mensajeDeError } from "@/lib/cliente-api";
import { MARCA } from "@/lib/marca";
/*
 * Pantalla del enlace que llega por mail. No existía en el original: ahí no
 * había recuperación de contraseña.
 *
 * El token se lee de la URL con window.location.search en un useEffect, igual
 * que /login hace con `volver`, y no con useSearchParams(): así no hace falta
 * envolver la página en un <Suspense> sólo para leer un query param una vez al
 * montar.
 */

const CLASES_INPUT =
  "w-full pl-10 py-3 bg-surface-container-low border border-outline-variant rounded-xl text-on-surface text-sm " +
  "focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all placeholder:text-outline";

export default function PaginaRestablecer() {
  const router = useRouter();

  const [token, setToken] = useState<string | null>(null);
  const [listo, setListo] = useState(false);

  const [password, setPassword] = useState("");
  const [confirmar, setConfirmar] = useState("");
  const [mostrar, setMostrar] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hecho, setHecho] = useState(false);

  useEffect(() => {
    setToken(new URLSearchParams(window.location.search).get("token"));
    setListo(true);
  }, []);

  const enviar = async (evento: React.FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (!token) return;

    if (password.length < 10) {
      setError("La contraseña necesita al menos 10 caracteres");
      return;
    }
    if (password !== confirmar) {
      setError("Las contraseñas no coinciden");
      return;
    }

    setCargando(true);
    setError(null);

    try {
      await api.post<{ ok: true }>("/api/auth/restablecer", { token, password });
      setHecho(true);
      // El usuario queda sin sesión: se lo lleva a elegir su contraseña
      // funciona, pero todavía tiene que loguearse con ella.
      setTimeout(() => router.replace("/login"), 3000);
    } catch (e) {
      setError(mensajeDeError(e, "No pudimos restablecer la contraseña"));
      setCargando(false);
    }
  };

  return (
    <div className="min-h-screen flex">
      {/* Panel izquierdo oscuro, igual que /login */}
      <div className="hidden lg:flex lg:w-1/2 bg-sidebar flex-col items-center justify-center p-12 relative overflow-hidden">
        <div className="absolute top-0 left-0 w-96 h-96 bg-primary-container opacity-10 rounded-full blur-3xl -translate-x-1/2 -translate-y-1/2" />
        <div className="absolute bottom-0 right-0 w-96 h-96 bg-blue-500 opacity-5 rounded-full blur-3xl translate-x-1/2 translate-y-1/2" />

        <div className="relative z-10 text-center">
          <div className="w-20 h-20 bg-primary-container rounded-2xl flex items-center justify-center mx-auto mb-8 shadow-2xl">
            <span
              className="material-symbols-outlined text-white text-[36px]"
              aria-hidden="true"
            >
              password
            </span>
          </div>
          <h1 className="text-4xl font-extrabold text-white tracking-tight mb-3">
            Elegí una contraseña nueva
          </h1>
          <p className="text-slate-400 text-lg max-w-xs mx-auto">
            Mínimo 10 caracteres. Nadie más la va a ver.
          </p>
        </div>

        <p className="absolute bottom-8 text-slate-600 text-xs">
          © {new Date().getFullYear()} · Sistema de gestión hotelera
        </p>
      </div>

      {/* Panel derecho: el formulario */}
      <div className="flex-1 flex flex-col items-center justify-center p-8 bg-surface-container-lowest">
        <div className="w-full max-w-sm">
          <div className="lg:hidden flex items-center gap-3 mb-10">
            <div className="w-10 h-10 bg-primary-container rounded-xl flex items-center justify-center">
              <span
                className="material-symbols-outlined text-white text-[20px]"
                aria-hidden="true"
              >
                password
              </span>
            </div>
            <span className="font-bold text-on-surface text-lg">{MARCA}</span>
          </div>

          {!listo ? (
            // Instante entre montar y leer el token de la URL: mejor nada que
            // un formulario que va a desaparecer enseguida.
            <div className="h-40" aria-hidden="true" />
          ) : !token ? (
            <div>
              <div
                role="alert"
                className="mb-6 flex items-start gap-3 bg-error-container border border-error/20 text-on-error-container rounded-xl px-4 py-3"
              >
                <span
                  className="material-symbols-outlined text-[20px] flex-shrink-0"
                  aria-hidden="true"
                >
                  error
                </span>
                <span className="text-sm font-medium">
                  Este enlace está incompleto. Pedí uno nuevo desde &quot;Olvidé mi
                  contraseña&quot;.
                </span>
              </div>
              <Link
                href="/recuperar"
                className="text-sm font-semibold text-primary hover:underline"
              >
                Pedir un enlace nuevo
              </Link>
            </div>
          ) : hecho ? (
            <div>
              <div
                role="status"
                className="mb-6 flex items-start gap-3 bg-surface-container-low border border-outline-variant rounded-xl px-4 py-3"
              >
                <span
                  className="material-symbols-outlined text-primary text-[20px] flex-shrink-0"
                  aria-hidden="true"
                >
                  check_circle
                </span>
                <span className="text-sm font-medium text-on-surface">
                  Contraseña actualizada. Ya podés iniciar sesión con la nueva.
                </span>
              </div>
              <Link
                href="/login"
                className="text-sm font-semibold text-primary hover:underline"
              >
                Ir a iniciar sesión
              </Link>
            </div>
          ) : (
            <form onSubmit={enviar} className="w-full" noValidate>
              <h2 className="text-2xl font-extrabold text-on-surface tracking-tight mb-1">
                Nueva contraseña
              </h2>
              <p className="text-on-surface-variant text-sm mb-8">
                Elegí una contraseña de al menos 10 caracteres.
              </p>

              {error && (
                <div
                  role="alert"
                  className="mb-6 flex items-start gap-3 bg-error-container border border-error/20 text-on-error-container rounded-xl px-4 py-3"
                >
                  <span
                    className="material-symbols-outlined text-[20px] flex-shrink-0"
                    aria-hidden="true"
                  >
                    error
                  </span>
                  <span className="text-sm font-medium">{error}</span>
                </div>
              )}

              <div className="mb-4">
                <label
                  htmlFor="password-nueva"
                  className="block text-xs font-semibold text-on-surface-variant uppercase tracking-wide mb-2"
                >
                  Contraseña nueva
                </label>
                <div className="relative">
                  <span
                    className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-outline text-[20px]"
                    aria-hidden="true"
                  >
                    lock
                  </span>
                  <input
                    id="password-nueva"
                    name="password"
                    type={mostrar ? "text" : "password"}
                    autoComplete="new-password"
                    minLength={10}
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={`${CLASES_INPUT} pr-12`}
                  />
                  <button
                    type="button"
                    onClick={() => setMostrar(!mostrar)}
                    aria-label={mostrar ? "Ocultar contraseña" : "Mostrar contraseña"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-outline hover:text-on-surface transition-colors"
                  >
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                      {mostrar ? "visibility_off" : "visibility"}
                    </span>
                  </button>
                </div>
              </div>

              <div className="mb-6">
                <label
                  htmlFor="password-confirmar"
                  className="block text-xs font-semibold text-on-surface-variant uppercase tracking-wide mb-2"
                >
                  Confirmar contraseña
                </label>
                <div className="relative">
                  <span
                    className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-outline text-[20px]"
                    aria-hidden="true"
                  >
                    lock
                  </span>
                  <input
                    id="password-confirmar"
                    name="password-confirmar"
                    type={mostrar ? "text" : "password"}
                    autoComplete="new-password"
                    minLength={10}
                    placeholder="••••••••"
                    value={confirmar}
                    onChange={(e) => setConfirmar(e.target.value)}
                    className={`${CLASES_INPUT} pr-4`}
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={cargando || password.length < 10 || confirmar.length < 10}
                className="w-full bg-primary-container hover:bg-primary text-white font-bold py-3 px-6 rounded-xl transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 text-sm shadow-lg shadow-blue-900/20"
              >
                {cargando ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Guardando…
                  </>
                ) : (
                  <>
                    Guardar contraseña
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      arrow_forward
                    </span>
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
