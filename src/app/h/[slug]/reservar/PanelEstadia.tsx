"use client";

import { fechaCorta, nochesEntre, type Busqueda, type OpcionTipo, type ReservaConfirmada } from "./contrato";
import { monto } from "./pasos";

/*
 * "Tu estadía": la columna izquierda en escritorio.
 *
 * Es el mostrador. Lo que el huésped va eligiendo queda escrito acá, paso a
 * paso, con un "Cambiar" al lado de cada cosa: fechas, huéspedes, habitación,
 * total. Mientras elige, siempre sabe dónde está y cuánto va; cuando confirma,
 * el panel muestra lo que el hotel tiene anotado (número de habitación
 * incluido) y deja de ofrecer cambios.
 *
 * Lo que todavía no eligió se dice con palabras ("Elegí una de la lista"), no
 * con un guion: un renglón vacío en un resumen se lee como "falta algo" sin
 * decir qué.
 *
 * Sólo en lg y más: en celular no entra, y su lugar lo ocupa el Resumen
 * compacto de cada paso (pasos.tsx).
 */

const ROTULO = "rotulo";
const FILA = "py-4 border-b border-[var(--linea)] flex flex-col gap-1";
const VALOR = "text-[15px] font-semibold text-[var(--tinta)]";
const DETALLE = "text-[13px]";
const PENDIENTE = "text-[15px]";

export function PanelEstadia({
  paso,
  busqueda,
  opcion,
  reserva,
  moneda,
  onCambiarFechas,
  onCambiarHabitacion,
}: {
  paso: "fechas" | "habitacion" | "datos" | "listo";
  busqueda: Busqueda;
  opcion: OpcionTipo | null;
  reserva: ReservaConfirmada | null;
  moneda: string | null;
  onCambiarFechas: () => void;
  onCambiarHabitacion: () => void;
}) {
  const listo = paso === "listo" && reserva !== null;

  const checkin = listo ? reserva.checkin : busqueda.checkin;
  const checkout = listo ? reserva.checkout : busqueda.checkout;
  const noches = listo ? reserva.noches : nochesEntre(checkin, checkout);
  const huespedes = listo ? reserva.huespedes : Number(busqueda.huespedes) || 1;
  const mascota = listo ? reserva.mascota : busqueda.mascota;
  const hayFechas = noches > 0;

  const intro = listo
    ? "Así quedó. Es lo que el hotel tiene anotado."
    : "Lo que elegís va quedando acá. Podés cambiarlo hasta confirmar.";

  return (
    <aside className="hidden lg:flex flex-col gap-6 sticky top-10">
      <div>
        <p className={ROTULO} style={{ color: "var(--tinta-suave)" }}>
          Tu estadía
        </p>
        <p className="text-[15px] leading-[1.5] mt-1.5" style={{ color: "var(--tinta-media)" }}>
          {intro}
        </p>
      </div>

      <dl className="border-t border-[var(--linea-fuerte)]">
        {/* Fechas */}
        <div className={`${FILA} flex-row items-start justify-between gap-3`}>
          <div className="flex flex-col gap-1 min-w-0">
            <dt className={ROTULO} style={{ color: "var(--tinta-suave)" }}>
              Fechas
            </dt>
            {hayFechas ? (
              <>
                <dd className={VALOR}>
                  {fechaCorta(checkin)} → {fechaCorta(checkout)}
                </dd>
                <dd className={DETALLE} style={{ color: "var(--tinta-media)" }}>
                  {noches} {noches === 1 ? "noche" : "noches"}
                </dd>
              </>
            ) : (
              <dd className={PENDIENTE} style={{ color: "var(--tinta-suave)" }}>
                Elegí las fechas
              </dd>
            )}
          </div>
          {!listo && paso !== "fechas" ? <Cambiar onClick={onCambiarFechas} /> : null}
        </div>

        {/* Huéspedes */}
        <div className={FILA}>
          <dt className={ROTULO} style={{ color: "var(--tinta-suave)" }}>
            Huéspedes
          </dt>
          <dd className={VALOR}>
            {huespedes} {huespedes === 1 ? "persona" : "personas"}
            {mascota ? " · con mascota" : ""}
          </dd>
        </div>

        {/* Habitación */}
        <div className={`${FILA} flex-row items-start justify-between gap-3`}>
          <div className="flex flex-col gap-1 min-w-0">
            <dt className={ROTULO} style={{ color: "var(--tinta-suave)" }}>
              Habitación
            </dt>
            {listo ? (
              <>
                <dd className={VALOR}>
                  N° {reserva.habitacion_asignada.numero} · {reserva.habitacion_asignada.tipo}
                </dd>
                <dd className={DETALLE} style={{ color: "var(--tinta-media)" }}>
                  {monto(reserva.precio_por_noche, moneda)} por noche
                </dd>
              </>
            ) : opcion ? (
              <>
                <dd className={VALOR}>{opcion.tipo}</dd>
                <dd className={DETALLE} style={{ color: "var(--tinta-media)" }}>
                  {monto(opcion.precioPorNoche, moneda)} por noche
                </dd>
              </>
            ) : (
              <dd className={PENDIENTE} style={{ color: "var(--tinta-suave)" }}>
                {paso === "habitacion" ? "Elegí una de la lista" : "Todavía no elegiste"}
              </dd>
            )}
          </div>
          {!listo && paso === "datos" ? <Cambiar onClick={onCambiarHabitacion} /> : null}
        </div>

        {/* Total */}
        <div className="py-4 flex items-baseline justify-between gap-3">
          <dt className={ROTULO} style={{ color: "var(--tinta-suave)" }}>
            Total
          </dt>
          {listo ? (
            <dd className="text-xl font-extrabold tracking-[-0.02em]" style={{ color: "var(--tinta-ambar)" }}>
              {monto(reserva.precio_total, moneda)}
            </dd>
          ) : opcion ? (
            <dd className="text-xl font-extrabold tracking-[-0.02em]" style={{ color: "var(--tinta-ambar)" }}>
              {monto(opcion.total, moneda)}
            </dd>
          ) : (
            <dd className={PENDIENTE} style={{ color: "var(--tinta-suave)" }}>
              —
            </dd>
          )}
        </div>
      </dl>

      <p className="text-[13px] leading-[1.5]" style={{ color: "var(--tinta-suave)" }}>
        {listo
          ? "Guardá tu código: es con lo que el hotel encuentra tu reserva."
          : paso === "habitacion"
            ? "El hotel te asigna una habitación de la categoría que elijas y te dice cuál en la confirmación."
            : "La reserva queda tomada al confirmar. La seña se coordina después, con el hotel."}
      </p>
    </aside>
  );
}

function Cambiar({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-[13px] font-semibold shrink-0 mt-0.5"
      style={{ color: "var(--tinta-turquesa)" }}
    >
      Cambiar
    </button>
  );
}
