import { and, eq, gte, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { withTenant, type TenantDb } from "@/db";
import { habitaciones } from "@/db/schema";
import { rutaPublica, ErrorApi } from "@/lib/api";
import {
  buscarDisponibilidad,
  type HabitacionDisponible,
} from "@/lib/disponibilidad";
import { configHotel } from "@/lib/hotel";
import { ipDe, registrarIntento } from "@/lib/rate-limit";
import { fechaCalendaria } from "@/app/api/reservas/_lib/comun";
import { seleccionarMejorHabitacion } from "@/app/api/reservas/_lib/seleccion";
import {
  resolverHotelPorSlug,
  slugDeLaPeticion,
} from "@/app/api/reservas/_lib/tenant";

/*
 * GET /api/publico/disponibilidad — era GET /verificar-disponibilidad
 * (hotel.py:2677-2800).
 *
 * QUIÉN LO LLAMA: el SITIO WEB INSTITUCIONAL del hotel, no el panel. Es el
 * buscador de "¿tienen lugar del X al Y para N personas?" que ve el huésped
 * antes de reservar. No lleva token y nunca lo llevó. Casi se pierde en el
 * inventario del port porque en el original está definido en el medio del
 * archivo y hace de endpoint y de helper de POST /reservas-web a la vez.
 *
 * TENANT
 * Sin sesión no hay forma de deducir el hotel, así que viene como ?hotel=<slug>
 * (o ?slug=). Se resuelve a hotelId y recién ahí se abre withTenant(), de modo
 * que todo lo que se lee adentro ya está aislado por RLS. Mismo camino que
 * POST /api/reservas/web.
 *
 * POR QUÉ IMPORTA DE reservas/_lib EN VEZ DE COPIAR
 * `seleccionarMejorHabitacion` decide la `recomendacion` que este endpoint le
 * muestra al huésped, y es la MISMA función con la que POST /api/reservas/web
 * elige la habitación que después le asigna. Si fueran dos copias, un día una
 * de las dos cambia y el sitio recomienda la 12 pero la reserva sale con la 7.
 * Igual con `fechaCalendaria`: las dos puntas tienen que interpretar
 * "2025-03-15" como la misma medianoche.
 *
 * CONTRATO
 * La forma del JSON es la del original y no se toca: el sitio la lee tal cual.
 * Eso incluye responder HTTP 200 con `disponible: false` cuando las fechas no
 * parsean o algo revienta, en vez de un 4xx — el sitio discrimina por el campo
 * `disponible`, no por el status. Lo único que NO se reproduce es meter el
 * str(e) de la excepción en `error`: eso filtraba la estructura de la base al
 * público.
 *
 * LO QUE SE AGREGA
 *   - Rate limit por IP: es un endpoint público, sin auth, que hace 5 consultas
 *     por llamada. Sin límite es un amplificador gratis.
 *   - CORS explícito: el sitio institucional está en otro dominio. El original
 *     lo resolvía con CORSMiddleware global (hotel.py:46) y una lista de
 *     orígenes por variable de entorno; acá va header por header. Se permite
 *     cualquier origen porque la respuesta es pública y de solo lectura, y sin
 *     credenciales — es MENOS permisivo que el allow_credentials=True del
 *     original.
 *   - Se sacaron los ~15 print() por request y el bloque "debug" de la
 *     respuesta, que le exponía el inventario completo del hotel (las
 *     capacidades de TODAS las habitaciones) a cualquiera que pasara por ahí.
 */

// Cada consulta son 5 queries. 60 cada 10 minutos alcanza de sobra para un
// huésped probando fechas y corta el scrapeo del inventario.
const LIMITE = { maxIntentos: 60, ventanaMinutos: 10 };

const CORS = {
  "Access-Control-Allow-Origin": "*",
  // La disponibilidad cambia con cada reserva: que no la cachee nadie.
  "Cache-Control": "no-store",
  Vary: "Origin",
} as const;

export const dynamic = "force-dynamic";

const Consulta = z.object({
  checkin: z.string().trim().min(1, "Falta el parámetro checkin"),
  checkout: z.string().trim().min(1, "Falta el parámetro checkout"),
  huespedes: z
    .string()
    .trim()
    .min(1, "Falta el parámetro huespedes")
    .transform((v) => Number(v))
    .refine(
      (n) => Number.isInteger(n) && n > 0 && n <= 30,
      "huespedes tiene que ser un entero entre 1 y 30",
    ),
  tipoPreferido: z.string().trim().max(50).optional(),
});

export const GET = rutaPublica(async (req) => {
  const url = new URL(req.url);

  /*
   * FASE 1 — límite y tenant. Estos SÍ salen con su status real (429 / 400 /
   * 404) y no como `disponible: false`. Un slug mal configurado o un hotel dado
   * de baja no es "no hay lugar": si se devolviera 200 el sitio mostraría "sin
   * disponibilidad" para siempre y nadie se enteraría de que está roto.
   *
   * El límite va ANTES de resolver el slug, no después: si no, cualquiera con
   * un bucle y slugs inventados nos hace una consulta a la base por request sin
   * tocar nunca el contador.
   */
  let hotelId: string;
  try {
    await registrarIntento(`disponibilidad:ip:${ipDe(req)}`, LIMITE);
    hotelId = await resolverHotelPorSlug(slugDeLaPeticion(url, {}));
  } catch (error) {
    if (error instanceof ErrorApi) {
      return responder(sobreDeError(error.message), error.status);
    }
    // Si se cayó la base ni siquiera llegamos a saber de qué hotel se habla.
    // Igual tiene que salir con CORS: sin los headers el navegador le tapa al
    // sitio hasta el cuerpo del error y el huésped ve una pantalla en blanco.
    console.error("Error resolviendo el hotel en disponibilidad pública:", error);
    return responder(sobreDeError("Error al verificar disponibilidad"));
  }

  /*
   * FASE 2 — de acá en adelante todo error viaja en el sobre con HTTP 200,
   * que es lo que hacía el original: su `except Exception` envolvía el
   * strptime, las consultas y el armado de la respuesta por igual.
   */
  try {
    const consulta = Consulta.safeParse({
      checkin: url.searchParams.get("checkin") ?? "",
      checkout: url.searchParams.get("checkout") ?? "",
      huespedes: url.searchParams.get("huespedes") ?? "",
      tipoPreferido: tipoPedido(url),
    });

    if (!consulta.success) {
      return responder(
        sobreDeError(consulta.error.issues.map((i) => i.message).join("; ")),
      );
    }

    const datos = consulta.data;

    return await withTenant(hotelId, async (tx) => {
      const { zonaHoraria } = await configHotel(tx, hotelId);

      // El original hacía strptime + tzinfo=-03:00 fijo. Acá la medianoche es
      // la del hotel, que puede no estar en Argentina.
      const checkin = fechaCalendaria(datos.checkin, zonaHoraria, "checkin");
      const checkout = fechaCalendaria(datos.checkout, zonaHoraria, "checkout");

      // Corregido: el original no validaba el rango. Con checkout <= checkin la
      // condición de solapamiento no matchea nunca, así que TODAS las
      // habitaciones salían libres y el sitio prometía lugar que no existía.
      if (checkout <= checkin) {
        throw new ErrorApi(
          "La fecha de salida tiene que ser posterior a la de entrada",
        );
      }

      const tipoPreferido = await resolverTipo(tx, datos.tipoPreferido);

      const [{ adecuadas }] = await tx
        .select({ adecuadas: sql<number>`count(*)::int` })
        .from(habitaciones)
        .where(filtroAdecuadas(datos.huespedes, tipoPreferido));

      const { disponibles, porTipo } = await buscarDisponibilidad(tx, {
        checkin,
        checkout,
        huespedes: datos.huespedes,
        tipoPreferido,
      });

      const mejor = seleccionarMejorHabitacion(
        disponibles,
        datos.huespedes,
        tipoPreferido,
      );

      return responder({
        disponible: disponibles.length > 0,
        habitaciones_libres: disponibles.length,
        total_habitaciones_adecuadas: adecuadas,
        // Se devuelven los strings tal como vinieron, igual que el original:
        // el sitio los usa para repintar el formulario.
        fechas: { checkin: datos.checkin, checkout: datos.checkout },
        huespedes: datos.huespedes,
        habitaciones_disponibles: disponibles.map(serializar),
        disponibles_por_tipo: Object.fromEntries(
          Object.entries(porTipo).map(([tipo, hs]) => [
            tipo,
            hs.map(serializar),
          ]),
        ),
        recomendacion: mejor
          ? {
              habitacion_recomendada: serializar(mejor),
              razon:
                `Mejor opción para ${datos.huespedes} huéspedes: ` +
                `capacidad ${mejor.capacidad}, precio $${formatearMonto(mejor.precio)}`,
            }
          : null,
      });
    });
  } catch (error) {
    if (error instanceof ErrorApi) {
      return responder(sobreDeError(error.message));
    }
    // Un error no previsto se registra completo pero al público le llega un
    // texto fijo. El original devolvía str(e) y con eso se leía el esquema.
    console.error("Error en disponibilidad pública:", error);
    return responder(sobreDeError("Error al verificar disponibilidad"));
  }
});

/**
 * Preflight. Un GET sin headers propios no lo dispara, pero alcanza con que el
 * sitio mande un Content-Type o un header de tracking para que el navegador
 * pregunte primero.
 */
export function OPTIONS(): NextResponse {
  return new NextResponse(null, {
    status: 204,
    headers: {
      ...CORS,
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
    },
  });
}

/* ─────────── AUXILIARES ─────────── */

function responder(cuerpo: unknown, status = 200): NextResponse {
  return NextResponse.json(cuerpo, { status, headers: CORS });
}

/**
 * El sobre EXACTO que devolvía el original ante cualquier excepción. Cuatro
 * claves, ni una más: el sitio hace `if (!data.disponible) mostrarError(...)`.
 */
function sobreDeError(error: string) {
  return {
    disponible: false,
    error,
    habitaciones_libres: 0,
    habitaciones_disponibles: [],
  };
}

/**
 * El original lo llamaba `tipo_preferido`. Se acepta también `tipo`, que es
 * como lo manda el buscador del panel, para que el sitio no tenga que saber
 * cuál de los dos endpoints está pegando.
 */
function tipoPedido(url: URL): string | undefined {
  const crudo = (
    url.searchParams.get("tipo_preferido") ??
    url.searchParams.get("tipo") ??
    ""
  ).trim();

  return crudo || undefined;
}

function filtroAdecuadas(huespedes: number, tipoPreferido: string | null) {
  const porCapacidad = gte(habitaciones.capacidad, huespedes);
  return tipoPreferido
    ? and(porCapacidad, eq(habitaciones.tipo, tipoPreferido))
    : porCapacidad;
}

/**
 * El tipo pedido, resuelto contra las categorías que ESTE hotel tiene cargadas.
 *
 * El original comparaba `h.tipo == tipo_preferido` con igualdad exacta contra
 * "Estándar" / "Confort" escritas en el código, así que un "estandar" sin tilde
 * ni mayúscula devolvía "no hay lugar" con el hotel vacío. Acá se busca sin
 * distinguir mayúsculas y se usa el nombre real de la categoría.
 *
 * Si el hotel no tiene esa categoría se devuelve el texto pedido tal cual, que
 * no va a matchear nada: pedir una categoría inexistente sigue dando cero
 * disponibles, igual que antes. Filtrar por lo que el huésped pidió y decirle
 * que no hay es mejor que ignorarle el filtro y ofrecerle otra cosa.
 */
async function resolverTipo(
  tx: TenantDb,
  pedido?: string,
): Promise<string | null> {
  if (!pedido) return null;

  const [fila] = await tx
    .select({ tipo: habitaciones.tipo })
    .from(habitaciones)
    .where(sql`lower(${habitaciones.tipo}) = lower(${pedido})`)
    .limit(1);

  return fila?.tipo ?? pedido;
}

/**
 * Las claves van en snake_case porque son las que lee el sitio. `id` pasó de
 * entero a UUID: es el único cambio de forma inevitable.
 *
 * NO SE PUBLICAN precio_minimo NI precio_maximo, aunque HabitacionDisponible
 * los traiga. Este endpoint es anónimo y sin token: publicar el rango de
 * precios dinámicos le regala a cualquiera (competencia incluida) el piso al
 * que el hotel está dispuesto a vender, y además abre un canal de inferencia
 * —con `precio`, `precio_minimo` y `precio_maximo` se despeja la ocupación del
 * hotel para cualquier rango de fechas, porque
 * precio = min + (max - min) × (1 - disponibilidad)—. Es la misma razón por la
 * que se sacó el bloque `debug`. El huésped necesita el precio que va a pagar,
 * que es `precio`; el rango es información interna y vive en el panel
 * (GET /api/habitaciones), detrás de sesión.
 *
 * Si el sitio institucional resultara estar mostrando el rango, la vuelta atrás
 * son estas dos líneas — pero conviene mostrarlo desde el panel, no desde acá.
 */
function serializar(h: HabitacionDisponible) {
  return {
    id: h.id,
    numero: h.numero,
    tipo: h.tipo,
    capacidad: h.capacidad,
    precio: h.precio,
    precio_fijo: h.precioFijo,
    descripcion: h.descripcion,
  };
}

/** Separador de miles, como el f"{precio:,}" de Python que arma la razón. */
function formatearMonto(precio: number): string {
  return precio.toLocaleString("en-US");
}
