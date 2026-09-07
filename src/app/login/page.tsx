"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, mensajeDeError, ErrorApiCliente } from "@/lib/cliente-api";
import { MARCA } from "@/lib/marca";
/*
 * Pantalla de ingreso. Port de src/Login.jsx.
 *
 * Se conserva el diseño de dos paneles, el toggle de la contraseña y el estado
 * "Verificando…" del botón. Lo que cambia es todo lo de abajo:
 *
 *   - El original mandaba form-urlencoded (username/password, contrato
 *     OAuth2PasswordRequestForm de FastAPI). Acá es POST JSON a
 *     /api/auth/login con { email, password }.
 *   - El token ya no vuelve en el cuerpo ni se guarda en localStorage: el
 *     servidor setea una cookie httpOnly que JS no puede leer. Por eso tampoco
 *     se decodifica el JWT para saber el rol: la respuesta lo trae.
 *   - Los errores se muestran en un cartel arriba del formulario en vez de un
 *     toast. Un toast que se va solo a los 4 segundos es un mal lugar para
 *     "Credenciales incorrectas": el mensaje tiene que seguir ahí mientras la
 *     persona vuelve a escribir la contraseña.
 *
 * La copia es genérica a propósito: el login es la única pantalla anterior a la
 * sesión, así que todavía no se sabe en qué hotel está entrando la persona y no
 * hay nombre ni marca del hotel para mostrar.
 */

type RespuestaLogin = { ok: true; rol: "dueño" | "empleado"; hotelId: string };

const CARACTERISTICAS = [
  { icono: "hotel", texto: "Gestión de reservas en tiempo real" },
  { icono: "restaurant", texto: "Control de pedidos del restobar" },
  { icono: "bar_chart", texto: "Analytics y reportes financieros" },
] as const;

const CLASES_INPUT =
  "w-full pl-10 py-3 bg-surface-container-low border border-outline-variant rounded-xl text-on-surface text-sm " +
  "focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all placeholder:text-outline";

/**
 * A dónde va la persona después de entrar.
 *
 * src/proxy.ts manda a /login?volver=<ruta> cuando alguien pide una pantalla
 * sin sesión, así que se respeta ese destino. Solo rutas internas: un `volver`
 * con host propio (o "//otro.sitio", que el navegador lee como host) convertiría
 * esta pantalla en un redirector abierto para phishing.
 */
function destinoTrasEntrar(rol: RespuestaLogin["rol"]): string {
  const panel = rol === "dueño" ? "/dueno" : "/empleado";
  const volver = new URLSearchParams(window.location.search).get("volver");

  if (
    volver &&
    volver.startsWith("/") &&
    !volver.startsWith("//") &&
    !volver.startsWith("/login")
  ) {
    return volver;
  }
  return panel;
}

export default function PaginaLogin() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [contraseña, setContraseña] = useState("");
  const [mostrarContraseña, setMostrarContraseña] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const entrar = async (evento: React.FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    setCargando(true);
    setError(null);

    try {
      const respuesta = await api.post<RespuestaLogin>("/api/auth/login", {
        email,
        password: contraseña,
      });
      router.replace(destinoTrasEntrar(respuesta.rol));
      // No se apaga `cargando`: la navegación desmonta esta pantalla y dejar el
      // botón en "Verificando…" evita un segundo POST si el destino tarda.
    } catch (e) {
      /*
       * cliente-api trata cualquier 401 como sesión vencida y reemplaza el
       * mensaje del servidor por "Sesión vencida". Acá el 401 significa otra
       * cosa: son las credenciales. Hasta que el cliente distinga el caso, se
       * traduce en esta pantalla.
       */
      const es401 = e instanceof ErrorApiCliente && e.status === 401;
      setError(
        es401 ? "Credenciales incorrectas" : mensajeDeError(e, "No pudimos iniciar sesión"),
      );
      setCargando(false);
    }
  };

  return (
    <div className="min-h-screen flex">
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
      <div className="flex-1 flex flex-col items-center justify-center p-8 bg-surface-container-lowest">
        <form onSubmit={entrar} className="w-full max-w-sm" noValidate>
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
            Iniciar sesión
          </h2>
          <p className="text-on-surface-variant text-sm mb-8">
            Ingresá tus credenciales para continuar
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

          <div className="mb-6">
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
                autoComplete="current-password"
                placeholder="••••••••"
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
            <div className="flex justify-end mt-2">
              <Link
                href="/recuperar"
                className="text-xs font-semibold text-primary hover:underline"
              >
                Olvidé mi contraseña
              </Link>
            </div>
          </div>

          <button
            type="submit"
            disabled={cargando || !email || !contraseña}
            className="w-full bg-primary-container hover:bg-primary text-white font-bold py-3 px-6 rounded-xl transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 text-sm shadow-lg shadow-blue-900/20"
          >
            {cargando ? (
              <>
                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                Verificando…
              </>
            ) : (
              <>
                Ingresar al sistema
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  arrow_forward
                </span>
              </>
            )}
          </button>

          <p className="text-center text-xs text-outline mt-8">
            Sistema de gestión hotelera
          </p>
        </form>
      </div>
    </div>
  );
}
