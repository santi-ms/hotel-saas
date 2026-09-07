"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, mensajeDeError, ErrorApiCliente } from "@/lib/cliente-api";
import { MARCA } from "@/lib/marca";
/*
 * Pantalla de alta de hotel. Hermana de /login: mismo panel partido, mismos
 * estados de carga y error, para que se sienta la misma app.
 *
 * Es la pantalla que reemplaza a "el dueño del producto corre un script a
 * mano": un hotel nuevo entra acá, no por teléfono. Por eso cada mensaje de
 * error tiene que decirle a esa persona qué hacer, no solo qué falló.
 *
 * POST /api/auth/registro ya crea hotel + dueño en una transacción y deja la
 * cookie de sesión puesta (ver esa ruta para el detalle). Acá solo se junta el
 * formulario con esa respuesta.
 */

type RespuestaRegistro = { ok: true; hotelId: string; rol: "dueño" };

const CARACTERISTICAS = [
  { icono: "hotel", texto: "Gestión de reservas en tiempo real" },
  { icono: "restaurant", texto: "Control de pedidos del restobar" },
  { icono: "bar_chart", texto: "Analytics y reportes financieros" },
] as const;

const CLASES_INPUT =
  "w-full pl-10 py-3 bg-surface-container-low border border-outline-variant rounded-xl text-on-surface text-sm " +
  "focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all placeholder:text-outline";

const PASSWORD_MINIMA = 10;

