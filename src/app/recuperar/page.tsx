"use client";

import { useState } from "react";
import Link from "next/link";
import { api, mensajeDeError } from "@/lib/cliente-api";
import { MARCA } from "@/lib/marca";
/*
 * Pedido de recuperación de contraseña. Hermana de /login: mismo diseño de
 * dos paneles, para que la persona no sienta que salió del sistema.
 *
 * POST /api/auth/recuperar responde siempre el mismo mensaje exista o no la
 * cuenta (para no convertirse en un enumerador de emails), así que acá no hay
 * nada que distinguir: se muestra la respuesta del servidor tal cual.
 */

type RespuestaRecuperar = { ok: true; mensaje: string };

const CLASES_INPUT =
  "w-full pl-10 py-3 bg-surface-container-low border border-outline-variant rounded-xl text-on-surface text-sm " +
  "focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all placeholder:text-outline";

export default function PaginaRecuperar() {
  const [email, setEmail] = useState("");
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enviado, setEnviado] = useState<string | null>(null);

  const enviar = async (evento: React.FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    setCargando(true);
    setError(null);

    try {
      const respuesta = await api.post<RespuestaRecuperar>("/api/auth/recuperar", {
        email,
      });
      setEnviado(respuesta.mensaje);
    } catch (e) {
      setError(mensajeDeError(e, "No pudimos procesar el pedido"));
    } finally {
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
              lock_reset
            </span>
          </div>
          <h1 className="text-4xl font-extrabold text-white tracking-tight mb-3">
            Recuperar acceso
          </h1>
          <p className="text-slate-400 text-lg max-w-xs mx-auto">
            Te mandamos un enlace para que elijas una contraseña nueva
          </p>
        </div>

        <p className="absolute bottom-8 text-slate-600 text-xs">
          © {new Date().getFullYear()} · Sistema de gestión hotelera
        </p>
      </div>

      {/* Panel derecho: el formulario */}
      <div className="flex-1 flex flex-col items-center justify-center p-8 bg-surface-container-lowest">
        <div className="w-full max-w-sm">
          {/* Marca en mobile, donde el panel oscuro no se ve */}
          <div className="lg:hidden flex items-center gap-3 mb-10">
            <div className="w-10 h-10 bg-primary-container rounded-xl flex items-center justify-center">
              <span
                className="material-symbols-outlined text-white text-[20px]"
                aria-hidden="true"
              >
                lock_reset
              </span>
            </div>
            <span className="font-bold text-on-surface text-lg">{MARCA}</span>
          </div>

          {enviado ? (
            <div>
              <div
                role="status"
                className="mb-6 flex items-start gap-3 bg-surface-container-low border border-outline-variant rounded-xl px-4 py-3"
              >
                <span
                  className="material-symbols-outlined text-primary text-[20px] flex-shrink-0"
                  aria-hidden="true"
                >
                  mark_email_read
                </span>
                <span className="text-sm font-medium text-on-surface">{enviado}</span>
              </div>
              <p className="text-on-surface-variant text-sm mb-8">
                Revisá tu bandeja de entrada (y la de spam, por las dudas). El
                enlace vence en una hora.
              </p>
              <Link
                href="/login"
                className="text-sm font-semibold text-primary hover:underline"
              >
                Volver a iniciar sesión
              </Link>
            </div>
          ) : (
            <form onSubmit={enviar} className="w-full" noValidate>
              <h2 className="text-2xl font-extrabold text-on-surface tracking-tight mb-1">
                ¿Olvidaste tu contraseña?
              </h2>
              <p className="text-on-surface-variant text-sm mb-8">
                Escribí el email con el que entrás al sistema y te mandamos un
                enlace para elegir una nueva.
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

              <div className="mb-6">
                <label
                  htmlFor="email"
                  className="block text-xs font-semibold text-on-surface-variant uppercase tracking-wide mb-2"
                >
                  Correo electrónico
                </label>
                <div className="relative">
                  <span
                    className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-outline text-[20px]"
                    aria-hidden="true"
                  >
                    mail
                  </span>
                  <input
                    id="email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    placeholder="usuario@hotel.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={`${CLASES_INPUT} pr-4`}
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={cargando || !email}
                className="w-full bg-primary-container hover:bg-primary text-white font-bold py-3 px-6 rounded-xl transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 text-sm shadow-lg shadow-blue-900/20"
              >
                {cargando ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Enviando…
                  </>
                ) : (
                  <>
                    Mandar enlace
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      arrow_forward
                    </span>
                  </>
                )}
              </button>

              <p className="text-center text-xs text-outline mt-8">
                <Link href="/login" className="hover:underline">
                  Volver a iniciar sesión
                </Link>
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
