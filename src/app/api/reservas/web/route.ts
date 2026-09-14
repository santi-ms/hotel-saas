import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { withTenant, type TenantDb } from "@/db";
import { clientes, habitaciones, reservas } from "@/db/schema";
import { rutaPublica, ErrorApi } from "@/lib/api";
import { registrarCambioReserva } from "@/lib/auditoria";
import { buscarDisponibilidad } from "@/lib/disponibilidad";
import { hoyEn, nochesEntre } from "@/lib/fechas";
import { configHotel } from "@/lib/hotel";
import { ipDe, registrarIntento } from "@/lib/rate-limit";
import {
  cantidad,
  fechaCalendaria,
  generarCodigoConfirmacion,
  leerBody,
  monto,
} from "../_lib/comun";
import { seleccionarMejorHabitacion } from "../_lib/seleccion";
import { resolverHotelPorSlug, slugDeLaPeticion } from "../_lib/tenant";

/*
 * Formulario de reservas del sitio web (era POST /reservas-web). PÚBLICO: no
 * hay sesión ni token, así que es la superficie de ataque del sistema.
 *
 * TENANT
 * Al no haber sesión, el hotel no se puede deducir: viene como slug en la URL
 * (?hotel=<slug>) o en el body. Se resuelve a mano y recién después se abre
 * withTenant() con ese hotelId, así que todo lo que se lee y escribe adentro ya
 * está aislado por RLS. Ver src/app/api/reservas/_lib/tenant.ts.
 *
 * LO QUE NO SE PORTA DEL ORIGINAL
 *
 *   - Sin rate limit: cualquiera podía llenar el hotel de reservas falsas y
 *     bloquear el inventario. Acá se limita por IP y por teléfono.
 *   - Confiaba en `montoSeña` mandado por el cliente: se podía reservar con una
 *     seña de 1 peso. Ahora la seña la calcula el servidor y el campo de
 *     entrada se ignora (se sigue aceptando para no romper al formulario).
 *   - Buscaba al cliente con `celular = phone OR nombre = nombre_completo`:
 *     dos personas que se llaman igual quedaban pegadas al mismo cliente y la
 *     reserva se le cargaba al equivocado, con el teléfono del otro. Ahora se
 *     busca solo por teléfono normalizado.
 *   - Inventaba dni = "WEB-" + últimos 8 del teléfono. El DNI ahora es nullable
 *     y el canal queda registrado en `clientes.origen`.
 *   - Devolvía str(e) al público ante cualquier error, filtrando estructura de
 *     la base. Los errores no previstos los toma manejarError (500 genérico).
 *   - El recargo por mascota (7000) y el porcentaje de seña (0.5) estaban
 *     escritos en el código: salen de la configuración del hotel.
 *
 * LO QUE SÍ SE MANTIENE: la falta de disponibilidad responde HTTP 200 con
 * success:false. Es feo, pero es el contrato que consume el sitio: pasarlo a
 * 409 obliga a tocar el frontend público.
 */

const LIMITE = { maxIntentos: 8, ventanaMinutos: 60 };

const ReservaWeb = z.object({
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().min(1).max(60),
  email: z.string().trim().toLowerCase().email("Email inválido"),
  phone: z
    .string()
    .trim()
    .min(6)
    .max(40)
    .refine((p) => p.replace(/\D/g, "").length >= 6, "Teléfono inválido"),
  checkin: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Formato esperado YYYY-MM-DD"),
  checkout: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Formato esperado YYYY-MM-DD"),
  roomType: z.string().trim().max(50).nullish(),
  guests: cantidad,
  requests: z.string().trim().max(1000).nullish(),
  pet: z.boolean().default(false),
  tipoPago: z.string().trim().min(1).max(40).default("transferencia"),
  // Se acepta y se IGNORA: la seña la calcula el servidor.
  montoSeña: monto.nullish(),
});

