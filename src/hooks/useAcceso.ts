"use client";

import { useEffect, useMemo, useState } from "react";
import { useSesion } from "@/hooks/useSesion";
import { suscribirSoloLectura } from "@/lib/cliente-api";
import type { EstadoSuscripcion } from "@/lib/suscripcion";

/*
 * Qué puede hacer este hotel, del lado del navegador.
 *
 * El bloqueo REAL es del servidor: rutaProtegida() responde 402 a cualquier
 * escritura cuando la suscripción no da. Esto es la copia amable de esa
 * decisión, para que la recepción se entere antes de tipear media reserva y no
 * chocándose contra un error.
 *
 * Por eso mismo nunca es al revés: si acá algo sale mal —la sesión todavía no
 * llegó, el servidor no mandó `acceso`, el JSON vino raro— se deja escribir. Un
 * hotel que paga no puede quedar bloqueado por un dato que no nos llegó; lo peor
 * que puede pasar por equivocarse para este lado es un 402 del servidor, que ya
 * está redactado para que se entienda.
 *
 * Ojo con lo que este gancho NO hace: no esconde pantallas. Un hotel suspendido
 * entra igual, ve sus reservas del día, busca un huésped e imprime. Lo único que
 * se recorta es lo que escribe.
 */

export type AccesoPanel = {
  /** Falso SOLO cuando sabemos que el servidor va a rechazar la escritura. */
  puedeEscribir: boolean;
  /** null mientras no sepamos: no es lo mismo que "activa". */
  estado: EstadoSuscripcion | null;
  /** Texto ya redactado por el servidor, listo para mostrar. */
  aviso: string | null;
  /** Cuándo se termina lo que tiene (prueba o gracia). */
  venceEn: Date | null;
  /** Todavía no llegó la sesión. */
  cargando: boolean;
  /**
   * Va acá y no en un useSesion() aparte a propósito: quien muestra el aviso
   * necesita el rol en la misma decisión —al dueño se le ofrece pagar, al
   * empleado se le dice a quién avisarle— y pedirlo dos veces es una forma
   * barata de que las dos mitades se contradigan por un render.
   */
  esDueño: boolean;
};

export function useAcceso(): AccesoPanel {
  const { cargando, sesion, esDueño } = useSesion();

  /*
   * Un 402 que ya volvió del servidor es la palabra final: manda sobre lo que
   * dijo la sesión al montar. Pasa cuando la pantalla queda abierta el día
   * entero —en recepción es lo normal— y la prueba se vence a media mañana.
   * Desde el primer rechazo el panel se pone al día solo, sin recargar.
   *
   * No hay camino de vuelta acá adentro y está bien: quien paga vuelve de Mercado
   * Pago por una navegación entera, que trae la sesión de nuevo.
   */
  const [bloqueoDelServidor, setBloqueoDelServidor] = useState<string | null>(null);

  useEffect(
    () => suscribirSoloLectura((aviso) => setBloqueoDelServidor(aviso.mensaje)),
    [],
  );

  const acceso = sesion?.acceso ?? null;

  return useMemo<AccesoPanel>(() => {
    if (bloqueoDelServidor !== null) {
      return {
        puedeEscribir: false,
        estado: acceso?.estado ?? null,
        aviso: bloqueoDelServidor,
        venceEn: aFecha(acceso?.venceEn),
        cargando,
        esDueño,
      };
    }

    /*
     * Mientras carga, y también si el servidor no mandó `acceso` (bundle nuevo
     * contra un deploy viejo, o al revés), se asume que puede escribir. Al revés
     * se le parpadearía un panel bloqueado a alguien que pagó, y encima por un
     * dato que todavía no tenemos.
     */
    if (cargando || acceso === null) {
      return {
        puedeEscribir: true,
        estado: null,
        aviso: null,
        venceEn: null,
        cargando,
        esDueño,
      };
    }

    return {
      puedeEscribir: acceso.puedeEscribir,
      estado: acceso.estado,
      aviso: acceso.aviso,
      venceEn: aFecha(acceso.venceEn),
      cargando,
      esDueño,
    };
  }, [acceso, bloqueoDelServidor, cargando, esDueño]);
}

/** `venceEn` viaja como texto ISO: en el servidor es un Date y JSON no los tiene. */
function aFecha(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const fecha = new Date(iso);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}
