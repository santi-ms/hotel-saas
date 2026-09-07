import Link from "next/link";
import { Hotel, Mail } from "lucide-react";
import { DESCRIPCION_CORTA, MARCA } from "@/lib/marca";
/*
 * Pie de la landing.
 *
 * /terminos y /privacidad ya tienen texto redactado, pero es un BORRADOR
 * pendiente de revisión legal y las dos páginas lo dicen arriba de todo. Antes
 * de anunciar el servicio a desconocidos hay que cerrar los [A DEFINIR] que
 * quedaron marcados ahí (jurisdicción, retención y borrado, entre otros).
 *
 * Están en PUBLICAS_INFORMATIVAS de src/proxy.ts, que es el grupo que además
 * no rebota a quien ya tiene sesión. Si alguien las saca de ahí, estos dos
 * links se convierten en un viaje al login.
 *
 * El mail de contacto es todavía una cuenta personal, no una casilla del
 * negocio. Es lo único que se publica acá de una persona real: conviene
 * reemplazarlo por soporte@<dominio> antes de que la página sea pública.
 */
export function PieLanding() {
  const año = new Date().getFullYear();

  return (
    <footer className="bg-sidebar border-t border-white/10">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 grid sm:grid-cols-2 lg:grid-cols-4 gap-10">
        <div className="lg:col-span-2">
          <div className="flex items-center gap-2.5 mb-3">
            <div className="w-8 h-8 bg-primary-container rounded-lg flex items-center justify-center">
              <Hotel className="w-4 h-4 text-white" aria-hidden="true" />
            </div>
            <span className="font-extrabold text-white">{MARCA}</span>
          </div>
          <p className="text-sm text-slate-400 max-w-xs leading-relaxed">
            Sistema de gestión para alojamientos turísticos chicos: reservas,
            restobar, stock y finanzas en un solo lugar.
          </p>
        </div>

        <div>
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-3">
            Producto
          </p>
          <ul className="space-y-2.5 text-sm">
            <li>
              <a href="#funciones" className="text-slate-300 hover:text-white transition-colors">
                Funciones
              </a>
            </li>
            <li>
              <a href="#precio" className="text-slate-300 hover:text-white transition-colors">
                Precio
              </a>
            </li>
            <li>
              <a href="#preguntas" className="text-slate-300 hover:text-white transition-colors">
                Preguntas frecuentes
              </a>
            </li>
            <li>
              <Link href="/login" className="text-slate-300 hover:text-white transition-colors">
                Ingresar
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-3">
            Legal y contacto
          </p>
          <ul className="space-y-2.5 text-sm">
            <li>
              <Link href="/terminos" className="text-slate-300 hover:text-white transition-colors">
                Términos y condiciones
              </Link>
            </li>
            <li>
              <Link href="/privacidad" className="text-slate-300 hover:text-white transition-colors">
                Privacidad
              </Link>
            </li>
            <li>
              <a
                href="mailto:santinomartins539@gmail.com"
                className="flex items-center gap-1.5 text-slate-300 hover:text-white transition-colors"
              >
                <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                santinomartins539@gmail.com
              </a>
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-white/10">
        <p className="max-w-6xl mx-auto px-4 sm:px-6 py-6 text-xs text-slate-500">
          © {año} {MARCA} · {DESCRIPCION_CORTA}
        </p>
      </div>
    </footer>
  );
}

export default PieLanding;
