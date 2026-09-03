import { z } from "zod";
import { rutaProtegida, ErrorApi } from "@/lib/api";
import { buscarDisponibilidad } from "@/lib/disponibilidad";

const Consulta = z.object({
  checkin: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Formato esperado YYYY-MM-DD"),
  checkout: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Formato esperado YYYY-MM-DD"),
  huespedes: z.coerce.number().int().positive().max(20),
  tipo: z.string().trim().min(1).max(50).nullable().optional(),
});

export const GET = rutaProtegida(async ({ req, tx }) => {
  const url = new URL(req.url);

  const datos = Consulta.parse({
    checkin: url.searchParams.get("checkin"),
    checkout: url.searchParams.get("checkout"),
    huespedes: url.searchParams.get("huespedes"),
    tipo: url.searchParams.get("tipo"),
  });

  const checkin = new Date(`${datos.checkin}T00:00:00Z`);
  const checkout = new Date(`${datos.checkout}T00:00:00Z`);

  // El original no validaba esto y aceptaba rangos invertidos, que después
  // producían reservas de duración negativa.
  if (checkout <= checkin) {
    throw new ErrorApi("El checkout tiene que ser posterior al checkin", 422);
  }

  return buscarDisponibilidad(tx, {
    checkin,
    checkout,
    huespedes: datos.huespedes,
    tipoPreferido: datos.tipo ?? null,
  });
});
