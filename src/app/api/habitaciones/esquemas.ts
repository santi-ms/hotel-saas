import { z } from "zod";

/*
 * Validación de habitaciones, en un solo lugar.
 *
 * En el original todas las puertas de entrada compartían un único modelo
 * pydantic (HabitacionEntrada, hotel.py:790), así que POST y PUT aceptaban
 * exactamente lo mismo. El port lo estaba duplicando, que es peor: dos
 * formularios validando distinto según por dónde entrás.
 *
 * El POST de ../route.ts todavía tiene su copia propia e idéntica. Conviene
 * migrarlo a este módulo, pero ese archivo no es mío en este port.
 */

const MENSAJE_RANGO = {
  message: "El precio máximo no puede ser menor al mínimo",
  path: ["precioMaximo"],
};

function rangoCoherente(h: {
  precioMinimo?: number | null;
  precioMaximo?: number | null;
}): boolean {
  return (
    h.precioMinimo == null ||
    h.precioMaximo == null ||
    h.precioMaximo >= h.precioMinimo
  );
}

/**
 * Cuerpo del PUT: reemplazo TOTAL de la habitación.
 *
 * Lo que no mandes se guarda en NULL — igual que el original, que asignaba los
 * siete campos sin condición. Si el frontend necesita edición parcial, eso es
 * un PATCH nuevo, no este endpoint.
 *
 * `capacidad` es obligatoria a propósito: en el original tenía default 2, así
 * que un payload sin capacidad dejaba la habitación de 7 personas en 2 y la
 * hacía desaparecer de las búsquedas de disponibilidad (que filtran por
 * capacidad >= huéspedes). Acá omitirla es un 422 y no una degradación muda.
 */
export const HabitacionEditada = z
  .object({
    numero: z.number().int().positive(),
    tipo: z.string().trim().min(1).max(50),
    capacidad: z.number().int().positive().max(20),
    precio: z.number().nonnegative().nullable().default(null),
    precioMinimo: z.number().nonnegative().nullable().default(null),
    precioMaximo: z.number().nonnegative().nullable().default(null),
    descripcion: z.string().trim().max(500).nullable().default(null),
  })
  .refine(rangoCoherente, MENSAJE_RANGO);

/**
 * Item de la siembra (POST /habitaciones/sembrar).
 *
 * Acá los opcionales NO son nullable: la semántica es "lo que mandás se pisa,
 * lo que omitís se conserva". Es una herramienta de bootstrap y de arreglo
 * masivo; que borre precios por omisión sería una bomba.
 */
export const HabitacionSembrada = z
  .object({
    numero: z.number().int().positive(),
    tipo: z.string().trim().min(1).max(50),
    capacidad: z.number().int().positive().max(20),
    precio: z.number().nonnegative().optional(),
    precioMinimo: z.number().nonnegative().optional(),
    precioMaximo: z.number().nonnegative().optional(),
    descripcion: z.string().trim().max(500).optional(),
  })
  .refine(rangoCoherente, MENSAJE_RANGO);
