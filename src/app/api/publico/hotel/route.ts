import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { withTenant, type TenantDb } from "@/db";
import { reservas, type Hotel } from "@/db/schema";
import { rutaPublica } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import { ipDe, registrarIntento } from "@/lib/rate-limit";
import {
  resolverHotelPorSlug,
  slugDeLaPeticion,
} from "@/app/api/reservas/_lib/tenant";

/*
 * GET /api/publico/hotel?hotel=<slug>[&confirmacion=<código>]
 *
 * POR QUÉ EXISTE
 * La página de reservas (/h/<slug>/reservar) tenía dos agujeros que ningún
 * endpoint público tapaba:
 *
 *   1. No podía decir DE QUÉ HOTEL es. El huésped llega por un link de
 *      Instagram y lo primero que necesita saber es que está en el lugar
 *      correcto. GET /api/publico/disponibilidad devuelve habitaciones, nunca
 *      el nombre.
 *   2. La respuesta de POST /api/reservas/web trae cuánto hay que señar pero no
 *      A DÓNDE transferirlo: el alias, el CVU y el titular viven en `hoteles` y
 *      no los expone nadie. Sin eso, la pantalla de confirmación termina en
 *      "alguien te va a llamar", que es exactamente el teléfono que esta página
 *      viene a evitar.
 *
 * LO MÍNIMO, Y NADA MÁS
 * De la fila `hoteles` salen cinco cosas: nombre, moneda, si recibe mascotas
 * y —condicionado— los tres datos de cobro. No salen el id, el plan, la zona horaria, el número de
 * WhatsApp, el porcentaje de seña ni el recargo por mascota. La moneda entra
 * porque los precios de disponibilidad son números pelados: sin ella un hotel
 * brasileño mostraría reales formateados como pesos.
 *
 * POR QUÉ LOS DATOS DE COBRO VAN DETRÁS DEL CÓDIGO DE CONFIRMACIÓN
 * El alias y el CVU no son secretos —el hotel se los pasa a cualquiera que
 * reserve— pero publicarlos por slug los vuelve cosechables: con la lista de
 * slugs, un tercero se arma una tabla de "hotel ⇒ CVU" y monta la estafa
 * clásica de mandarle al huésped otro destino de transferencia. Así que solo se
 * devuelven a quien puede probar que reservó, presentando el código que salió
 * del POST. Sin código o con uno que no existe, `pago` viene null y la página
 * cae en "el hotel se va a comunicar".
 *
 * El código tiene 2^40 combinaciones (ver generarCodigoConfirmacion) y la
 * búsqueda corre adentro de withTenant, así que RLS ya limita el SELECT a las
 * reservas de ESTE hotel: un código válido de otro hotel no sirve acá.
 *
 * SIN CORS a diferencia de /api/publico/disponibilidad: a ese lo llama el sitio
 * institucional del hotel desde otro dominio, a este lo llama nuestra propia
 * página. No hay motivo para habilitarle a un tercero leer datos de cobro desde
 * el navegador de un visitante.
 */

// Una consulta por llamada, y la página la hace dos veces por reserva (al
// abrir y al confirmar). 60 cada 10 minutos le sobra a un huésped y le corta
// el barrido a quien quiera recorrer slugs.
const LIMITE = { maxIntentos: 60, ventanaMinutos: 10 };

/*
 * Forma del código, no validez: quién decide si existe es la base. Alcanza con
 * frenar el ruido (URLs de 4 KB, inyecciones de texto) antes de la consulta.
 */
const Codigo = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{6,24}$/);

export const dynamic = "force-dynamic";

export const GET = rutaPublica(async (req) => {
  const url = new URL(req.url);

  // Antes de resolver el slug, igual que en disponibilidad: si no, un bucle
  // con slugs inventados nos hace una consulta por request sin tocar el
  // contador nunca.
  await registrarIntento(`hotel-publico:ip:${ipDe(req)}`, LIMITE);

  const hotelId = await resolverHotelPorSlug(slugDeLaPeticion(url, {}));

  const pedido = url.searchParams.get("confirmacion");
  const codigo = pedido ? Codigo.safeParse(pedido) : null;

  return withTenant(hotelId, async (tx) => {
    const hotel = await configHotel(tx, hotelId);

    const acredita = codigo?.success && (await existeReserva(tx, codigo.data));

    const pago = acredita ? datosDeCobro(hotel) : null;

    /*
     * El WhatsApp del hotel, detrás del mismo código que los datos de cobro.
     *
     * La pantalla le dice al huésped "escribile al hotel" en varios lugares, y
     * el más caro es el que le pide que frene ANTES de transferir porque lo que
     * se le asignó no coincide con lo que eligió. Sin un canal, ese aviso lo
     * deja buscando el teléfono en Google.
     *
     * Va detrás del código por la misma razón que el CVU: publicarlo por slug
     * pelado lo vuelve cosechable. Quien tiene un código de confirmación ya es
     * alguien que reservó.
     */
    const contacto = acredita
      ? hotel.whatsappNumero?.trim() || null
      : null;

    return NextResponse.json(
      // aceptaMascotas sale siempre, sin código: es lo que decide si la página
      // le ofrece al huésped la casilla "Viajo con mascota" en el paso 1.
      {
        nombre: hotel.nombre,
        moneda: hotel.moneda,
        aceptaMascotas: hotel.aceptaMascotas,
        pago,
        contacto,
      },
      // Los datos de cobro no pueden quedar en ninguna cache intermedia, y el
      // nombre tampoco vale el riesgo de servirse cruzado entre slugs.
      { headers: { "Cache-Control": "no-store" } },
    );
  });
});

/* ─────────── AUXILIARES ─────────── */

/** RLS ya acota a este hotel, así que el código solo puede ser de acá. */
async function existeReserva(tx: TenantDb, codigo: string): Promise<boolean> {
  const [fila] = await tx
    .select({ id: reservas.id })
    .from(reservas)
    .where(eq(reservas.codigoConfirmacion, codigo))
    .limit(1);

  return fila !== undefined;
}

/**
 * Los tres campos de transferencia, o null si el hotel no los cargó.
 *
 * Sin alias ni CVU no hay destino posible: devolver `{alias: null, cbu_cvu:
 * null, titular: "Juan Pérez"}` haría que la página pinte una caja de "pagá
 * acá" vacía, que es peor que no mostrarla.
 */
function datosDeCobro(hotel: Hotel) {
  const alias = hotel.pagoAlias?.trim() || null;
  const cbuCvu = hotel.pagoCbuCvu?.trim() || null;

  if (!alias && !cbuCvu) return null;

  return {
    alias,
    cbu_cvu: cbuCvu,
    titular: hotel.pagoTitular?.trim() || null,
  };
}
