import { inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { habitaciones } from "@/db/schema";
import { rutaProtegida, ErrorApi } from "@/lib/api";
import { HabitacionSembrada } from "../esquemas";

/*
 * Siembra masiva de habitaciones. Reemplaza al POST /setup-habitaciones.
 *
 * El original era el peor endpoint del dominio: público, sin token, con las 15
 * habitaciones del Complejo Santino escritas en el código y con un except que
 * devolvía HTTP 200 + str(e) crudo. O sea, cualquiera con la URL podía
 * reescribir la tarifa del hotel y después cotizar barato.
 *
 * Acá: solo el dueño, el inventario viene en el body (esto es un SaaS, cada
 * hotel tiene el suyo) y los errores son errores HTTP de verdad — manejarError
 * los traduce y el detalle va al log, no al cliente.
 *
 * Idempotente igual que el original, pero con un upsert real por
 * (hotelId, numero) en vez de select-then-insert, que tenía carrera con dos
 * llamadas simultáneas.
 *
 * Semántica: lo que mandás se pisa, lo que omitís se conserva. El original
 * tampoco tocaba precioMinimo/precioMaximo al reparar una habitación existente.
 */

const Lista = z
  .array(HabitacionSembrada)
  .min(1, "Mandá al menos una habitación")
  .max(200, "Máximo 200 habitaciones por llamada");

// Se acepta el array pelado o envuelto en { habitaciones: [...] }. Va con
// preprocess y no con union para que los errores de validación sigan indicando
// el índice y el campo exactos del item que está mal.
const Cuerpo = z.preprocess(
  (v) =>
    v !== null && typeof v === "object" && !Array.isArray(v) && "habitaciones" in v
      ? (v as { habitaciones: unknown }).habitaciones
      : v,
  Lista,
);

export const POST = rutaProtegida(
  async ({ req, sesion, tx }) => {
    const entrada = Cuerpo.parse(await req.json());

    // Sin esto, dos items con el mismo número hacen que el ON CONFLICT toque la
    // misma fila dos veces en la misma sentencia y Postgres aborta con un error
    // que no le dice nada al operador.
    const numeros = entrada.map((h) => h.numero);
    const repetidos = [
      ...new Set(numeros.filter((n, i) => numeros.indexOf(n) !== i)),
    ];
    if (repetidos.length > 0) {
      throw new ErrorApi(
        `Hay números de habitación repetidos en el envío: ${repetidos.join(", ")}`,
        422,
      );
    }

    const existentes = await tx
      .select()
      .from(habitaciones)
      .where(inArray(habitaciones.numero, numeros));

    const porNumero = new Map(existentes.map((h) => [h.numero, h]));

    const creadas: number[] = [];
    const actualizadas: number[] = [];
    const intactas: number[] = [];
    const rangosInvertidos: number[] = [];

    for (const h of entrada) {
      const actual = porNumero.get(h.numero);

      if (!actual) {
        creadas.push(h.numero);
        continue;
      }

      /*
       * El .refine() del Zod solo ve lo que vino en el body, y acá lo omitido
       * se conserva. O sea que un item que trae precioMaximo pero no
       * precioMinimo puede dejar la fila con máximo < mínimo, y con el rango
       * dado vuelta calcularPrecioDinamico devuelve un precio que BAJA cuando
       * el hotel se llena. Se valida contra el estado que va a quedar.
       */
      const minFinal = h.precioMinimo ?? actual.precioMinimo;
      const maxFinal = h.precioMaximo ?? actual.precioMaximo;
      if (minFinal !== null && maxFinal !== null && maxFinal < minFinal) {
        rangosInvertidos.push(h.numero);
      }

      // La descripción cuenta como cambio. En el original se pisaba siempre
      // pero no marcaba la habitación como actualizada, así que el contador
      // `intactas` mentía sobre filas que sí se habían modificado.
      const cambia =
        h.tipo !== actual.tipo ||
        h.capacidad !== actual.capacidad ||
        (h.precio !== undefined && h.precio !== actual.precio) ||
        (h.precioMinimo !== undefined &&
          h.precioMinimo !== actual.precioMinimo) ||
        (h.precioMaximo !== undefined &&
          h.precioMaximo !== actual.precioMaximo) ||
        (h.descripcion !== undefined && h.descripcion !== actual.descripcion);

      (cambia ? actualizadas : intactas).push(h.numero);
    }

    if (rangosInvertidos.length > 0) {
      throw new ErrorApi(
        `Estas habitaciones quedarían con el precio máximo por debajo del ` +
          `mínimo al combinarse con lo que ya está guardado: ` +
          `${rangosInvertidos.join(", ")}. Mandá precioMinimo y precioMaximo ` +
          `juntos.`,
        422,
      );
    }

    // Un solo INSERT para todo, adentro de la transacción de withTenant: o
    // entra el inventario completo o no entra nada, como el commit único del
    // original. `coalesce(excluded.X, habitaciones.X)` es lo que hace que un
    // campo omitido conserve el valor que ya tenía la fila.
    await tx
      .insert(habitaciones)
      .values(entrada.map((h) => ({ ...h, hotelId: sesion.hotelId })))
      .onConflictDoUpdate({
        target: [habitaciones.hotelId, habitaciones.numero],
        set: {
          tipo: sql`excluded.tipo`,
          capacidad: sql`excluded.capacidad`,
          precio: sql`coalesce(excluded.precio, ${habitaciones.precio})`,
          precioMinimo: sql`coalesce(excluded.precio_minimo, ${habitaciones.precioMinimo})`,
          precioMaximo: sql`coalesce(excluded.precio_maximo, ${habitaciones.precioMaximo})`,
          descripcion: sql`coalesce(excluded.descripcion, ${habitaciones.descripcion})`,
        },
      });

    return {
      success: true,
      mensaje:
        `${entrada.length} habitaciones procesadas: ${creadas.length} creadas, ` +
        `${actualizadas.length} actualizadas, ${intactas.length} sin cambios`,
      resumen: {
        creadas: creadas.length,
        actualizadas: actualizadas.length,
        intactas: intactas.length,
        total: entrada.length,
      },
      detalle: { creadas, actualizadas, intactas },
    };
  },
  { soloDueño: true },
);
