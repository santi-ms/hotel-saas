import { Suspense } from "react";
import type { Metadata } from "next";
import { Reservar } from "./Reservar";

/*
 * /h/<slug>/reservar — la página pública de reservas de cada hotel.
 *
 * src/proxy.ts deja pasar todo el prefijo /h/ sin sesión (PREFIJOS_PUBLICOS) y
 * tampoco redirige al panel a quien sí la tenga: el dueño puede abrir el link
 * de su propia página para ver cómo la ve un huésped.
 *
 * Este archivo es apenas la puerta. El flujo entero es de cliente —tiene
 * estado, cuatro pasos y dos llamadas a la API— y vive en Reservar.tsx.
 *
 * POR QUÉ EL TÍTULO NO DICE EL NOMBRE DEL HOTEL ACÁ
 * Para ponerlo en la metadata habría que resolver el slug contra la base desde
 * el server component, y eso significa importar `db` en una página. El nombre
 * llega igual por GET /api/publico/hotel y la pantalla lo escribe en
 * document.title apenas lo tiene. Lo que se pierde con eso es la vista previa
 * del link cuando el hotel lo pega en Instagram o WhatsApp: ahí conviene
 * generateMetadata (ver `pendientes`).
 */

export const metadata: Metadata = {
  title: "Reservar tu estadía",
  description:
    "Consultá disponibilidad y reservá tu habitación en línea, a cualquier hora.",
};

// El slug es un segmento dinámico y la disponibilidad cambia con cada reserva:
// esta página no se puede prerenderizar ni cachear. Además habilita a que el
// flujo lea ?paso= con useSearchParams sin frenar el build.
export const dynamic = "force-dynamic";

export default async function PaginaReservar({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  return (
    <Suspense fallback={<div className="min-h-screen bg-surface" />}>
      {/*
       * `key` con el slug: si alguna vez se navega de /h/a/reservar a
       * /h/b/reservar sin recargar, React reusaría la MISMA instancia —mismo
       * tipo, misma posición— y el flujo se quedaría con la disponibilidad, la
       * categoría elegida y los precios del hotel anterior mientras la cabecera
       * ya dice el nombre del nuevo. Hoy no hay ningún link que cruce hoteles,
       * pero el aislamiento no puede depender de que nadie agregue uno.
       */}
      <Reservar key={slug} slug={slug} />
    </Suspense>
  );
}