export default function PaginaRegistro() {
  const router = useRouter();
  const [hotel, setHotel] = useState("");
  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [contraseña, setContraseña] = useState("");
  const [mostrarContraseña, setMostrarContraseña] = useState(false);
  const [aceptaTerminos, setAceptaTerminos] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 409 de email duplicado: además del mensaje, esa persona necesita el link
  // a /login ya mismo, no explicarle que busque el botón en otro lado.
  const [emailYaRegistrado, setEmailYaRegistrado] = useState(false);

  const faltaPassword = contraseña.length > 0 && contraseña.length < PASSWORD_MINIMA;

  const puedeEnviar =
    hotel.trim().length >= 2 &&
    nombre.trim().length >= 2 &&
    email.trim().length > 0 &&
    contraseña.length >= PASSWORD_MINIMA &&
    aceptaTerminos;

  const crearCuenta = async (evento: React.FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    setCargando(true);
    setError(null);
    setEmailYaRegistrado(false);

    try {
      await api.post<RespuestaRegistro>("/api/auth/registro", {
        hotel,
        nombre,
        email,
        password: contraseña,
      });
      router.replace("/dueno");
      // No se apaga `cargando`: la navegación desmonta esta pantalla y dejar
      // el botón en "Creando cuenta…" evita un segundo POST si tarda.
    } catch (e) {
      /*
       * 409 no significa solo "email duplicado". La misma ruta devuelve 409
       * cuando choca la restricción `hoteles_slug_key` ("Ese identificador de
       * hotel ya está en uso.", ver MENSAJES_RESTRICCION en lib/api.ts).
       * Sobrescribir el mensaje del servidor con el de email mandaba a esa
       * persona a /login a entrar con una cuenta que nunca se creó, sin salida:
       * en /login le dirían "Credenciales incorrectas" y volver acá le repetiría
       * el mismo 409. Así que se muestra siempre lo que dijo el servidor, y el
       * link a iniciar sesión se ofrece solo cuando el conflicto es por el email.
       */
      const mensaje = mensajeDeError(e, "No pudimos crear la cuenta");
      const es409 = e instanceof ErrorApiCliente && e.status === 409;
      setEmailYaRegistrado(es409 && /email/i.test(mensaje));
      setError(mensaje);
      setCargando(false);
    }
  };

  return (
    /*
     * `lg:h-screen` y no solo `min-h-screen`: este formulario tiene cuatro
     * campos, la ayuda del mínimo, el checkbox de términos y dos links, y en un
     * portátil de 768px de alto no entra. Con la altura sin acotar, el
     * `overflow-y-auto` del panel derecho nunca llega a scrollear —crece el
     * contenedor en su lugar— y el panel oscuro se estira con él, empujando su
     * `© …` (posicionado con `bottom-8`) por debajo del pliegue. Fijando la
     * altura en pantallas grandes scrollea solo el formulario, que es lo que ya
     * pretendía ese `overflow-y-auto`.
     */
    <div className="min-h-screen lg:h-screen flex">
      {/* Panel izquierdo oscuro */}
      <div className="hidden lg:flex lg:w-1/2 bg-sidebar flex-col items-center justify-center p-12 relative overflow-hidden">
        <div className="absolute top-0 left-0 w-96 h-96 bg-primary-container opacity-10 rounded-full blur-3xl -translate-x-1/2 -translate-y-1/2" />
        <div className="absolute bottom-0 right-0 w-96 h-96 bg-blue-500 opacity-5 rounded-full blur-3xl translate-x-1/2 translate-y-1/2" />

        <div className="relative z-10 text-center">
          <div className="w-20 h-20 bg-primary-container rounded-2xl flex items-center justify-center mx-auto mb-8 shadow-2xl">
            <span
              className="material-symbols-outlined text-white text-[36px]"
              aria-hidden="true"
            >
              hotel
            </span>
          </div>
          <h1 className="text-4xl font-extrabold text-white tracking-tight mb-3">
            {MARCA}
          </h1>
          <p className="text-slate-400 text-lg mb-12">Todo el hotel en una pantalla</p>

          <div className="space-y-4 text-left max-w-xs mx-auto">
            {CARACTERISTICAS.map((c) => (
              <div key={c.icono} className="flex items-center gap-3 text-slate-300">
                <div className="w-8 h-8 bg-white/10 rounded-lg flex items-center justify-center flex-shrink-0">
                  <span
                    className="material-symbols-outlined text-[18px] text-blue-400"
                    aria-hidden="true"
                  >
                    {c.icono}
                  </span>
                </div>
                <span className="text-sm">{c.texto}</span>
              </div>
            ))}
          </div>
        </div>

        <p className="absolute bottom-8 text-slate-600 text-xs">
          © {new Date().getFullYear()} · Sistema de gestión hotelera
        </p>
      </div>

      {/* Panel derecho: el formulario */}
      <div className="flex-1 flex flex-col items-center justify-center p-8 bg-surface-container-lowest overflow-y-auto">
        <form onSubmit={crearCuenta} className="w-full max-w-sm py-8" noValidate>
          {/* Marca en mobile, donde el panel oscuro no se ve */}
          <div className="lg:hidden flex items-center gap-3 mb-10">
            <div className="w-10 h-10 bg-primary-container rounded-xl flex items-center justify-center">
              <span
                className="material-symbols-outlined text-white text-[20px]"
                aria-hidden="true"
              >
                hotel
              </span>
            </div>
            <span className="font-bold text-on-surface text-lg">{MARCA}</span>
          </div>

          <h2 className="text-2xl font-extrabold text-on-surface tracking-tight mb-1">
            Creá tu cuenta
          </h2>
          <p className="text-on-surface-variant text-sm mb-8">
            Registrá tu hotel y empezá a usarlo hoy mismo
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
              <div className="text-sm font-medium">
                <p>{error}</p>
                {emailYaRegistrado && (
                  <Link href="/login" className="underline underline-offset-2 hover:no-underline">
                    Iniciar sesión con esa cuenta
                  </Link>
                )}
              </div>
            </div>
          )}

          <div className="mb-4">
            <label
              htmlFor="hotel"
              className="block text-xs font-semibold text-on-surface-variant uppercase tracking-wide mb-2"
            >
              Nombre del hotel
            </label>
            <div className="relative">
              <span
                className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-outline text-[20px]"
                aria-hidden="true"
              >
                storefront
              </span>
              <input
                id="hotel"
                name="hotel"
                type="text"
                autoComplete="organization"
                placeholder="Hotel Los Álamos"
                // El tope es el mismo que el de Zod en la ruta. Sin esto, un
                // nombre más largo vuelve como 422 con el mensaje por defecto
                // de Zod, que está en inglés ("String must contain at most…").
                maxLength={80}
                value={hotel}
                onChange={(e) => setHotel(e.target.value)}
                className={`${CLASES_INPUT} pr-4`}
              />
            </div>
          </div>

          <div className="mb-4">
            <label
              htmlFor="nombre"
              className="block text-xs font-semibold text-on-surface-variant uppercase tracking-wide mb-2"
            >
              Tu nombre
            </label>
            <div className="relative">
              <span
                className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-outline text-[20px]"
                aria-hidden="true"
              >
                person
              </span>
              <input
                id="nombre"
                name="nombre"
                type="text"
                autoComplete="name"
                placeholder="Tu nombre y apellido"
                maxLength={80}
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                className={`${CLASES_INPUT} pr-4`}
              />
            </div>
          </div>

          <div className="mb-4">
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
                placeholder="vos@tuhotel.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={`${CLASES_INPUT} pr-4`}
              />
            </div>
          </div>

          <div className="mb-2">
            <label
              htmlFor="contrasena"
              className="block text-xs font-semibold text-on-surface-variant uppercase tracking-wide mb-2"
            >
              Contraseña
            </label>
            <div className="relative">
              <span
                className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-outline text-[20px]"
                aria-hidden="true"
              >
                lock
              </span>
              <input
                id="contrasena"
                name="password"
                type={mostrarContraseña ? "text" : "password"}
                autoComplete="new-password"
                placeholder="••••••••"
                maxLength={200}
                value={contraseña}
                onChange={(e) => setContraseña(e.target.value)}
                className={`${CLASES_INPUT} pr-12`}
              />
              <button
                type="button"
                onClick={() => setMostrarContraseña(!mostrarContraseña)}
                aria-label={mostrarContraseña ? "Ocultar contraseña" : "Mostrar contraseña"}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-outline hover:text-on-surface transition-colors"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  {mostrarContraseña ? "visibility_off" : "visibility"}
                </span>
              </button>
            </div>
          </div>
          {/* Se avisa el mínimo acá, antes de que lo intenten y el servidor
              lo rebote — no después del error. */}
          <p
            className={`text-xs mb-6 ${faltaPassword ? "text-error" : "text-on-surface-variant"}`}
          >
            Mínimo {PASSWORD_MINIMA} caracteres
          </p>

          <label className="flex items-start gap-3 mb-6 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={aceptaTerminos}
              onChange={(e) => setAceptaTerminos(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-outline-variant text-primary focus:ring-primary flex-shrink-0"
            />
            {/*
              Los dos links abren en pestaña nueva a propósito. Leer los
              términos no puede costar el formulario a medio llenar: en la misma
              pestaña, volver deja los cuatro campos vacíos y hay que escribir
              todo de nuevo. (Además, hoy /terminos y /privacidad todavía no
              existen ni están en PUBLICAS de proxy.ts, así que en la misma
              pestaña el visitante sin sesión terminaba directamente en /login.)
            */}
            <span className="text-sm text-on-surface-variant">
              Acepto los{" "}
              <Link
                href="/terminos"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline underline-offset-2 hover:no-underline"
              >
                Términos y condiciones
              </Link>{" "}
              y la{" "}
              <Link
                href="/privacidad"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline underline-offset-2 hover:no-underline"
              >
                Política de privacidad
              </Link>
            </span>
          </label>

          <button
            type="submit"
            disabled={cargando || !puedeEnviar}
            className="w-full bg-primary-container hover:bg-primary text-white font-bold py-3 px-6 rounded-xl transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 text-sm shadow-lg shadow-blue-900/20"
          >
            {cargando ? (
              <>
                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                Creando cuenta…
              </>
            ) : (
              <>
                Crear cuenta
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  arrow_forward
                </span>
              </>
            )}
          </button>

          <p className="text-center text-sm text-on-surface-variant mt-6">
            ¿Ya tenés cuenta?{" "}
            <Link href="/login" className="text-primary font-semibold hover:underline">
              Iniciar sesión
            </Link>
          </p>

          <p className="text-center text-xs text-outline mt-4">
            <Link href="/" className="hover:text-on-surface-variant transition-colors">
              ← Volver al inicio
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}
