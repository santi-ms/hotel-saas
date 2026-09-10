import type { NextConfig } from "next";

/*
 * Cabeceras de seguridad.
 *
 * Se aplican a todo el sitio. Ninguna cambia cómo se ve la aplicación; todas
 * cierran una forma conocida de atacar a alguien que ya está usándola.
 *
 * No está la Content-Security-Policy completa a propósito: en el App Router
 * hace falta emitir un nonce por request desde el middleware y engancharlo a
 * cada script que Next inyecta. Es un cambio con riesgo real de romper la
 * aplicación en producción y merece su propio momento, no ir de arrastre acá.
 * Lo que sí se pone es `frame-ancestors`, que es la parte de CSP que reemplaza
 * a X-Frame-Options y no depende de nonces.
 */
const cabecerasSeguridad = [
  {
    // Fuerza HTTPS por dos años, subdominios incluidos. Sin esto, el primer
    // pedido de una sesión puede salir en claro y ahí viaja la cookie.
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    // Impide que el navegador adivine el tipo de un archivo. Corta la vía de
    // servir algo subido por un usuario y que se ejecute como script.
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    // Nadie puede meter el panel en un iframe. Es lo que evita el clickjacking:
    // una página que superpone controles invisibles sobre los reales para que
    // el recepcionista, creyendo que hace otra cosa, borre una reserva.
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'",
  },
  {
    // Compatibilidad con navegadores viejos que no leen frame-ancestors.
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    // Al salir del sitio se manda el origen, nunca la ruta completa: las URLs
    // del panel llevan identificadores de reservas y de huéspedes.
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    // El sistema no usa cámara, micrófono ni ubicación. Declararlo evita que
    // algo incrustado los pida en nombre del sitio.
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
  },
];

const nextConfig: NextConfig = {
  // No publicar la versión de Next: le ahorra trabajo a quien busca fallas
  // conocidas de una versión puntual.
  poweredByHeader: false,


  async headers() {
    return [{ source: "/:path*", headers: cabecerasSeguridad }];
  },
};

export default nextConfig;
