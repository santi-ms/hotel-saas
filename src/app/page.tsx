import type { Metadata } from "next";
import { DIAS_PRUEBA } from "@/lib/plan";
import { EncabezadoLanding } from "@/components/landing/EncabezadoLanding";
import { Apertura } from "@/components/landing/Apertura";
import { Muestrario } from "@/components/landing/Muestrario";
import { Pantallas } from "@/components/landing/Pantallas";
import { Indice } from "@/components/landing/Indice";
import { Alta } from "@/components/landing/Alta";
import { PreciosLanding } from "@/components/landing/PreciosLanding";
import { PreguntasFrecuentes } from "@/components/landing/PreguntasFrecuentes";
import { CTAFinal } from "@/components/landing/CTAFinal";
import { PieLanding } from "@/components/landing/PieLanding";
import { MARCA } from "@/lib/marca";
/*
 * Landing pública. Reemplaza el `redirect("/login")` que había acá: hasta
 * ahora quien llegaba al dominio sin sesión caía directo en un formulario de
 * un sistema del que no sabía nada. No había ningún camino entre "me pasaron
 * el link" y "pago" — este archivo es ese camino.
 *
 * src/proxy.ts trata "/" como pública y, junto con /terminos y /privacidad,
 * NO redirige a quien ya tiene sesión: un dueño logueado que entra al dominio
 * ve esta misma página (puede volver a su panel por /login, que sí lo manda
 * directo).
 *
 * Server component sin estado propio. Los pedazos con "use client" son el
 * menú de mobile de EncabezadoLanding y los dos efectos atados al scroll:
 * Muestrario (las filas que se deslizan) y Apilado (las tarjetas de
 * Pantallas). Ninguno de los dos carga una librería de animación: son un
 * listener de scroll pasivo y un requestAnimationFrame cada uno.
 */

export const metadata: Metadata = {
  title: `${MARCA} — Reservas, restobar y stock para tu hotel`,
  // "10 a 30 habitaciones" es el tamaño del hotel, no los días de prueba: son
  // dos treintas distintos y por eso el segundo sale de la constante.
  description:
    "Sistema de gestión para alojamientos de 10 a 30 habitaciones: reservas, " +
    "restobar, stock, gastos, precios dinámicos y chatbot de WhatsApp. " +
    `Probalo ${DIAS_PRUEBA} días gratis, sin tarjeta.`,
};

export default function Inicio() {
  return (
    <div className="landing min-h-screen">
      <EncabezadoLanding />
      <main>
        <Apertura />
        <Muestrario />
        <Pantallas />
        <Indice />
        <Alta />
        <PreciosLanding />
        <PreguntasFrecuentes />
        <CTAFinal />
      </main>
      <PieLanding />
    </div>
  );
}