export const POST = rutaPublica(async (req) => {
  const body = await leerBody(req);
  const datos = ReservaWeb.parse(body);

  const hotelId = await resolverHotelPorSlug(
    slugDeLaPeticion(new URL(req.url), body),
  );

  await registrarIntento(`reserva-web:ip:${ipDe(req)}`, LIMITE);
  await registrarIntento(
    `reserva-web:tel:${hotelId}:${datos.phone.replace(/\D/g, "")}`,
    LIMITE,
  );

  return withTenant(hotelId, async (tx) => {
    const hotel = await configHotel(tx, hotelId);
    const { zonaHoraria } = hotel;

    const checkin = fechaCalendaria(datos.checkin, zonaHoraria, "checkin");
    const checkout = fechaCalendaria(datos.checkout, zonaHoraria, "checkout");

    if (checkout <= checkin) {
      throw new ErrorApi(
        "La fecha de salida tiene que ser posterior a la de entrada",
        400,
      );
    }

    /*
     * Nada de reservar para ayer.
     *
     * Este endpoint es PÚBLICO y sin sesión: la validación del formulario no
     * cuenta como defensa, porque cualquiera puede pegarle directo. Sin esto se
     * podían crear reservas con fecha pasada, que además de no tener sentido
     * ensucian la ocupación y los reportes del hotel.
     *
     * Se compara contra HOY EN LA ZONA DEL HOTEL, no en la del servidor: en
     * Vercel el servidor corre en UTC, así que a las 22:00 de Argentina ya es
     * el día siguiente para él, y una reserva legítima para hoy se rechazaría.
     * Las dos son cadenas YYYY-MM-DD, que ordenan igual alfabética que
     * cronológicamente.
     *
     * El día de hoy SÍ se acepta: alguien reservando a las 11 de la noche para
     * esa misma noche es justamente el caso que este canal viene a resolver.
     */
    if (datos.checkin < hoyEn(zonaHoraria)) {
      throw new ErrorApi(
        "La fecha de entrada ya pasó. Elegí una fecha de hoy en adelante.",
        400,
      );
    }

    /*
     * El original comparaba roomType contra las constantes "Estándar" y
     * "Confort" escritas en el código; cualquier otro valor se ignoraba en
     * silencio y el huésped podía terminar en una categoría que no pidió. Acá
     * el tipo se valida contra los que ESTE hotel tiene cargados: si existe se
     * respeta, y si no existe (dedo, categoría vieja) se ignora, igual que
     * antes.
     */
    const tipoPreferido = await resolverTipo(tx, datos.roomType);

    const { disponibles } = await buscarDisponibilidad(tx, {
      checkin,
      checkout,
      huespedes: datos.guests,
      tipoPreferido,
    });

    const elegida = seleccionarMejorHabitacion(
      disponibles,
      datos.guests,
      tipoPreferido,
    );

    if (!elegida) {
      // HTTP 200 a propósito: el sitio discrimina por el campo `success`.
      return {
        success: false,
        error:
          `No hay habitaciones disponibles para ${datos.guests} huéspedes ` +
          `del ${datos.checkin} al ${datos.checkout}`,
        alternativas: "Por favor selecciona otras fechas o contacta al hotel",
      };
    }

    const nombreCompleto = `${datos.firstName} ${datos.lastName}`;
    const clienteId = await resolverCliente(tx, hotelId, {
      nombre: nombreCompleto,
      celular: datos.phone,
      email: datos.email,
    });

    // La casilla no se muestra si el hotel no recibe mascotas, pero el POST
    // lo puede mandar cualquiera: la regla vive acá, no en la pantalla.
    if (datos.pet && !hotel.aceptaMascotas) {
      throw new ErrorApi("Este alojamiento no recibe mascotas.", 422);
    }

    const noches = nochesEntre(checkin, checkout);
    const precioPorNoche = elegida.precio;

    // El original cobraba la mascota una vez por estadía y el bot por noche.
    // La columna del hotel se llama extraMascotaPorNoche y es por noche: es lo
    // que el huésped espera y lo que ya hacía el otro canal.
    const extraMascota = datos.pet ? hotel.extraMascotaPorNoche * noches : 0;
    const precioTotal = precioPorNoche * noches + extraMascota;

    // Calculada en el servidor, sin mirar lo que mandó el navegador.
    const sena = Math.round(precioTotal * hotel.porcentajeSena);

    const estadoPago =
      datos.tipoPago === "transferencia"
        ? "Seña Pendiente"
        : "Pendiente - Reserva Web";

    // "CS{id:08d}" dependía de un id entero. Con UUID el código se genera y se
    // PERSISTE: es lo que el huésped tiene en pantalla y en el mail.
    const codigo = generarCodigoConfirmacion();

    const [creada] = await tx
      .insert(reservas)
      .values({
        hotelId,
        clienteId,
        habitacionId: elegida.id,
        fechaCheckin: checkin,
        fechaCheckout: checkout,
        sena,
        totalEstadia: precioTotal,
        formaPago: estadoPago,
        nombreHuesped: nombreCompleto,
        origen: "web",
        observaciones: datos.requests ?? null,
        mascota: datos.pet,
        cantidadPersonas: datos.guests,
        codigoConfirmacion: codigo,
      })
      .returning({ id: reservas.id });

    // usuarioId null y origen "web": del otro lado no hay nadie del hotel, hay
    // un navegador. Sin el origen, esta reserva y la del bot serían las dos
    // "sin usuario" y no habría cómo distinguirlas.
    await registrarCambioReserva(tx, {
      hotelId,
      reservaId: creada.id,
      accion: "creada",
      usuarioId: null,
      origen: "web",
    });

    return {
      success: true,
      mensaje: "Reserva confirmada y habitación asignada automáticamente",
      confirmacion: codigo,
      habitacion_asignada: {
        numero: elegida.numero,
        tipo: elegida.tipo,
        capacidad: elegida.capacidad,
      },
      precio_total: precioTotal,
      precio_por_noche: precioPorNoche,
      seña_requerida: sena,
      estado_pago: estadoPago,
      noches,
      checkin: datos.checkin,
      checkout: datos.checkout,
      huespedes: datos.guests,
      cliente: nombreCompleto,
      reserva_id: creada.id,
      cliente_id: clienteId,
      mascota: datos.pet,
      tipo_pago: datos.tipoPago,
    };
  });
});

