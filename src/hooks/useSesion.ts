"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/cliente-api";
import type { EstadoSuscripcion } from "@/lib/suscripcion";

/*
 * Reemplaza a hooks/useAuth.js del original.
 *
 * Aquel decodificaba el JWT en el navegador para sacar el rol. Acá el token es
 * httpOnly y no se puede leer desde JS — a propósito — así que se le pregunta a
 * GET /api/auth/sesion, que además devuelve la config del hotel (nombre,
 * moneda, zona horaria) que las pantallas necesitan para formatear.
 */

/**
 * Lo que GET /api/auth/sesion devuelve en `acceso`.
 *
 * Es el `Acceso` de lib/suscripcion pasado por JSON, así que `venceEn` llega
 * como texto ISO y no como Date. Se lee con useAcceso(), que lo convierte.
 */
export type AccesoCliente = {
  estado: EstadoSuscripcion;
  puedeEscribir: boolean;
  aviso: string | null;
  venceEn: string | null;
};

export type SesionCliente = {
  usuario: { id: string; email: string; rol: "dueño" | "empleado" };
  hotel: {
    id: string;
    nombre: string;
    slug: string;
    /** La página pública de reservas, completa, lista para compartir. */
    urlReservas: string;
    moneda: string;
    zonaHoraria: string;
  };
  /*
   * Nullable a propósito, aunque el servidor siempre lo manda: durante un
   * deploy conviven el bundle nuevo y la respuesta vieja. Que falte tiene que
   * significar "no sabemos" y no "bloqueá", que es lo que hace useAcceso().
   */
  acceso: AccesoCliente | null;
};

type Estado =
  | { cargando: true; sesion: null }
  | { cargando: false; sesion: SesionCliente | null };

export function useSesion() {
  const router = useRouter();
  const [estado, setEstado] = useState<Estado>({ cargando: true, sesion: null });

  useEffect(() => {
    let vivo = true;
    api
      .get<SesionCliente>("/api/auth/sesion")
      .then((s) => vivo && setEstado({ cargando: false, sesion: s }))
      .catch(() => vivo && setEstado({ cargando: false, sesion: null }));
    return () => {
      vivo = false;
    };
  }, []);

  const cerrarSesion = useCallback(async () => {
    try {
      await api.post("/api/auth/logout");
    } finally {
      router.replace("/login");
    }
  }, [router]);

  return {
    cargando: estado.cargando,
    sesion: estado.sesion,
    usuario: estado.sesion?.usuario ?? null,
    hotel: estado.sesion?.hotel ?? null,
    esDueño: estado.sesion?.usuario.rol === "dueño",
    cerrarSesion,
  };
}
