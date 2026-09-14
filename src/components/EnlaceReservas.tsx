"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink, Link2 } from "lucide-react";
import { useToast } from "@/components/Toast";

/*
 * La dirección de la página pública de reservas del hotel, para copiar y
 * abrir. Va en el tablero del dueño y en Configuración.
 *
 * EXISTE PORQUE ANTES NO EXISTÍA. La página de reservas funcionaba desde el
 * primer día, la landing la vendía como "página incluida", y el panel no la
 * mostraba en ningún lado: Configuración decía "identificador público:
 * hotel-los-alamos" con una explicación heredada del sistema original, donde
 * el hotel tenía su propio sitio web y ese sitio consultaba la API. Acá la
 * página la hospedamos nosotros, y el dueño tenía que adivinar la dirección.
 *
 * La dirección viene armada del servidor (urlReservas en /api/auth/sesion y
 * en /api/hoteles), no de window.location: si el panel se abrió por el alias
 * *.vercel.app, la que hay que compartir sigue siendo la del dominio propio.
 *
 * COPIAR muestra "Copiado" en el botón y un toast, las dos cosas: el botón
 * para quien mira el botón, el toast para quien ya miró para otro lado. Si el
 * portapapeles falla (HTTP sin TLS, permisos), el texto queda seleccionable
 * igual, y el toast lo dice en vez de fingir que copió.
 */

export function EnlaceReservas({
  url,
  compacto = false,
}: {
  url: string;
  /** Sin el párrafo de ayuda; para donde el contexto ya lo explica. */
  compacto?: boolean;
}) {
  const toast = useToast();
  const [copiado, setCopiado] = useState(false);

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiado(true);
      toast.success("Dirección copiada. Pegala donde la quieras compartir.");
      window.setTimeout(() => setCopiado(false), 2500);
    } catch {
      toast.error("No se pudo copiar sola. Seleccioná la dirección y copiala a mano.");
    }
  };

  return (
    <div className="bg-surface-container-lowest border border-outline-variant rounded-xl p-5">
      <div className="flex items-start gap-3">
        <div className="bg-primary-container/10 p-2.5 rounded-xl shrink-0">
          <Link2 className="w-5 h-5 text-primary" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-on-surface">Tu página de reservas</p>
          {!compacto && (
            <p className="text-sm text-on-surface-variant mt-0.5">
              Es la dirección donde tus huéspedes ven disponibilidad y reservan solos.
              Compartila por WhatsApp, ponela en Instagram o en tu sitio.
            </p>
          )}
          <p
            className="mt-3 font-mono text-sm text-on-surface bg-surface-container-low border border-outline-variant/60 rounded-lg px-3 py-2 break-all select-all"
            aria-label="Dirección de tu página de reservas"
          >
            {url}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={copiar}
              className="inline-flex items-center gap-2 bg-primary-container hover:bg-primary text-white font-semibold text-sm px-4 py-2 rounded-xl transition-colors"
            >
              {copiado ? (
                <Check className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Copy className="w-4 h-4" aria-hidden="true" />
              )}
              {copiado ? "Copiado" : "Copiar dirección"}
            </button>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 border border-outline-variant hover:bg-surface-container-high text-on-surface font-semibold text-sm px-4 py-2 rounded-xl transition-colors"
            >
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
              Abrir la página
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
