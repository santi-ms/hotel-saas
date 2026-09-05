"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CircleAlert, Info, Lock, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useToast } from "@/components/Toast";
import { useAcceso } from "@/hooks/useAcceso";
import { suscribirSoloLectura } from "@/lib/cliente-api";

/*
 * Barra de aviso de la suscripción. Va arriba del <main> del panel.
 *
 * Es lo único que la recepción ve de todo el asunto de la facturación, así que
 * el tono importa tanto como el dato. Tres intensidades y ni una más:
 *
 *   - La prueba por terminarse es información, no un problema: azul, discreta y
 *     se cierra. Si alguien la cierra, se queda cerrada mientras dure la pestaña.
 *   - El cobro rebotado sí hay que resolverlo, pero el hotel sigue trabajando
 *     normal: ámbar, con el camino para arreglarlo. Nada de rojo — la mayoría de
 *     los rechazos son una tarjeta vencida, no alguien que se quiere ir.
 *   - Ya en solo lectura: rojo y fija, porque a partir de acá cada intento de
 *     cargar algo se va a rechazar y hay que enterarse antes, no después.
 *
 * Y la diferencia que más importa: al dueño se le ofrece el botón para pagar; al
 * empleado se le dice a quién avisarle. /suscripcion está en SOLO_DUEÑO, así que
 * mandarlo ahí sería mandarlo a un redirect. Un recepcionista no puede resolver
 * esto, y hacerle creer que sí es peor que no decirle nada.
 *
 * Lo que la barra NO hace: esconder nada. El hotel suspendido sigue viendo sus
 * reservas del día, sigue buscando huéspedes y sigue imprimiendo.
 */

type Intensidad = "info" | "atencion" | "bloqueo";

type Estilo = {
  icono: LucideIcon;
  caja: string;
  boton: string;
  cerrable: boolean;
  /** Se queda pegada abajo de la topbar mientras se scrollea. */
  fija: boolean;
};

const ESTILOS: Record<Intensidad, Estilo> = {
  info: {
    icono: Info,
    caja: "bg-blue-50 border-blue-200 text-blue-900",
    boton:
      "bg-white hover:bg-blue-100 text-blue-800 border-blue-200 text-xs px-3 py-1.5 rounded-lg font-semibold",
    cerrable: true,
    fija: false,
  },
  atencion: {
    icono: CircleAlert,
    caja: "bg-amber-50 border-amber-200 text-amber-900",
    boton:
      "bg-white hover:bg-amber-100 text-amber-900 border-amber-300 text-xs px-3 py-1.5 rounded-lg font-semibold",
    // No se cierra: hay una cuenta regresiva corriendo y el día que se termina,
    // el hotel deja de poder cargar reservas. Que se pueda tapar es justo lo que
    // hace que nadie se entere hasta que ya pasó.
    cerrable: false,
    fija: false,
  },
  bloqueo: {
    icono: Lock,
    caja: "bg-red-50 border-red-300 text-red-800",
    boton:
      "bg-red-600 hover:bg-red-700 text-white border-red-600 text-sm px-4 py-2 rounded-xl font-bold shadow-sm",
    cerrable: false,
    fija: true,
  },
};

/*
 * Red de seguridad. Hoy evaluarAcceso() siempre manda un texto cuando corta la
 * escritura, pero si alguna vez llegara un `puedeEscribir: false` sin aviso, el
 * peor final posible es una recepción bloqueada y sin ninguna explicación en
 * pantalla.
 */
const AVISO_POR_DEFECTO =
  "La suscripción no está activa. Podés consultar todo, pero no cargar cambios " +
  "hasta regularizarla.";

/** Se recuerda el aviso cerrado, no un booleano: si cambia el texto, cambió la situación. */
const CLAVE_CERRADO = "aviso-suscripcion-cerrado";

