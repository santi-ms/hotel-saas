"use client";

import { useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BedDouble,
  CalendarDays,
  Check,
  CircleAlert,
  Copy,
  Hotel,
  Landmark,
  LoaderCircle,
  Minus,
  PawPrint,
  Plus,
  Sparkles,
  Users,
  Wallet,
  MessageCircle,
} from "lucide-react";
import { formatearMoneda, formatearMontoNeutro } from "@/lib/moneda";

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
function monto(valor: number | string | null | undefined, moneda: string | null) {
  return moneda ? formatearMoneda(valor, moneda) : formatearMontoNeutro(valor);
}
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
 * IDENTIDAD: es la misma de la landing (src/components/landing) y no la del
 * panel. Azul primary-container sobre blanco, franja oscura bg-sidebar arriba,
 * Inter y los radios chicos que define globals.css. La estructura de los campos
 * —etiqueta, caja, texto de ayuda abajo— viene de la pantalla de configuración,
 * que es la que mejor explica lo que pide.
 *
 * MOBILE PRIMERO: una sola columna de 512px como máximo, botones de ancho
 * completo y alto de dedo, y `text-base` (16px) en todos los inputs porque
 * abajo de eso iOS hace zoom solo al enfocarlos y deja la página corrida.
 */

/* ─────────── PIEZAS COMPARTIDAS ─────────── */

const CAMPO =
  "w-full bg-surface-container-low border border-outline-variant rounded-xl px-4 py-3 " +
  "text-base text-on-surface placeholder:text-outline " +
  "focus:outline-none focus:ring-2 focus:ring-primary-container focus:border-transparent";

const ETIQUETA = "block text-sm font-semibold text-on-surface mb-2";
const AYUDA = "text-xs text-on-surface-variant mt-1.5";

const TARJETA =
  "bg-surface-container-lowest rounded-2xl border border-outline-variant shadow-sm";

const BOTON_PRIMARIO =
  "w-full inline-flex items-center justify-center gap-2 bg-primary-container hover:bg-primary " +
  "text-white font-bold py-4 px-6 rounded-xl transition-colors text-base " +
  "disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:bg-primary-container";

const BOTON_SECUNDARIO =
  "inline-flex items-center justify-center gap-2 text-sm font-semibold text-on-surface-variant " +
  "bg-surface-container-lowest border border-outline-variant rounded-xl px-4 py-2.5 " +
  "hover:bg-surface-container transition-colors";

export function Cabecera({
  nombre,
  cargando,
}: {
  nombre: string | null;
  cargando: boolean;
}) {
  return (
    <header className="bg-sidebar">
      <div className="max-w-lg mx-auto px-4 py-5 flex items-center gap-3">
        <div className="w-10 h-10 bg-primary-container rounded-xl grid place-items-center shrink-0">
          <Hotel className="w-5 h-5 text-white" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          {nombre ? (
            <h1 className="text-white font-extrabold tracking-tight truncate">
              {nombre}
            </h1>
          ) : cargando ? (
            // Sin el nombre todavía: una barra gris en vez de un salto de la
            // maqueta cuando llega.
            <div className="h-5 w-40 bg-white/15 rounded-lg animate-pulse" />
          ) : (
            // La consulta terminó y el nombre no llegó (429, corte de red). Un
            // esqueleto latiendo para siempre se lee como una página rota; un
            // título dice que se puede seguir, que es lo que importa.
            <h1 className="text-white font-extrabold tracking-tight truncate">
              Reservas online
            </h1>
          )}
          <p className="text-xs text-slate-400 mt-0.5">
            Reservá tu estadía online
          </p>
        </div>
      </div>
    </header>
  );
}

const PASOS_VISIBLES = [
  { clave: "fechas", etiqueta: "Fechas" },
  { clave: "habitacion", etiqueta: "Habitación" },
  { clave: "datos", etiqueta: "Tus datos" },
] as const;

