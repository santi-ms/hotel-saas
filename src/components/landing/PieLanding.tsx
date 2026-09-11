import Link from "next/link";
import { MARCA, DESCRIPCION_CORTA } from "@/lib/marca";

/*
 * Pie de la landing.
 *
 * EL MAIL DE CONTACTO SIGUE SIENDO UNA CUENTA PERSONAL, a propósito.
 *
 * El diseño traía `soporte@noctel.com.ar`, que es lo que corresponde y lo que
 * hay que poner apenas exista. Pero esa casilla todavía no está creada, y
 * publicar una dirección que rebota es peor que publicar una personal: alguien
 * escribe pidiendo el sistema y no le contesta nadie. Cuando la casilla exista,
 * se cambia acá y en src/app/terminos/page.tsx, que es el otro lugar donde
 * aparece.
 *
 * /terminos y /privacidad están en PUBLICAS_INFORMATIVAS de src/proxy.ts, que
 * es el grupo que no rebota a quien ya tiene sesión. Si alguien las saca de
 * ahí, estos dos enlaces se convierten en un viaje al login.
 */

const CONTACTO = "santinomartins539@gmail.com";

export function PieLanding() {
  const año = new Date().getFullYear();

  return (
    <footer style={{ background: "var(--noche-honda)" }}>
      <div className="max-w-[1180px] mx-auto px-6 sm:px-10 py-7 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <span className="text-xs" style={{ color: "var(--sobre-noche-tenue)" }}>
          © {año} {MARCA} · {DESCRIPCION_CORTA}
        </span>

        <div className="flex flex-wrap gap-5 text-[13px]">
          <Link
            href="/terminos"
            style={{ color: "var(--sobre-noche-media)" }}
            className="hover:text-white"
          >
            Términos
          </Link>
          <Link
            href="/privacidad"
            style={{ color: "var(--sobre-noche-media)" }}
            className="hover:text-white"
          >
            Privacidad
          </Link>
          <a
            href={`mailto:${CONTACTO}`}
            style={{ color: "var(--sobre-noche-media)" }}
            className="hover:text-white"
          >
            {CONTACTO}
          </a>
        </div>
      </div>
    </footer>
  );
}

export default PieLanding;
