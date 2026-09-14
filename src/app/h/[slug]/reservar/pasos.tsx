"use client";

import { useState, type ReactNode } from "react";
import {
  ArrowRight,
  Check,
  CircleAlert,
  Copy,
  Landmark,
  LoaderCircle,
  MessageCircle,
  Minus,
  PawPrint,
  Plus,
} from "lucide-react";
import { formatearMoneda, formatearMontoNeutro } from "@/lib/moneda";
import {
  fechaCorta,
  fechaLarga,
  nochesEntre,
  sumarDias,
  type Busqueda,
  type Cotizacion,
  type DatosHuesped,
  type DatosPago,
  type OpcionTipo,
  type ReservaConfirmada,
  type RespuestaDisponibilidad,
} from "./contrato";

/*
 * Las cuatro pantallas del flujo, más las piezas visuales que comparten.
 *
 * IDENTIDAD: LA DE LA LANDING, NO LA DEL PANEL. Esta página la mira un
 * huésped desde el celular, no la recepción desde su computadora, y tiene que
 * hablarle como el mostrador del hotel: Onest, fondo crema, tinta, turquesa
 * para la única acción de cada paso y ámbar para la plata, que es la misma
 * regla de la landing (ver .publico en globals.css). El azul y los grises del
 * panel quedaron atrás: eran del sistema, no del hotel.
 *
 * El diseño está en el canvas "Página de reservas de Noctel" (dirección
 * "Mostrador"); estos valores —radios, alturas, tamaños— son los de ahí.
 *
 * MOBILE PRIMERO: una columna, botones de ancho completo y alto de dedo, y
 * `text-base` (16px) en todos los inputs porque abajo de eso iOS hace zoom solo
 * al enfocarlos y deja la página corrida. En escritorio el resumen de la
 * estadía va en una columna aparte (PanelEstadia, en Reservar.tsx).
 */

/* ─────────── PIEZAS COMPARTIDAS ─────────── */

const CAMPO =
  "w-full bg-white border border-[var(--linea-fuerte)] rounded-xl px-4 h-12 " +
  "text-base text-[var(--tinta)] placeholder:text-[var(--tinta-suave)] " +
  "focus:outline-none focus:ring-2 focus:ring-[var(--turquesa)] focus:border-transparent";

const CAMPO_MULTILINEA = CAMPO.replace("h-12", "py-3");

const ETIQUETA = "block text-[13px] font-semibold text-[var(--tinta)] mb-2";
const AYUDA = "text-[13px] text-[var(--tinta-media)] mt-1.5";

const TARJETA = "bg-white rounded-2xl border border-[var(--linea-fuerte)]";

const TITULO_PASO =
  "text-[22px] lg:text-2xl font-bold tracking-[-0.02em] text-[var(--tinta)]";

const BOTON_PRIMARIO =
  "inline-flex items-center justify-center gap-2.5 h-[52px] px-6 rounded-xl " +
  "bg-[var(--tinta-turquesa)] hover:bg-[oklch(0.36_0.08_190)] text-white font-bold text-base " +
  "disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:bg-[var(--tinta-turquesa)]";

const BOTON_SECUNDARIO =
  "inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl " +
  "bg-white border border-[var(--linea-fuerte)] text-[var(--tinta)] text-sm font-semibold " +
  "hover:bg-[var(--gris)]";

/** Los importes van en ámbar: en toda la superficie pública, ámbar es plata. */
const PLATA = "text-[var(--tinta-ambar)]";

/*
 * Formatea un importe cuando la moneda puede no conocerse.
 *
 * `moneda` es null cuando el endpoint que trae la configuración del hotel falló
 * (429, corte de red). La página sigue andando a propósito —poder reservar
 * importa más que el símbolo— pero caer en pesos por defecto haría que un hotel
 * brasileño muestre sus reales como "$ 1.500", que es el número contra el cual
 * el huésped está por transferir. Sin símbolo es ambiguo; con el equivocado es
 * incorrecto.
 */
export function monto(valor: number | string | null | undefined, moneda: string | null) {
  return moneda ? formatearMoneda(valor, moneda) : formatearMontoNeutro(valor);
}

export function Cabecera({
  nombre,
  cargando,
}: {
  nombre: string | null;
  cargando: boolean;
}) {
  return (
    <header className="bg-white border-b border-[var(--linea)]">
      <div className="max-w-[1120px] mx-auto px-5 sm:px-8 py-4 flex items-center justify-between gap-6">
        <div className="min-w-0">
          <p className="rotulo" style={{ color: "var(--tinta-turquesa)" }}>
            Reservas online
          </p>
          {nombre ? (
            <h1 className="text-xl lg:text-[22px] font-bold tracking-[-0.02em] truncate mt-0.5">
              {nombre}
            </h1>
          ) : cargando ? (
            // Sin el nombre todavía: una barra en vez de un salto de la
            // maqueta cuando llega.
            <div className="h-6 w-44 rounded-lg animate-pulse mt-1" style={{ background: "var(--gris)" }} />
          ) : (
            // La consulta terminó y el nombre no llegó (429, corte de red). Un
            // esqueleto latiendo para siempre se lee como una página rota; un
            // título dice que se puede seguir, que es lo que importa.
            <h1 className="text-xl lg:text-[22px] font-bold tracking-[-0.02em] truncate mt-0.5">
              Reservá tu estadía
            </h1>
          )}
        </div>
        <p className="hidden md:block text-[13px] shrink-0" style={{ color: "var(--tinta-suave)" }}>
          Sin registro · sin tarjeta · confirmación al instante
        </p>
      </div>
    </header>
  );
}

