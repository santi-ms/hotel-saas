import { eq } from "drizzle-orm";
import { db, withTenant } from "@/db";
import { hoteles } from "@/db/schema";
import { rutaPublica } from "@/lib/api";
import { verificarCron } from "@/lib/cron";
import { barrerHotel } from "../../checkout-automatico/_lib";

/*
 * Cron diario: cierra las reservas cuya salida ya venció, hotel por hotel.
 *
 * Es el reemplazo del POST /checkout-automatico del original, que no tenía nada
 * de automático: había que llamarlo a mano. En Vercel no hay proceso vivo donde
 * colgar un scheduler, así que el barrido es una entrada de vercel.json y esta
 * ruta es la que Vercel invoca (con GET y con el header Authorization).
 *
 * POR QUÉ ACÁ SE USA `db` Y NO EL `tx` DE rutaProtegida
 *
 * El cron no tiene sesión, así que no hay hotelId con el cual abrir el tenant:
 * tiene que recorrer TODOS los hoteles. La lista sale con el handle sin filtrar
 * (`hoteles` está deliberadamente fuera de RLS, ver drizzle/siempre/aislamiento.sql) y el
 * barrido de cada hotel corre adentro de su propio withTenant() — obligatorio,
 * porque escribe y las policies bloquean cualquier UPDATE sin tenant fijado.
 * Es la única excepción legítima a la regla de no importar `db` en una ruta.
 *
 * UN HOTEL QUE FALLA NO SE LLEVA PUESTO AL CRON. Cada hotel es su propia
 * transacción: si una falla, se revierte esa sola y las demás siguen. El
 * original hacía un único commit al final y sin rollback en el except.
 */

// El barrido de muchos hoteles no entra en los 10 s del default de Vercel.
export const maxDuration = 60;

type DetalleHotel = {
  hotel_id: string;
  slug: string;
  liberadas: number;
  hora_corte?: string;
  truncado?: boolean;
  error?: string;
};

export const GET = rutaPublica(async (req) => {
  verificarCron(req);

  const activos = await db
    .select({
      id: hoteles.id,
      slug: hoteles.slug,
      zonaHoraria: hoteles.zonaHoraria,
      horaCheckout: hoteles.horaCheckout,
    })
    .from(hoteles)
    .where(eq(hoteles.activo, true));

  // Un solo instante para toda la corrida: así todas las reservas barridas
  // comparten el checkoutRealizadoEn y el historial de un día se agrupa solo.
  const ahora = new Date();

  const detalle: DetalleHotel[] = [];
  let procesadas = 0;
  let fallados = 0;

  for (const hotel of activos) {
    try {
      const resumen = await withTenant(hotel.id, (tx) =>
        barrerHotel(tx, hotel, ahora),
      );

      procesadas += resumen.total_habitaciones_liberadas;

      detalle.push({
        hotel_id: hotel.id,
        slug: hotel.slug,
        liberadas: resumen.total_habitaciones_liberadas,
        hora_corte: resumen.hora_corte,
        // true ⇒ había más de las que entran en una corrida; la próxima sigue.
        truncado: resumen.truncado,
      });
    } catch (error) {
      fallados++;
      console.error(`Checkout automático falló en el hotel ${hotel.slug}:`, error);
      detalle.push({
        hotel_id: hotel.id,
        slug: hotel.slug,
        liberadas: 0,
        error: "El barrido de este hotel falló y se revirtió",
      });
    }
  }

  return {
    ok: true,
    ejecutado_en: ahora.toISOString(),
    hoteles: activos.length,
    hoteles_con_error: fallados,
    reservas_cerradas: procesadas,
    detalle,
  };
});
