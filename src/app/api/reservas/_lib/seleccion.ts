import type { HabitacionDisponible } from "@/lib/disponibilidad";

/*
 * Elección automática de habitación para la reserva web.
 *
 * Portado de seleccionar_mejor_habitacion() (hotel.py:2802). El lugar natural
 * sería src/lib/disponibilidad.ts, junto a buscarDisponibilidad(), pero eso es
 * un archivo compartido: queda acá y pedido en `necesitaCompartido`.
 */

/**
 * La mejor de las disponibles: capacidad más ajustada, a igualdad la más
 * barata, a igualdad la de número más bajo.
 *
 * `tipoPreferido` filtra SOLO si después del filtro queda algo. Es del
 * original y es deliberado: es preferible darle al huésped otra categoría que
 * decirle que no hay lugar. El original además comparaba el tipo contra las
 * constantes "Estándar" y "Confort" escritas en el código — eso acá no puede
 * ser, cada hotel nombra sus categorías como quiere, así que se compara contra
 * los tipos que el hotel tenga cargados.
 */
export function seleccionarMejorHabitacion(
  disponibles: HabitacionDisponible[],
  huespedes: number,
  tipoPreferido?: string | null,
): HabitacionDisponible | null {
  if (disponibles.length === 0) return null;

  let candidatas = disponibles;

  if (tipoPreferido) {
    const delTipo = disponibles.filter(
      (h) => h.tipo.toLowerCase() === tipoPreferido.trim().toLowerCase(),
    );
    if (delTipo.length > 0) candidatas = delTipo;
  }

  // Penalidad de 100 cuando la capacidad no alcanza, para que esas queden
  // últimas. buscarDisponibilidad ya filtra por capacidad, así que hoy no se
  // usa; se mantiene porque la función es reutilizable con otras listas.
  const puntaje = (h: HabitacionDisponible): [number, number, number] => {
    const sobra = h.capacidad - huespedes;
    return [sobra < 0 ? 100 : sobra, h.precio, h.numero];
  };

  return candidatas.reduce((mejor, actual) => {
    const [a1, a2, a3] = puntaje(actual);
    const [m1, m2, m3] = puntaje(mejor);
    if (a1 !== m1) return a1 < m1 ? actual : mejor;
    if (a2 !== m2) return a2 < m2 ? actual : mejor;
    return a3 < m3 ? actual : mejor;
  });
}
