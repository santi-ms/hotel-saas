import { NextResponse, type NextRequest } from "next/server";
import { COOKIE_SESION, leerToken } from "@/lib/token";

/*
 * Protección de rutas a nivel de red. Reemplaza a RutaPrivada.jsx del
 * original, con una diferencia importante: aquello corría en el navegador y
 * solo escondía la UI — la API seguía respondiendo a quien tuviera el token.
 * Esto corre antes de que la página se renderice, y la API además tiene su
 * propia guarda (rutaProtegida), así que no depende de esto.
 *
 * Reglas:
 *   - Sin sesión y pidiendo una página de la app → /login?volver=<ruta>
 *   - Con sesión y pidiendo /login o /registro → al panel de su rol
 *   - Empleado pidiendo una página de dueño → a su panel
 *   - /api/* no se toca: cada ruta valida por su cuenta y responde 401/403 en
 *     JSON, que es lo que el cliente espera; una redirección HTML lo rompería.
 */

/*
 * Rutas que se sirven sin sesión.
 *
 * Se dividen en dos porque no se comportan igual cuando SÍ hay sesión:
 *
 *   - INFORMATIVAS: la landing y las páginas legales. Tienen sentido con
 *     sesión y sin ella —alguien logueado puede querer releer los precios, o
 *     abrir los términos desde el pie de la landing—, así que a estas NO se
 *     las redirige al panel.
 *   - Las de autenticación (login, registro, recuperar, restablecer): son la
 *     puerta de entrada de quien todavía no tiene cuenta o la perdió. A quien
 *     ya tiene sesión no tiene sentido mostrárselas, y se lo manda a su panel.
 *
 * /terminos y /privacidad tienen que estar acá sí o sí: el pie de la landing
 * las enlaza y su público es justamente el visitante ANÓNIMO. Sin esto, quien
 * hace clic en "Términos y condiciones" antes de registrarse termina en un
 * formulario de login, que es exactamente lo contrario de lo que fue a buscar.
 */
const PUBLICAS_INFORMATIVAS = new Set(["/", "/terminos", "/privacidad"]);

const PUBLICAS = new Set([
  ...PUBLICAS_INFORMATIVAS,
  "/login",
  "/registro",
  "/recuperar",
  "/restablecer",
]);

/*
 * Rutas públicas con un tramo variable, que un Set de coincidencia exacta no
 * puede expresar.
 *
 * `/h/<slug>/...` es la superficie que el hotel le muestra a SUS huéspedes: la
 * página donde se reserva. El público es alguien que no tiene ni va a tener
 * cuenta acá, así que mandarlo al login sería mandarlo a la nada. Y también son
 * informativas en el sentido de más arriba: si el dueño abre el link de su
 * propia página de reservas para revisar cómo se ve, tiene que ver la página,
 * no un redirect a su panel.
 */
const PREFIJOS_PUBLICOS = ["/h/"];

function esPublicaInformativa(pathname: string): boolean {
  return (
    PUBLICAS_INFORMATIVAS.has(pathname) ||
    PREFIJOS_PUBLICOS.some((p) => pathname.startsWith(p))
  );
}

function esPublica(pathname: string): boolean {
  return PUBLICAS.has(pathname) || esPublicaInformativa(pathname);
}

/*
 * Páginas que solo el dueño puede ver. El resto de la app es para ambos roles.
 *
 * La lista es exactamente la de App.jsx (RutaPrivada rol="dueño"): /dueno,
 * /analytics, /agregar-habitacion, /ver-pedidos y /dashboard-stock.
 *
 * OJO CON LO QUE NO ESTÁ ACÁ, que es donde se venía yendo de tema:
 *
 *   - /configuracion-precios y /registrar-gasto son de AMBOS ROLES
 *     (rol={["empleado","dueño"]} en el original) y además están en el menú del
 *     empleado —"Precios" y "Gastos", items 5 y 7—, así que ponerlos acá dejaba
 *     dos de sus ocho entradas rebotando contra /empleado. Las dos pantallas ya
 *     se degradan solas para el empleado (`esDueño` esconde la edición de
 *     precios y el bloque de métricas de gastos) y sus endpoints tampoco piden
 *     dueño: el recorte por rol es adentro de la pantalla, no en la puerta.
 *
 *   - /ver-pedidos y /dashboard-stock sí son exclusivas del dueño y faltaban,
 *     así que un empleado las abría escribiendo la URL y veía la facturación
 *     completa del restobar.
 *
 * Las rutas que solo el dueño puede TOCAR (crear habitaciones, ver analytics)
 * están además protegidas en la API con soloDueño; esto es la capa de UI.
 */
const SOLO_DUEÑO = [
  "/dueno",
  "/analytics",
  "/agregar-habitacion",
  "/ver-pedidos",
  "/dashboard-stock",
  // Administración de la cuenta: quién entra, cuánto se cobra de seña, a qué
  // cuenta transfieren los huéspedes, y las claves del chatbot. Nada de esto
  // lo toca una recepción.
  "/usuarios",
  "/configuracion",
  "/chatbot",
  "/suscripcion",
];

function panelDe(rol: string): string {
  return rol === "dueño" ? "/dueno" : "/empleado";
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  const token = req.cookies.get(COOKIE_SESION)?.value;
  const sesion = token ? await leerToken(token) : null;

  if (esPublica(pathname)) {
    // Ya logueado: no tiene sentido mostrarle el login de nuevo. Las
    // informativas (landing, términos, privacidad, la página de reservas de
    // cada hotel) se sirven igual.
    if (sesion && !esPublicaInformativa(pathname)) {
      return NextResponse.redirect(new URL(panelDe(sesion.rol), req.url));
    }
    return NextResponse.next();
  }

  if (!sesion) {
    const login = new URL("/login", req.url);
    login.searchParams.set("volver", pathname);
    const respuesta = NextResponse.redirect(login);
    // Si había cookie pero no validó (vencida, firma vieja), limpiarla para que
    // el navegador no la siga mandando en cada request.
    if (token) respuesta.cookies.delete(COOKIE_SESION);
    return respuesta;
  }

  if (
    sesion.rol !== "dueño" &&
    SOLO_DUEÑO.some((p) => pathname === p || pathname.startsWith(p + "/"))
  ) {
    return NextResponse.redirect(new URL("/empleado", req.url));
  }

  return NextResponse.next();
}

export const config = {
  // Todo menos: la API (se protege sola), los assets de Next y archivos estáticos.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