export function Progreso({ paso }: { paso: string }) {
  const actual = PASOS_VISIBLES.findIndex((p) => p.clave === paso);
  if (actual < 0) return null;

  return (
    <ol className="max-w-lg mx-auto px-4 pt-5 flex items-center gap-2">
      {PASOS_VISIBLES.map((p, i) => {
        const hecho = i < actual;
        const esActual = i === actual;
        return (
          <li key={p.clave} className="flex-1">
            <div
              className={`h-1.5 rounded-full ${
                hecho || esActual ? "bg-primary-container" : "bg-surface-container-high"
              }`}
            />
            <p
              className={`text-[11px] mt-1.5 font-semibold ${
                esActual ? "text-primary" : "text-outline"
              }`}
              aria-current={esActual ? "step" : undefined}
            >
              {p.etiqueta}
            </p>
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
      className="flex items-start gap-2.5 text-sm text-on-error-container bg-error-container border border-error/20 rounded-xl px-4 py-3"
    >
      <CircleAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
      <p>{children}</p>
    </div>
  );
}

/** El "qué estás reservando" que acompaña a los pasos 2 y 3. */
function Resumen({
  busqueda,
  onCambiar,
}: {
  busqueda: Busqueda;
  onCambiar: () => void;
}) {
  const noches = nochesEntre(busqueda.checkin, busqueda.checkout);
  const huespedes = Number(busqueda.huespedes) || 1;

  return (
    <div className={`${TARJETA} p-4 flex items-start justify-between gap-3`}>
      <div className="min-w-0 text-sm">
        <p className="font-semibold text-on-surface">
          {fechaCorta(busqueda.checkin)} → {fechaCorta(busqueda.checkout)}
        </p>
        <p className="text-on-surface-variant mt-1">
          {noches} {noches === 1 ? "noche" : "noches"} ·{" "}
          {huespedes} {huespedes === 1 ? "huésped" : "huéspedes"}
          {busqueda.mascota ? " · con mascota" : ""}
        </p>
      </div>
      <button type="button" onClick={onCambiar} className={`${BOTON_SECUNDARIO} shrink-0`}>
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        Cambiar
      </button>
    </div>
  );
}

/* ─────────── PASO 1: FECHAS Y HUÉSPEDES ─────────── */

export function PasoFechas({
  busqueda,
  hoy,
  onCambio,
  onBuscar,
  buscando,
  error,
}: {
  busqueda: Busqueda;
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

  return (
    <form
      className="space-y-4"
      onSubmit={(evento) => {
        evento.preventDefault();
        onBuscar();
      }}
    >
      <section className={`${TARJETA} p-5 space-y-5`}>
        <div className="flex items-center gap-2">
          <CalendarDays className="w-5 h-5 text-primary-container" aria-hidden="true" />
          <h2 className="font-bold text-on-surface">¿Cuándo venís?</h2>
        </div>

        <div>
          <label htmlFor="checkin" className={ETIQUETA}>
            Entrada
          </label>
          {/* type=date nativo: en el celular abre el selector del sistema, que
              el huésped ya sabe usar. */}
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
          <p className={AYUDA}>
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

      <section className={`${TARJETA} p-5 space-y-5`}>
        <div className="flex items-center gap-2">
          <Users className="w-5 h-5 text-primary-container" aria-hidden="true" />
          <h2 className="font-bold text-on-surface">¿Cuántos son?</h2>
        </div>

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
              className="w-12 h-12 shrink-0 grid place-items-center rounded-xl border border-outline-variant bg-surface-container-lowest text-on-surface disabled:opacity-40"
            >
              <Minus className="w-5 h-5" aria-hidden="true" />
            </button>
            <input
              id="huespedes"
              type="number"
              inputMode="numeric"
              min={1}
              max={30}
              className={`${CAMPO} text-center font-bold`}
              value={busqueda.huespedes}
              onChange={(e) => onCambio({ huespedes: e.target.value })}
            />
            <button
              type="button"
              onClick={() => cambiarHuespedes(1)}
              disabled={huespedes >= 30}
              aria-label="Un huésped más"
              className="w-12 h-12 shrink-0 grid place-items-center rounded-xl border border-outline-variant bg-surface-container-lowest text-on-surface disabled:opacity-40"
            >
              <Plus className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
          <p className={AYUDA}>Contá bebés y chicos: define qué habitación entra.</p>
        </div>

        <label className="flex items-center gap-3 cursor-pointer bg-surface-container-low border border-outline-variant rounded-xl px-4 py-3.5">
          <input
            type="checkbox"
            className="w-5 h-5 accent-primary-container"
            checked={busqueda.mascota}
            onChange={(e) => onCambio({ mascota: e.target.checked })}
          />
          <PawPrint className="w-5 h-5 text-on-surface-variant" aria-hidden="true" />
          <span className="text-sm font-medium text-on-surface">
            Viajo con mascota
          </span>
        </label>
      </section>

      {error ? <Aviso>{error}</Aviso> : null}

      <button type="submit" className={BOTON_PRIMARIO} disabled={buscando}>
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
    <div className="space-y-4">
      <Resumen busqueda={busqueda} onCambiar={onCambiarFechas} />

      {opciones.length === 0 ? (
        <SinLugar
          disponibilidad={disponibilidad}
          huespedes={huespedes}
          onCambiarFechas={onCambiarFechas}
        />
      ) : (
        <>
          <h2 className="font-bold text-on-surface px-1">
            {opciones.length === 1
              ? "Queda esta opción"
              : `${opciones.length} opciones disponibles`}
          </h2>

          <ul className="space-y-3">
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

          <p className="text-xs text-outline px-1 leading-relaxed">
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
  return (
    <div className={`${TARJETA} p-5`}>
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 shrink-0 grid place-items-center rounded-xl bg-surface-container">
          <BedDouble className="w-5 h-5 text-primary-container" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-bold text-on-surface">{opcion.tipo}</h3>
            {opcion.recomendada ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-primary bg-surface-container px-2 py-0.5 rounded-lg">
                <Sparkles className="w-3 h-3" aria-hidden="true" />
                La que mejor te queda
              </span>
            ) : null}
          </div>
          <p className="text-sm text-on-surface-variant mt-0.5">
            Hasta {opcion.habitacion.capacidad}{" "}
            {opcion.habitacion.capacidad === 1 ? "persona" : "personas"} ·{" "}
            {opcion.libres} {opcion.libres === 1 ? "disponible" : "disponibles"}
          </p>
          {opcion.habitacion.descripcion ? (
            <p className="text-sm text-on-surface-variant mt-2 leading-relaxed">
              {opcion.habitacion.descripcion}
            </p>
          ) : null}
        </div>
      </div>

      <div className="mt-4 pt-4 border-t border-outline-variant">
        <p className="text-2xl font-extrabold text-on-surface tracking-tight">
          {monto(opcion.total, moneda)}
        </p>
        <p className="text-sm text-on-surface-variant">
          {noches} {noches === 1 ? "noche" : "noches"} ·{" "}
          {monto(opcion.precioPorNoche, moneda)} por noche
        </p>
        {conMascota ? (
          <p className="text-xs text-outline mt-1.5">
            El recargo por mascota lo calcula el hotel y se suma en la
            confirmación.
          </p>
        ) : null}

        <button type="button" onClick={onElegir} className={`${BOTON_PRIMARIO} mt-4`}>
          Elegir esta habitación
          <ArrowRight className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>
    </div>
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
    <div className={`${TARJETA} p-6 text-center`}>
      <div className="w-12 h-12 mx-auto grid place-items-center rounded-2xl bg-surface-container">
        <CalendarDays className="w-6 h-6 text-on-surface-variant" aria-hidden="true" />
      </div>
      <h2 className="font-bold text-on-surface mt-4">
        No hay lugar para esas fechas
      </h2>
      <p className="text-sm text-on-surface-variant mt-2 leading-relaxed">
        {razonDelServidor ??
          (sinHabitacionesAptas
            ? `Este hotel no tiene habitaciones para ${huespedes} ${
                huespedes === 1 ? "persona" : "personas"
              }. Probá con menos gente.`
            : "Todas las habitaciones que te sirven están ocupadas. Probá corriendo la entrada o la salida unos días.")}
      </p>
      <button type="button" onClick={onCambiarFechas} className={`${BOTON_PRIMARIO} mt-5`}>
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
  const noches = nochesEntre(busqueda.checkin, busqueda.checkout);

  return (
    <form
      className="space-y-4"
      onSubmit={(evento) => {
        evento.preventDefault();
        onConfirmar();
      }}
    >
      <div className={`${TARJETA} p-4 flex items-start justify-between gap-3`}>
        <div className="min-w-0 text-sm">
          <p className="font-semibold text-on-surface">{opcion.tipo}</p>
          <p className="text-on-surface-variant mt-1">
            {fechaCorta(busqueda.checkin)} → {fechaCorta(busqueda.checkout)}
          </p>
          <p className="text-on-surface-variant">
            {noches} {noches === 1 ? "noche" : "noches"} ·{" "}
            <span className="font-bold text-on-surface">
              {monto(opcion.total, moneda)}
            </span>
          </p>
        </div>
        <button type="button" onClick={onVolver} className={`${BOTON_SECUNDARIO} shrink-0`}>
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Cambiar
        </button>
      </div>

      <section className={`${TARJETA} p-5 space-y-5`}>
        <h2 className="font-bold text-on-surface">¿A nombre de quién?</h2>

        <div className="grid grid-cols-2 gap-3">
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
            Pedidos especiales <span className="font-normal text-outline">(opcional)</span>
          </label>
          <textarea
            id="pedidos"
            rows={3}
            maxLength={1000}
            className={`${CAMPO} resize-none`}
            placeholder="Llegamos tarde, necesitamos cuna, cama matrimonial..."
            value={datos.requests}
            onChange={(e) => onCambio({ requests: e.target.value })}
          />
        </div>
      </section>

      {error ? <Aviso>{error}</Aviso> : null}

      <button type="submit" className={BOTON_PRIMARIO} disabled={enviando}>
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

      <p className="text-xs text-outline text-center px-4 leading-relaxed">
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

  return (
    <div className="space-y-4">
      <div className={`${TARJETA} p-6 text-center`}>
        <div className="w-14 h-14 mx-auto grid place-items-center rounded-2xl bg-emerald-50">
          <Check className="w-7 h-7 text-emerald-600" aria-hidden="true" />
        </div>
        <h2 className="text-xl font-extrabold text-on-surface mt-4 tracking-tight">
          Tu reserva quedó tomada
        </h2>
        <p className="text-sm text-on-surface-variant mt-1">
          {nombreHotel ? `${nombreHotel} · ` : ""}
          {reserva.cliente}
        </p>

        <CodigoConfirmacion codigo={reserva.confirmacion} />
      </div>

      <section className={`${TARJETA} p-5`}>
        <h3 className="font-bold text-on-surface mb-4">Los detalles</h3>
        <dl className="space-y-3 text-sm">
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
          <Fila
            etiqueta="Por noche"
            valor={monto(reserva.precio_por_noche, moneda)}
          />
          <div className="flex items-baseline justify-between gap-4 pt-3 border-t border-outline-variant">
            <dt className="text-on-surface font-semibold">Total de la estadía</dt>
            <dd className="text-lg font-extrabold text-on-surface">
              {monto(reserva.precio_total, moneda)}
            </dd>
          </div>
        </dl>

        {cambio ? (
          <p className="text-xs text-on-surface-variant bg-surface-container-low rounded-xl px-4 py-3 mt-4 leading-relaxed">
            {cambio}
          </p>
        ) : null}
      </section>

      <section className={`${TARJETA} p-5`}>
        <div className="flex items-center gap-2 mb-3">
          <Wallet className="w-5 h-5 text-primary-container" aria-hidden="true" />
          <h3 className="font-bold text-on-surface">Para asegurar la reserva</h3>
        </div>

        <div className="bg-surface-container-low rounded-xl px-4 py-3.5">
          <p className="text-sm text-on-surface-variant">Seña a pagar</p>
          <p className="text-2xl font-extrabold text-on-surface tracking-tight">
            {monto(reserva.seña_requerida, moneda)}
          </p>
          <p className="text-xs text-on-surface-variant mt-1">
            {reserva.estado_pago}
          </p>
        </div>

        {pago ? (
          <DatosDeTransferencia pago={pago} codigo={reserva.confirmacion} />
        ) : (
          <p className="text-sm text-on-surface-variant mt-4 leading-relaxed">
            El hotel se va a comunicar con vos por los datos que dejaste para
            coordinar cómo pagar la seña.
          </p>
        )}

        {contacto ? <EscribirleAlHotel numero={contacto} codigo={reserva.confirmacion} /> : null}
      </section>

      <button type="button" onClick={onOtraReserva} className={`${BOTON_SECUNDARIO} w-full py-3.5`}>
        Hacer otra reserva
      </button>
    </div>
  );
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
      className={`${BOTON_SECUNDARIO} w-full py-3 mt-4 flex items-center justify-center gap-2`}
    >
      <MessageCircle className="w-4 h-4" aria-hidden="true" />
      Escribirle al hotel por WhatsApp
    </a>
  );
}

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
    <div className="mt-5">
      <p className="text-xs font-semibold text-on-surface-variant uppercase tracking-wide">
        Tu código de reserva
      </p>
      <p className="text-3xl sm:text-4xl font-extrabold text-primary tracking-[0.15em] mt-2 select-all break-all">
        {codigo}
      </p>
      <button
        type="button"
        onClick={copiar}
        className={`${BOTON_SECUNDARIO} mt-3`}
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
      <p className="text-xs text-outline mt-3 leading-relaxed">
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
    <div className="mt-4">
      <div className="flex items-center gap-2 mb-3">
        <Landmark className="w-4 h-4 text-on-surface-variant" aria-hidden="true" />
        <p className="text-sm font-semibold text-on-surface">
          Transferí a esta cuenta
        </p>
      </div>

      <dl className="space-y-2.5">
        {pago.alias ? <DatoCopiable etiqueta="Alias" valor={pago.alias} /> : null}
        {pago.cbu_cvu ? <DatoCopiable etiqueta="CBU / CVU" valor={pago.cbu_cvu} /> : null}
        {pago.titular ? <Fila etiqueta="Titular" valor={pago.titular} /> : null}
      </dl>

      <p className="text-xs text-on-surface-variant mt-3 leading-relaxed">
        Poné <span className="font-bold text-on-surface">{codigo}</span> como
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
    <div className="bg-surface-container-low rounded-xl px-4 py-3 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <dt className="text-xs text-on-surface-variant">{etiqueta}</dt>
        <dd className="text-sm font-bold text-on-surface break-all select-all">
          {valor}
        </dd>
      </div>
      <button
        type="button"
        onClick={copiar}
        aria-label={`Copiar ${etiqueta}`}
        className="shrink-0 w-10 h-10 grid place-items-center rounded-xl border border-outline-variant bg-surface-container-lowest text-on-surface-variant"
      >
        {copiado ? (
          <Check className="w-4 h-4 text-emerald-600" aria-hidden="true" />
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
      <dt className="text-on-surface-variant shrink-0">{etiqueta}</dt>
      <dd className="text-on-surface font-semibold text-right">{valor}</dd>
    </div>
  );
}

/* ─────────── ESTADOS DE PANTALLA COMPLETA ─────────── */

export function HotelInexistente() {
  return (
    <div className={`${TARJETA} p-6 text-center`}>
      <div className="w-12 h-12 mx-auto grid place-items-center rounded-2xl bg-surface-container">
        <CircleAlert className="w-6 h-6 text-on-surface-variant" aria-hidden="true" />
      </div>
      <h2 className="font-bold text-on-surface mt-4">
        No encontramos esta página de reservas
      </h2>
      <p className="text-sm text-on-surface-variant mt-2 leading-relaxed">
        Puede que el link esté mal copiado o que el hotel ya no reciba reservas
        por acá. Escribile directo al hotel para confirmar.
      </p>
    </div>
  );
}