export default function AvisoSuscripcion() {
  const { puedeEscribir, estado, aviso, esDueño, cargando } = useAcceso();
  const toast = useToast();

  const [cerrado, setCerrado] = useState<string | null>(null);

  // En un efecto y no en el useState inicial: sessionStorage no existe cuando
  // esto se renderiza en el servidor, y leerlo ahí desalinearía la hidratación.
  useEffect(() => setCerrado(leerCerrado()), []);

  const intensidad: Intensidad = !puedeEscribir
    ? "bloqueo"
    : estado === "pago_fallido"
      ? "atencion"
      : "info";

  const estilo = ESTILOS[intensidad];

  const texto = aviso ?? (puedeEscribir ? null : AVISO_POR_DEFECTO);
  const visible =
    !cargando && texto !== null && !(estilo.cerrable && cerrado === texto);

  const cerrar = useCallback(() => {
    if (texto === null) return;
    setCerrado(texto);
    guardarCerrado(texto);
  }, [texto]);

  /*
   * El 402 del servidor se anuncia acá y no en cada pantalla: cliente-api no
   * puede llamar a useToast() porque no es un componente. Este es el único
   * componente que el layout del panel monta siempre, así que hace de puente.
   */
  const refEnPantalla = useRef<string | null>(null);
  useEffect(() => {
    refEnPantalla.current = visible ? texto : null;
  });

  useEffect(
    () =>
      suscribirSoloLectura(({ mensaje, hayQueMostrarlo }) => {
        if (!hayQueMostrarlo) return;
        // La barra ya está diciendo exactamente esto: un toast encima es el
        // mismo cartel dos veces, y el segundo tapa la esquina de la topbar.
        if (refEnPantalla.current === mensaje) return;
        toast.warning(mensaje, 8000);
      }),
    [toast],
  );

  if (!visible || texto === null) return null;

  const Icono = estilo.icono;

  return (
    <div
      className={`px-4 md:px-8 pt-4 ${
        estilo.fija ? "sticky top-16 z-[9] bg-surface pb-4" : ""
      }`}
    >
      <div
        role={intensidad === "bloqueo" ? "alert" : "status"}
        className={`flex flex-col gap-3 rounded-xl border px-4 py-3 sm:flex-row sm:items-center ${estilo.caja}`}
      >
        <Icono className="w-5 h-5 shrink-0" aria-hidden="true" />

        <div className="flex-1 text-sm">
          <p className="font-medium">{texto}</p>
          {!esDueño && (
            <p className="mt-0.5 text-xs opacity-90">
              Avisale al dueño del hotel: es el único que puede activarla.
            </p>
          )}
        </div>

        {esDueño && (
          <Link
            href="/suscripcion"
            className={`self-start sm:self-auto shrink-0 inline-flex items-center border transition-colors ${estilo.boton}`}
          >
            {textoDelBoton(intensidad)}
          </Link>
        )}

        {estilo.cerrable && (
          <button
            type="button"
            onClick={cerrar}
            className="self-start sm:self-auto shrink-0 p-1 rounded-lg hover:bg-black/5 transition-colors"
            aria-label="Cerrar aviso"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}

function textoDelBoton(intensidad: Intensidad): string {
  // Con el cobro rebotado la suscripción SIGUE activa: lo que falló es el medio
  // de pago. Decirle "activar" al dueño lo manda a buscar algo que ya tiene.
  if (intensidad === "atencion") return "Revisar el medio de pago";
  return "Activar suscripción";
}

/*
 * sessionStorage y no localStorage: cerrar el aviso vale para el rato que la
 * persona está trabajando, no para siempre. Mañana la prueba tiene un día menos
 * y conviene que lo vuelva a ver.
 *
 * Los try/catch no son adorno: en modo privado o con las cookies de sitio
 * bloqueadas, el solo hecho de tocar sessionStorage tira. Sin ellos, el panel
 * entero se cae por un cartel que se podía no mostrar.
 */
function leerCerrado(): string | null {
  try {
    return sessionStorage.getItem(CLAVE_CERRADO);
  } catch {
    return null;
  }
}

function guardarCerrado(mensaje: string): void {
  try {
    sessionStorage.setItem(CLAVE_CERRADO, mensaje);
  } catch {
    // Que no se recuerde entre pantallas es molesto; que se rompa el panel, no.
  }
}