const PASOS_VISIBLES = [
  { clave: "fechas", etiqueta: "Fechas" },
  { clave: "habitacion", etiqueta: "Habitación" },
  { clave: "datos", etiqueta: "Tus datos" },
] as const;

/*
 * Los tres pasos, numerados. En celular se ve el número de cada uno y la
 * etiqueta sólo del actual: los tres nombres no entran en 350px sin partirse,
 * y "Tus datos" partido en dos renglones era lo primero que se veía mal.
 */
export function Progreso({ paso }: { paso: string }) {
  const actual = PASOS_VISIBLES.findIndex((p) => p.clave === paso);
  if (actual < 0) return null;

  return (
    <ol className="flex items-center gap-2.5 sm:gap-3" aria-label="Pasos de la reserva">
      {PASOS_VISIBLES.map((p, i) => {
        const hecho = i < actual;
        const esActual = i === actual;
        const circulo = hecho || esActual
          ? "bg-[var(--tinta-turquesa)] text-white"
          : "border border-[var(--linea-fuerte)] text-[var(--tinta-suave)]";
        return (
          <li key={p.clave} className="contents">
            <div
              className="flex items-center gap-2.5"
              aria-current={esActual ? "step" : undefined}
            >
              <span
                className={`w-7 h-7 rounded-full grid place-items-center text-[13px] font-bold shrink-0 ${circulo}`}
              >
                {hecho ? <Check className="w-3.5 h-3.5" strokeWidth={3} aria-hidden="true" /> : i + 1}
              </span>
              <span
                className={`text-sm ${esActual ? "font-semibold text-[var(--tinta)]" : "hidden sm:inline font-medium text-[var(--tinta-suave)]"}`}
              >
                {p.etiqueta}
              </span>
            </div>
            {i < PASOS_VISIBLES.length - 1 ? (
              <div
                className="flex-1 sm:flex-none sm:w-10 h-px"
                style={{ background: hecho ? "var(--tinta-turquesa)" : "var(--linea-fuerte)" }}
                aria-hidden="true"
              />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

export function Aviso({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 text-sm rounded-xl px-4 py-3"
      style={{
        color: "var(--alerta)",
        background: "oklch(0.52 0.15 30 / 0.08)",
        border: "1px solid oklch(0.52 0.15 30 / 0.25)",
      }}
    >
      <CircleAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
      <p>{children}</p>
    </div>
  );
}

/**
 * El "qué estás reservando" que acompaña a los pasos 2 y 3 en celular. En
 * escritorio esa información vive en la columna de la izquierda
 * (PanelEstadia), así que esto va con `lg:hidden`.
 */
export function Resumen({
  busqueda,
  opcion,
  moneda,
  onCambiar,
}: {
  busqueda: Busqueda;
  /** La habitación elegida, en el paso 3. */
  opcion?: OpcionTipo | null;
  moneda?: string | null;
  onCambiar: () => void;
}) {
  const noches = nochesEntre(busqueda.checkin, busqueda.checkout);
  const huespedes = Number(busqueda.huespedes) || 1;

  return (
    <div className={`${TARJETA} lg:hidden px-4 py-3.5 flex items-center justify-between gap-3`}>
      <div className="min-w-0">
        <p className="text-[15px] font-semibold text-[var(--tinta)]">
          {opcion ? `${opcion.tipo} · ` : ""}
          {fechaCorta(busqueda.checkin)} → {fechaCorta(busqueda.checkout)}
        </p>
        <p className="text-[13px] mt-0.5" style={{ color: "var(--tinta-media)" }}>
          {noches} {noches === 1 ? "noche" : "noches"} ·{" "}
          {huespedes} {huespedes === 1 ? "huésped" : "huéspedes"}
          {busqueda.mascota ? " · con mascota" : ""}
          {opcion && moneda !== undefined ? (
            <>
              {" · "}
              <span className={`font-bold ${PLATA}`}>{monto(opcion.total, moneda ?? null)}</span>
            </>
          ) : null}
        </p>
      </div>
      <button
        type="button"
        onClick={onCambiar}
        className="text-[13px] font-semibold shrink-0"
        style={{ color: "var(--tinta-turquesa)" }}
      >
        Cambiar
      </button>
    </div>
  );
}

/* ─────────── PASO 1: FECHAS Y HUÉSPEDES ─────────── */

export function PasoFechas({
  busqueda,
  hoy,
  aceptaMascotas,
  onCambio,
  onBuscar,
  buscando,
  error,
}: {
  busqueda: Busqueda;
  /**
   * Si el hotel recibe mascotas. La casilla "Viajo con mascota" aparece sólo
   * cuando es true; con false, o mientras la configuración del hotel no llegó,
   * no se ofrece: ofrecer una opción que el hotel no acepta y rechazarla en
   * el último paso es peor que no ofrecerla.
   */
  aceptaMascotas: boolean;
  /**
   * Hoy en el reloj del huésped, o "" hasta que el componente montó.
   *
   * No se calcula acá con hoyISO() a propósito: este árbol también se renderiza
   * en el servidor, donde `new Date()` es UTC, y a las once de la noche en
   * Argentina el `min` del HTML saldría con el día siguiente y el del navegador
   * con el de hoy. Eso rompe la hidratación. Ver Reservar.tsx.
   */
  hoy: string;
  onCambio: (cambio: Partial<Busqueda>) => void;
  onBuscar: () => void;
  buscando: boolean;
  error: string | null;
}) {
  const noches = nochesEntre(busqueda.checkin, busqueda.checkout);
  const huespedes = Number(busqueda.huespedes) || 1;

  const cambiarHuespedes = (delta: number) => {
    const proximo = Math.min(30, Math.max(1, huespedes + delta));
    onCambio({ huespedes: String(proximo) });
  };

  /*
   * Mover la entrada arrastra la salida: sin esto, correr el check-in al día
   * después del check-out deja el formulario en un estado imposible y el
   * huésped tiene que darse cuenta solo de cuál de las dos fechas arreglar.
   */
  const cambiarCheckin = (valor: string) => {
    const cambio: Partial<Busqueda> = { checkin: valor };
    if (valor && busqueda.checkout && busqueda.checkout <= valor) {
      cambio.checkout = sumarDias(valor, 1);
    }
    onCambio(cambio);
  };

  const BOTON_MAS_MENOS =
    "w-12 h-12 shrink-0 grid place-items-center rounded-xl bg-white border border-[var(--linea-fuerte)] text-[var(--tinta)] hover:bg-[var(--gris)] disabled:opacity-40 disabled:hover:bg-white";

  return (
    <form
      className="space-y-7"
      onSubmit={(evento) => {
        evento.preventDefault();
        onBuscar();
      }}
    >
      <section className="space-y-4">
        <h2 className={TITULO_PASO}>¿Cuándo venís?</h2>
        <div className={`${TARJETA} p-5 sm:p-6 space-y-4`}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="checkin" className={ETIQUETA}>
                Entrada
              </label>
              {/* type=date nativo: en el celular abre el selector del sistema,
                  que el huésped ya sabe usar. */}
              <input
                id="checkin"
                type="date"
                className={CAMPO}
                value={busqueda.checkin}
                // Sin `hoy` todavía no hay piso que poner, y "" o "NaN-NaN-NaN"
                // sería un atributo inválido. La validación real igual no depende
                // de esto: validarBusqueda rechaza el pasado antes de consultar.
                min={hoy || undefined}
                onChange={(e) => cambiarCheckin(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="checkout" className={ETIQUETA}>
                Salida
              </label>
              <input
                id="checkout"
                type="date"
                className={CAMPO}
                value={busqueda.checkout}
                min={
                  busqueda.checkin
                    ? sumarDias(busqueda.checkin, 1)
                    : hoy
                      ? sumarDias(hoy, 1)
                      : undefined
                }
                onChange={(e) => onCambio({ checkout: e.target.value })}
              />
            </div>
          </div>
          <p className={AYUDA.replace("mt-1.5", "")}>
            {noches > 0
              ? `Te quedás ${noches} ${noches === 1 ? "noche" : "noches"}.`
              : busqueda.checkin || busqueda.checkout
                ? "La salida tiene que ser después de la entrada."
                : // Primer render, antes de que se precarguen las fechas. Sin
                  // este caso el HTML inicial abre con un reproche.
                  "Elegí las fechas de tu estadía."}
          </p>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className={TITULO_PASO}>¿Cuántos son?</h2>
        <div className={`${TARJETA} p-5 sm:p-6 space-y-4`}>
          <div>
            <label htmlFor="huespedes" className={ETIQUETA}>
              Huéspedes
            </label>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => cambiarHuespedes(-1)}
                disabled={huespedes <= 1}
                aria-label="Un huésped menos"
                className={BOTON_MAS_MENOS}
              >
                <Minus className="w-5 h-5" aria-hidden="true" />
              </button>
              <input
                id="huespedes"
                type="number"
                inputMode="numeric"
                min={1}
                max={30}
                className={`${CAMPO} text-center font-bold text-lg`}
                value={busqueda.huespedes}
                onChange={(e) => onCambio({ huespedes: e.target.value })}
              />
              <button
                type="button"
                onClick={() => cambiarHuespedes(1)}
                disabled={huespedes >= 30}
                aria-label="Un huésped más"
                className={BOTON_MAS_MENOS}
              >
                <Plus className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <p className={AYUDA}>Contá bebés y chicos: define qué habitación entra.</p>
          </div>

          {aceptaMascotas ? (
          <label
            className="flex items-center gap-3 cursor-pointer rounded-xl px-4 py-3.5 border border-[var(--linea-fuerte)]"
            style={{ background: "var(--crema)" }}
          >
            <input
              type="checkbox"
              className="w-5 h-5 accent-[var(--tinta-turquesa)]"
              checked={busqueda.mascota}
              onChange={(e) => onCambio({ mascota: e.target.checked })}
            />
            <PawPrint className="w-5 h-5" style={{ color: "var(--tinta-media)" }} aria-hidden="true" />
            <span className="text-[15px] font-medium text-[var(--tinta)]">
              Viajo con mascota
            </span>
          </label>
          ) : null}
        </div>
      </section>

      {error ? <Aviso>{error}</Aviso> : null}

      <button type="submit" className={`${BOTON_PRIMARIO} w-full`} disabled={buscando}>
        {buscando ? (
          <>
            <LoaderCircle className="w-5 h-5 animate-spin" aria-hidden="true" />
            Buscando...
          </>
        ) : (
          <>
            Ver habitaciones disponibles
            <ArrowRight className="w-5 h-5" aria-hidden="true" />
          </>
        )}
      </button>
    </form>
  );
}

/* ─────────── PASO 2: RESULTADOS ─────────── */

export function PasoResultados({
  busqueda,
  disponibilidad,
  opciones,
  moneda,
  onCambiarFechas,
  onElegir,
}: {
  busqueda: Busqueda;
  disponibilidad: RespuestaDisponibilidad;
  opciones: OpcionTipo[];
  moneda: string | null;
  onCambiarFechas: () => void;
  onElegir: (opcion: OpcionTipo) => void;
}) {
  const noches = nochesEntre(busqueda.checkin, busqueda.checkout);
  const huespedes = Number(busqueda.huespedes) || 1;

  return (
    <div className="space-y-5">
      <Resumen busqueda={busqueda} onCambiar={onCambiarFechas} />

      {opciones.length === 0 ? (
        <SinLugar
          disponibilidad={disponibilidad}
          huespedes={huespedes}
          onCambiarFechas={onCambiarFechas}
        />
      ) : (
        <>
          <h2 className={TITULO_PASO}>
            {opciones.length === 1
              ? "Queda esta opción para esas fechas"
              : `${opciones.length} opciones para esas fechas`}
          </h2>

          <ul className="space-y-4">
            {opciones.map((opcion) => (
              <li key={opcion.tipo}>
                <TarjetaOpcion
                  opcion={opcion}
                  noches={noches}
                  moneda={moneda}
                  conMascota={busqueda.mascota}
                  onElegir={() => onElegir(opcion)}
                />
              </li>
            ))}
          </ul>

          <p className="text-[13px] leading-relaxed lg:hidden" style={{ color: "var(--tinta-suave)" }}>
            El hotel te asigna una habitación de la categoría que elijas y te
            dice cuál en la confirmación.
          </p>
        </>
      )}
    </div>
  );
}

function TarjetaOpcion({
  opcion,
  noches,
  moneda,
  conMascota,
  onElegir,
}: {
  opcion: OpcionTipo;
  noches: number;
  moneda: string | null;
  conMascota: boolean;
  onElegir: () => void;
}) {
  // La recomendada lleva el botón lleno; las demás, el de borde. Es la única
  // jerarquía de la lista y alcanza: el huésped ve de un vistazo cuál le
  // sugerimos sin que las otras parezcan deshabilitadas.
  const boton = opcion.recomendada
    ? `${BOTON_PRIMARIO} h-11 px-[18px] text-[15px]`
    : `${BOTON_SECUNDARIO} px-[18px] text-[15px] font-bold`;

  return (
    <article className={`${TARJETA} p-5 sm:p-6 sm:grid sm:grid-cols-[minmax(0,1fr)_200px] sm:gap-6`}>
      <div className="min-w-0 space-y-2">
        <div className="flex items-center gap-2.5 flex-wrap">
          <h3 className="text-lg font-bold tracking-[-0.01em] text-[var(--tinta)]">{opcion.tipo}</h3>
          {opcion.recomendada ? (
            <span
              className="text-[11px] font-bold tracking-[0.06em] uppercase px-2 py-1 rounded-full"
              style={{ color: "var(--tinta-turquesa)", background: "oklch(0.72 0.11 190 / 0.14)" }}
            >
              La que mejor te queda
            </span>
          ) : null}
        </div>
        <p className="text-sm" style={{ color: "var(--tinta-media)" }}>
          Hasta {opcion.habitacion.capacidad}{" "}
          {opcion.habitacion.capacidad === 1 ? "persona" : "personas"} ·{" "}
          {opcion.libres} {opcion.libres === 1 ? "disponible" : "disponibles"}
        </p>
        {opcion.habitacion.descripcion ? (
          <p className="text-sm leading-[1.55]" style={{ color: "var(--tinta-media)" }}>
            {opcion.habitacion.descripcion}
          </p>
        ) : null}
        {conMascota ? (
          <p className="text-xs" style={{ color: "var(--tinta-suave)" }}>
            El recargo por mascota lo calcula el hotel y se suma en la confirmación.
          </p>
        ) : null}
      </div>

      <div
        className="mt-4 pt-4 border-t border-[var(--linea)] flex items-end justify-between gap-3 sm:mt-0 sm:pt-0 sm:border-t-0 sm:border-l sm:pl-6 sm:flex-col sm:items-end sm:justify-start"
      >
        <div className="sm:text-right">
          <p className={`text-2xl sm:text-[26px] font-extrabold tracking-[-0.02em] ${PLATA}`}>
            {monto(opcion.total, moneda)}
          </p>
          <p className="text-[13px] mt-0.5" style={{ color: "var(--tinta-media)" }}>
            {noches} {noches === 1 ? "noche" : "noches"} ·{" "}
            {monto(opcion.precioPorNoche, moneda)} por noche
          </p>
        </div>
        <button type="button" onClick={onElegir} className={`${boton} shrink-0 sm:mt-3`}>
          Elegir
          <ArrowRight className="w-[18px] h-[18px]" aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}

function SinLugar({
  disponibilidad,
  huespedes,
  onCambiarFechas,
}: {
  disponibilidad: RespuestaDisponibilidad;
  huespedes: number;
  onCambiarFechas: () => void;
}) {
  /*
   * `recomendacion` es texto que ya escribe el servidor y se muestra tal cual si
   * viene. Hoy llega null justo cuando no hay lugar —el endpoint la arma a
   * partir de la habitación elegida, y si no hay ninguna no hay razón que
   * contar—, así que en la práctica se cae al texto de abajo, que no inventa
   * ninguna política: dice lo que los propios números de la respuesta dicen.
   */
  const razonDelServidor = disponibilidad.recomendacion?.razon ?? null;

  const sinHabitacionesAptas = (disponibilidad.total_habitaciones_adecuadas ?? 0) === 0;

  return (
    <div className={`${TARJETA} p-6 sm:p-8`}>
      <h2 className={TITULO_PASO}>No hay lugar para esas fechas</h2>
      <p className="text-[15px] leading-relaxed mt-3" style={{ color: "var(--tinta-media)" }}>
        {razonDelServidor ??
          (sinHabitacionesAptas
            ? `Este hotel no tiene habitaciones para ${huespedes} ${
                huespedes === 1 ? "persona" : "personas"
              }. Probá con menos gente.`
            : "Todas las habitaciones que te sirven están ocupadas. Probá corriendo la entrada o la salida unos días.")}
      </p>
      <button type="button" onClick={onCambiarFechas} className={`${BOTON_PRIMARIO} w-full mt-6`}>
        Probar con otras fechas
      </button>
    </div>
  );
}

/* ─────────── PASO 3: DATOS DEL HUÉSPED ─────────── */

export function PasoDatos({
  busqueda,
  opcion,
  moneda,
  datos,
  onCambio,
  onConfirmar,
  onVolver,
  enviando,
  error,
}: {
  busqueda: Busqueda;
  opcion: OpcionTipo;
  moneda: string | null;
  datos: DatosHuesped;
  onCambio: (cambio: Partial<DatosHuesped>) => void;
  onConfirmar: () => void;
  onVolver: () => void;
  enviando: boolean;
  error: string | null;
}) {
  return (
    <form
      className="space-y-5"
      onSubmit={(evento) => {
        evento.preventDefault();
        onConfirmar();
      }}
    >
      <Resumen busqueda={busqueda} opcion={opcion} moneda={moneda} onCambiar={onVolver} />

      <section className="space-y-4">
        <h2 className={TITULO_PASO}>¿A nombre de quién?</h2>
        <div className={`${TARJETA} p-5 sm:p-6 space-y-5`}>
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <div>
              <label htmlFor="nombre" className={ETIQUETA}>
                Nombre
              </label>
              <input
                id="nombre"
                className={CAMPO}
                maxLength={60}
                autoComplete="given-name"
                value={datos.firstName}
                onChange={(e) => onCambio({ firstName: e.target.value })}
              />
            </div>
            <div>
              <label htmlFor="apellido" className={ETIQUETA}>
                Apellido
              </label>
              <input
                id="apellido"
                className={CAMPO}
                maxLength={60}
                autoComplete="family-name"
                value={datos.lastName}
                onChange={(e) => onCambio({ lastName: e.target.value })}
              />
            </div>
          </div>

          <div>
            <label htmlFor="email" className={ETIQUETA}>
              Email
            </label>
            <input
              id="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              className={CAMPO}
              maxLength={120}
              placeholder="tunombre@mail.com"
              value={datos.email}
              onChange={(e) => onCambio({ email: e.target.value })}
            />
          </div>

          <div>
            <label htmlFor="telefono" className={ETIQUETA}>
              Teléfono
            </label>
            <input
              id="telefono"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              className={CAMPO}
              maxLength={40}
              placeholder="11 5555 5555"
              value={datos.phone}
              onChange={(e) => onCambio({ phone: e.target.value })}
            />
            <p className={AYUDA}>Es por donde el hotel te va a escribir.</p>
          </div>

          <div>
            <label htmlFor="pedidos" className={ETIQUETA}>
              Pedidos especiales{" "}
              <span className="font-normal" style={{ color: "var(--tinta-suave)" }}>
                (opcional)
              </span>
            </label>
            <textarea
              id="pedidos"
              rows={3}
              maxLength={1000}
              className={`${CAMPO_MULTILINEA} resize-none`}
              placeholder="Llegamos tarde, necesitamos cuna, cama matrimonial..."
              value={datos.requests}
              onChange={(e) => onCambio({ requests: e.target.value })}
            />
          </div>
        </div>
      </section>

      {error ? <Aviso>{error}</Aviso> : null}

      <button type="submit" className={`${BOTON_PRIMARIO} w-full`} disabled={enviando}>
        {enviando ? (
          <>
            <LoaderCircle className="w-5 h-5 animate-spin" aria-hidden="true" />
            Confirmando tu reserva...
          </>
        ) : (
          <>
            Confirmar reserva
            <Check className="w-5 h-5" aria-hidden="true" />
          </>
        )}
      </button>

      <p className="text-[13px] text-center px-4 leading-relaxed" style={{ color: "var(--tinta-suave)" }}>
        Al confirmar queda tomada la reserva. Después vas a ver cuánto hay que
        señar para asegurarla.
      </p>
    </form>
  );
}

/* ─────────── PASO 4: CONFIRMACIÓN ─────────── */

export function PasoConfirmacion({
  reserva,
  cotizacion,
  pago,
  contacto,
  nombreHotel,
  moneda,
  onOtraReserva,
}: {
  reserva: ReservaConfirmada;
  /** Lo que decía la tarjeta al apretar "Confirmar". Null si se perdió. */
  cotizacion: Cotizacion | null;
  pago: DatosPago | null;
  contacto: string | null;
  nombreHotel: string | null;
  moneda: string | null;
  onOtraReserva: () => void;
}) {
  const cambio = diferenciaConLoOfrecido(reserva, cotizacion, moneda);
  const porcentajeSena = porcentajeDeSena(reserva);

  return (
    <div className="space-y-5">
      <div className={`${TARJETA} p-6 sm:p-8`}>
        <div className="flex items-center gap-4">
          <span
            className="w-[52px] h-[52px] rounded-full grid place-items-center shrink-0"
            style={{ background: "oklch(0.72 0.11 190 / 0.16)" }}
          >
            <Check className="w-[26px] h-[26px]" style={{ color: "var(--tinta-turquesa)" }} strokeWidth={2.5} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-2xl sm:text-[28px] font-extrabold tracking-[-0.025em] text-[var(--tinta)]">
              Tu reserva quedó tomada
            </h2>
            <p className="text-[15px] mt-1" style={{ color: "var(--tinta-media)" }}>
              {nombreHotel ? `${nombreHotel} · ` : ""}
              {reserva.cliente}
            </p>
          </div>
        </div>

        <CodigoConfirmacion codigo={reserva.confirmacion} />
      </div>

      <section className={`${TARJETA} p-5 sm:p-6 space-y-4`}>
        <h3 className="text-lg font-bold tracking-[-0.01em] text-[var(--tinta)]">
          Para asegurar la reserva
        </h3>

        <div
          className="flex items-baseline justify-between gap-4 rounded-xl px-5 py-4 border border-[var(--linea)]"
          style={{ background: "var(--crema)" }}
        >
          <div>
            <p className="text-[13px]" style={{ color: "var(--tinta-media)" }}>
              Seña a pagar
            </p>
            <p className="text-[13px]" style={{ color: "var(--tinta-suave)" }}>
              {porcentajeSena !== null ? `${porcentajeSena} % del total · ` : ""}
              {reserva.estado_pago}
            </p>
          </div>
          <p className={`text-2xl sm:text-[26px] font-extrabold tracking-[-0.02em] ${PLATA}`}>
            {monto(reserva.seña_requerida, moneda)}
          </p>
        </div>

        {pago ? (
          <DatosDeTransferencia pago={pago} codigo={reserva.confirmacion} />
        ) : (
          <p className="text-sm leading-relaxed" style={{ color: "var(--tinta-media)" }}>
            El hotel se va a comunicar con vos por los datos que dejaste para
            coordinar cómo pagar la seña.
          </p>
        )}

        {contacto ? <EscribirleAlHotel numero={contacto} codigo={reserva.confirmacion} /> : null}
      </section>

      <section className={`${TARJETA} p-5 sm:p-6`}>
        <h3 className="text-lg font-bold tracking-[-0.01em] text-[var(--tinta)] mb-3">Los detalles</h3>
        <dl className="space-y-2.5 text-sm">
          <Fila
            etiqueta="Habitación"
            valor={`N° ${reserva.habitacion_asignada.numero} · ${reserva.habitacion_asignada.tipo}`}
          />
          <Fila etiqueta="Entrada" valor={fechaLarga(reserva.checkin)} />
          <Fila etiqueta="Salida" valor={fechaLarga(reserva.checkout)} />
          <Fila
            etiqueta="Estadía"
            valor={`${reserva.noches} ${reserva.noches === 1 ? "noche" : "noches"} · ${
              reserva.huespedes
            } ${reserva.huespedes === 1 ? "huésped" : "huéspedes"}${
              reserva.mascota ? " · con mascota" : ""
            }`}
          />
          <Fila etiqueta="Por noche" valor={monto(reserva.precio_por_noche, moneda)} />
          <div className="flex items-baseline justify-between gap-4 pt-2.5 border-t border-[var(--linea)]">
            <dt className="font-semibold text-[var(--tinta)]">Total de la estadía</dt>
            <dd className={`text-lg font-extrabold ${PLATA}`}>
              {monto(reserva.precio_total, moneda)}
            </dd>
          </div>
        </dl>

        {cambio ? (
          <p
            className="text-[13px] rounded-xl px-4 py-3 mt-4 leading-relaxed border border-[var(--linea)]"
            style={{ color: "var(--tinta-media)", background: "var(--crema)" }}
          >
            {cambio}
          </p>
        ) : null}
      </section>

      <div className="text-center">
        <button
          type="button"
          onClick={onOtraReserva}
          className="text-sm font-semibold"
          style={{ color: "var(--tinta-turquesa)" }}
        >
          Hacer otra reserva
        </button>
      </div>
    </div>
  );
}

/**
 * Qué parte del total es la seña, en por ciento entero, o null si el servidor
 * no mandó las dos cifras. Es una cuenta sobre lo que ya vino, no una
 * política inventada acá: el porcentaje lo fija el hotel y el servidor ya lo
 * aplicó.
 */
function porcentajeDeSena(reserva: ReservaConfirmada): number | null {
  const total = Number(reserva.precio_total);
  const sena = Number(reserva.seña_requerida);
  if (!Number.isFinite(total) || !Number.isFinite(sena) || total <= 0 || sena <= 0) {
    return null;
  }
  return Math.round((sena / total) * 100);
}

/**
 * En qué se diferencia lo confirmado de lo que decía la tarjeta que el huésped
 * aceptó, o null si es exactamente lo mismo.
 *
 * DOS COSAS PUEDEN MOVERSE ENTRE LA BÚSQUEDA Y EL "CONFIRMAR", Y NINGUNA ES UN
 * ERROR DEL SISTEMA:
 *
 *   1. LA CATEGORÍA. Si la que eligió se ocupa mientras completa sus datos, el
 *      servidor le asigna otra (seleccionarMejorHabitacion filtra por el tipo
 *      pedido SOLO si después del filtro queda algo — es deliberado: darle otra
 *      habitación es mejor que decirle que no hay lugar). Pero entonces la
 *      pantalla muestra una categoría que el huésped no eligió, sin decírselo.
 *   2. EL PRECIO. `calcularPrecioDinamico` depende de la ocupación del rango:
 *      alcanza con que alguien más reserve en el medio para que suba.
 *
 * En los dos casos el número que vale es el de esta pantalla, y el huésped está
 * a punto de transferir contra él. Mostrárselo distinto y callado es cobrarle
 * algo que no aceptó; decirlo en una línea le da la chance de escribirle al
 * hotel ANTES de mandar la plata.
 *
 * Se compara el precio POR NOCHE y no el total: el total incluye el recargo por
 * mascota, que el cliente nunca conoció y que no es un cambio de precio.
 */
function diferenciaConLoOfrecido(
  reserva: ReservaConfirmada,
  cotizacion: Cotizacion | null,
  moneda: string | null,
): string | null {
  if (!cotizacion) return null;

  const asignada = reserva.habitacion_asignada.tipo;
  const otraCategoria =
    cotizacion.tipo.trim().toLowerCase() !== asignada.trim().toLowerCase();
  const otroPrecio = cotizacion.precioPorNoche !== reserva.precio_por_noche;

  if (otraCategoria) {
    return (
      `Habías elegido "${cotizacion.tipo}" y se ocupó mientras completabas ` +
      `tus datos, así que el hotel te asignó "${asignada}". Los importes de ` +
      `arriba son los de esta habitación y son los que valen. Si no te sirve, ` +
      `escribile al hotel con tu código antes de transferir.`
    );
  }

  if (otroPrecio) {
    return (
      `El precio por noche pasó de ` +
      `${monto(cotizacion.precioPorNoche, moneda)} a ` +
      `${monto(reserva.precio_por_noche, moneda)} entre la búsqueda ` +
      `y la confirmación. Vale el de arriba. Si no te cierra, escribile al ` +
      `hotel con tu código antes de transferir.`
    );
  }

  return null;
}

/**
 * El botón para escribirle al hotel por WhatsApp.
 *
 * Aparece solo en la confirmación, porque el número llega únicamente con un
 * código válido. Es el canal que faltaba: la pantalla le pedía al huésped que
 * frenara antes de transferir si algo no coincidía, y no le daba forma de
 * avisarle a nadie.
 *
 * El mensaje va precargado con el código: del otro lado hay alguien en una
 * recepción que necesita saber de qué reserva le hablan.
 */
function EscribirleAlHotel({ numero, codigo }: { numero: string; codigo: string }) {
  // wa.me quiere solo dígitos: un "+54 9 294..." con espacios no abre nada.
  const soloDigitos = numero.replace(/\D/g, "");
  if (!soloDigitos) return null;

  const texto = encodeURIComponent(`Hola, te escribo por la reserva ${codigo}.`);

  return (
    <a
      href={`https://wa.me/${soloDigitos}?text=${texto}`}
      target="_blank"
      rel="noopener noreferrer"
      className={`${BOTON_SECUNDARIO} w-full h-12 text-[15px] font-bold`}
    >
      <MessageCircle className="w-[18px] h-[18px]" aria-hidden="true" />
      Escribirle al hotel por WhatsApp
    </a>
  );
}

function CodigoConfirmacion({ codigo }: { codigo: string }) {
  const [copiado, setCopiado] = useState(false);

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(codigo);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      // Algunos navegadores lo bloquean fuera de https o sin gesto directo. El
      // código está a la vista y es seleccionable, así que no hay nada que
      // avisar: insistir con un error asustaría por algo que no importa.
    }
  };

  return (
    <div className="mt-5 pt-5 border-t border-[var(--linea)]">
      <p className="rotulo" style={{ color: "var(--tinta-suave)" }}>
        Tu código de reserva
      </p>
      <div className="mt-2 flex items-center justify-between gap-4 flex-wrap">
        <p
          className="text-[32px] sm:text-[40px] font-extrabold tracking-[0.14em] select-all break-all tabular-nums"
          style={{ color: "var(--tinta-turquesa)" }}
        >
          {codigo}
        </p>
        <button
          type="button"
          onClick={copiar}
          className={`${BOTON_SECUNDARIO} h-10`}
          aria-live="polite"
        >
          {copiado ? (
            <>
              <Check className="w-4 h-4" aria-hidden="true" />
              Copiado
            </>
          ) : (
            <>
              <Copy className="w-4 h-4" aria-hidden="true" />
              Copiar código
            </>
          )}
        </button>
      </div>
      <p className="text-[13px] mt-2.5 leading-relaxed" style={{ color: "var(--tinta-suave)" }}>
        Guardalo o sacale una captura: es con lo que el hotel encuentra tu
        reserva.
      </p>
    </div>
  );
}

function DatosDeTransferencia({
  pago,
  codigo,
}: {
  pago: DatosPago;
  codigo: string;
}) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">
        <Landmark className="w-4 h-4" style={{ color: "var(--tinta-media)" }} aria-hidden="true" />
        <p className="text-sm font-semibold text-[var(--tinta)]">Transferí a esta cuenta</p>
      </div>

      <dl className="space-y-2.5">
        {pago.alias ? <DatoCopiable etiqueta="Alias" valor={pago.alias} /> : null}
        {pago.cbu_cvu ? <DatoCopiable etiqueta="CBU / CVU" valor={pago.cbu_cvu} /> : null}
        {pago.titular ? <Fila etiqueta="Titular" valor={pago.titular} /> : null}
      </dl>

      <p className="text-[13px] leading-relaxed" style={{ color: "var(--tinta-media)" }}>
        Poné <span className="font-bold text-[var(--tinta)]">{codigo}</span> como
        referencia y mandale el comprobante al hotel.
      </p>
    </div>
  );
}

/** Alias y CVU se copian: nadie tipea 22 dígitos a mano en un homebanking. */
function DatoCopiable({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  const [copiado, setCopiado] = useState(false);

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(valor);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      /* ver CodigoConfirmacion: el valor queda a la vista igual */
    }
  };

  return (
    <div className="rounded-xl px-4 py-3 flex items-center justify-between gap-3 border border-[var(--linea)]">
      <div className="min-w-0">
        <dt className="text-xs" style={{ color: "var(--tinta-suave)" }}>{etiqueta}</dt>
        <dd className="text-[15px] font-bold text-[var(--tinta)] break-all select-all tabular-nums">
          {valor}
        </dd>
      </div>
      <button
        type="button"
        onClick={copiar}
        aria-label={`Copiar ${etiqueta}`}
        className="shrink-0 w-10 h-10 grid place-items-center rounded-xl border border-[var(--linea-fuerte)] bg-white hover:bg-[var(--gris)]"
        style={{ color: "var(--tinta-media)" }}
      >
        {copiado ? (
          <Check className="w-4 h-4" style={{ color: "var(--tinta-turquesa)" }} aria-hidden="true" />
        ) : (
          <Copy className="w-4 h-4" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}

function Fila({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="shrink-0" style={{ color: "var(--tinta-media)" }}>{etiqueta}</dt>
      <dd className="font-semibold text-right text-[var(--tinta)]">{valor}</dd>
    </div>
  );
}

/* ─────────── ESTADOS DE PANTALLA COMPLETA ─────────── */

export function HotelInexistente() {
  return (
    <div className={`${TARJETA} p-6 sm:p-8`}>
      <h2 className={TITULO_PASO}>No encontramos esta página de reservas</h2>
      <p className="text-[15px] leading-relaxed mt-3" style={{ color: "var(--tinta-media)" }}>
        Puede que el link esté mal copiado o que el hotel ya no reciba reservas
        por acá. Escribile directo al hotel para confirmar.
      </p>
    </div>
  );
}