/* ─────────── AUXILIARES ─────────── */

/** El tipo pedido, solo si el hotel lo tiene cargado. Si no, null. */
async function resolverTipo(
  tx: TenantDb,
  pedido?: string | null,
): Promise<string | null> {
  if (!pedido?.trim()) return null;

  const [fila] = await tx
    .select({ tipo: habitaciones.tipo })
    .from(habitaciones)
    .where(sql`lower(${habitaciones.tipo}) = lower(${pedido.trim()})`)
    .limit(1);

  return fila?.tipo ?? null;
}

/**
 * Cliente por teléfono normalizado (solo dígitos), que es el único dato de
 * contacto verificable que deja el huésped web.
 */
async function resolverCliente(
  tx: TenantDb,
  hotelId: string,
  datos: { nombre: string; celular: string; email: string },
): Promise<string> {
  const digitos = datos.celular.replace(/\D/g, "");

  const [existente] = await tx
    .select({ id: clientes.id, email: clientes.email })
    .from(clientes)
    .where(sql`regexp_replace(${clientes.celular}, '[^0-9]', '', 'g') = ${digitos}`)
    .limit(1);

  if (existente) {
    // Se reutiliza sin pisarle nada, como el original. Lo único que se completa
    // es el mail cuando falta: es dato nuevo, no reemplaza nada.
    if (!existente.email) {
      await tx
        .update(clientes)
        .set({ email: datos.email })
        .where(eq(clientes.id, existente.id));
    }
    return existente.id;
  }

  const [creado] = await tx
    .insert(clientes)
    .values({
      hotelId,
      nombre: datos.nombre,
      dni: null,
      celular: datos.celular,
      email: datos.email,
      origen: "web",
    })
    .returning({ id: clientes.id });

  return creado.id;
}
