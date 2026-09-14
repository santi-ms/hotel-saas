"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Building2,
  CircleAlert,
  Landmark,
  LoaderCircle,
  MessageCircle,
  PawPrint,
  Percent,
  Phone,
  Save,
  Undo2,
  Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { EnlaceReservas } from "@/components/EnlaceReservas";
import { Skeleton } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";
import { api, mensajeDeError, ErrorApiCliente } from "@/lib/cliente-api";
import { formatearMoneda } from "@/lib/moneda";

/*
 * Configuración del hotel.
 *
 * Pantalla nueva: no existía equivalente en el original porque el original era
 * un hotel solo y estos valores estaban escritos en el código. Hasta que existió
 * esta pantalla, cada cliente nuevo necesitaba que alguien le corriera un UPDATE
 * a mano, y los datos de transferencia no se podían cargar de ninguna manera.
 *
 * Está escrita para un dueño de hotel que no sabe de software: cada parámetro
 * dice qué hace y dónde se ve, y los que tienen consecuencias sobre lo que el
 * huésped recibe (la seña, los datos de transferencia) las explican en la misma
 * pantalla en vez de en un manual.
 */

type Configuracion = {
  nombre: string;
  slug: string;
  /** La página pública de reservas, completa; la arma el servidor. */
  urlReservas: string;
  zonaHoraria: string;
  moneda: string;
  aceptaMascotas: boolean;
  extraMascotaPorNoche: number;
  porcentajeSena: number;
  horaCheckout: number;
  pagoAlias: string | null;
  pagoCbuCvu: string | null;
  pagoTitular: string | null;
  whatsappNumero: string | null;
};

/** El cuerpo del PATCH: solo los campos que cambiaron. */
type Cambios = Partial<{
  nombre: string;
  zonaHoraria: string;
  moneda: string;
  aceptaMascotas: boolean;
  extraMascotaPorNoche: number;
  porcentajeSena: number;
  horaCheckout: number;
  pagoAlias: string | null;
  pagoCbuCvu: string | null;
  pagoTitular: string | null;
  whatsappNumero: string | null;
}>;

/*
 * El formulario guarda todo como texto: un input numérico controlado que se
 * vacía no puede estar atado a un número, o al borrar el último dígito el campo
 * se rellenaría solo con un 0.
 */
type Formulario = {
  nombre: string;
  zonaHoraria: string;
  moneda: string;
  aceptaMascotas: boolean;
  extraMascotaPorNoche: string;
  /** En porcentaje (50), no en fracción: es lo que entiende el dueño. */
  porcentajeSena: string;
  horaCheckout: string;
  pagoAlias: string;
  pagoCbuCvu: string;
  pagoTitular: string;
  whatsappNumero: string;
};

const CLASE_CAMPO =
  "w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-3 text-slate-700 " +
  "focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent placeholder-slate-400";

/** La misma caja, con lugar para el ícono a la izquierda. */
const CLASE_CAMPO_CON_ICONO =
  "w-full bg-slate-50 border border-slate-300 rounded-xl pl-12 pr-4 py-3 text-slate-700 " +
  "focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent placeholder-slate-400";

const CLASE_ETIQUETA = "block text-sm font-medium text-slate-700 mb-2";
const CLASE_AYUDA = "text-xs text-slate-500 mt-1.5";
const CLASE_AVISO =
  "text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3";

/*
 * Zonas horarias que se ofrecen primero. Argentina entera y los limítrofes: es
 * de donde vienen los hoteles que compran el sistema. El resto del mundo va
 * después, en el otro grupo del select.
 */
const ZONAS_DESTACADAS: { valor: string; etiqueta: string }[] = [
  { valor: "America/Argentina/Buenos_Aires", etiqueta: "Buenos Aires (Argentina)" },
  { valor: "America/Argentina/Cordoba", etiqueta: "Córdoba (Argentina)" },
  { valor: "America/Argentina/Mendoza", etiqueta: "Mendoza (Argentina)" },
  { valor: "America/Argentina/Salta", etiqueta: "Salta (Argentina)" },
  { valor: "America/Argentina/Tucuman", etiqueta: "Tucumán (Argentina)" },
  { valor: "America/Argentina/Jujuy", etiqueta: "Jujuy (Argentina)" },
  { valor: "America/Argentina/Catamarca", etiqueta: "Catamarca (Argentina)" },
  { valor: "America/Argentina/La_Rioja", etiqueta: "La Rioja (Argentina)" },
  { valor: "America/Argentina/San_Juan", etiqueta: "San Juan (Argentina)" },
  { valor: "America/Argentina/San_Luis", etiqueta: "San Luis (Argentina)" },
  { valor: "America/Argentina/Rio_Gallegos", etiqueta: "Río Gallegos (Argentina)" },
  { valor: "America/Argentina/Ushuaia", etiqueta: "Ushuaia (Argentina)" },
  { valor: "America/Montevideo", etiqueta: "Montevideo (Uruguay)" },
  { valor: "America/Asuncion", etiqueta: "Asunción (Paraguay)" },
  { valor: "America/Santiago", etiqueta: "Santiago (Chile)" },
  { valor: "America/Sao_Paulo", etiqueta: "San Pablo (Brasil)" },
  { valor: "America/La_Paz", etiqueta: "La Paz (Bolivia)" },
];

const MONEDAS: { valor: string; etiqueta: string }[] = [
  { valor: "ARS", etiqueta: "Peso argentino (ARS)" },
  { valor: "UYU", etiqueta: "Peso uruguayo (UYU)" },
  { valor: "PYG", etiqueta: "Guaraní paraguayo (PYG)" },
  { valor: "CLP", etiqueta: "Peso chileno (CLP)" },
  { valor: "BRL", etiqueta: "Real brasileño (BRL)" },
  { valor: "BOB", etiqueta: "Boliviano (BOB)" },
  { valor: "USD", etiqueta: "Dólar estadounidense (USD)" },
  { valor: "EUR", etiqueta: "Euro (EUR)" },
];

/** Reserva de ejemplo para mostrar cuánta seña sale con el porcentaje elegido. */
const RESERVA_DE_EJEMPLO = 100_000;

/* ─────────── helpers ─────────── */

function aFormulario(config: Configuracion): Formulario {
  return {
    nombre: config.nombre,
    zonaHoraria: config.zonaHoraria,
    moneda: config.moneda,
    aceptaMascotas: config.aceptaMascotas,
    extraMascotaPorNoche: String(config.extraMascotaPorNoche),
    // 0.5 → "50". El toFixed evita que un 0.07 termine en "7.000000000000001".
    porcentajeSena: String(Number((config.porcentajeSena * 100).toFixed(2))),
    horaCheckout: String(config.horaCheckout),
    pagoAlias: config.pagoAlias ?? "",
    pagoCbuCvu: config.pagoCbuCvu ?? "",
    pagoTitular: config.pagoTitular ?? "",
    whatsappNumero: config.whatsappNumero ?? "",
  };
}

/** Los espacios y guiones del copiar y pegar del homebanking no son parte del número. */
function limpiarCbu(texto: string): string {
  return texto.replace(/[\s.-]/g, "");
}

/**
 * El pie del campo de CBU/CVU, contando lo que hay cargado.
 *
 * Se separa por el caso de la cuenta del exterior: contra un IBAN, decirle
 * "cargaste 24 de 22 dígitos" lo manda a borrar caracteres que están bien.
 */
function ayudaCbu(texto: string): string {
  const limpio = limpiarCbu(texto);
  if (limpio === "") {
    return "22 dígitos, sin espacios. Podés pegarlo del homebanking: los espacios se sacan solos.";
  }
  if (/^\d+$/.test(limpio)) {
    return `Cargaste ${limpio.length} de 22 dígitos.`;
  }
  return `Cuenta del exterior: cargaste ${limpio.length} caracteres (van entre 15 y 34).`;
}

function fraccionDePorcentaje(texto: string): number {
  const porcentaje = Number(texto);
  if (Number.isNaN(porcentaje)) return Number.NaN;
  return Number((porcentaje / 100).toFixed(4));
}

/**
 * Qué cambió respecto de lo guardado. Se manda solo eso: así dos personas
 * editando secciones distintas no se pisan los datos entre sí, y los datos de
 * cobro no viajan de nuevo cada vez que se toca el nombre del hotel.
 */
function soloDigitos(texto: string): string {
  return texto.replace(/\D/g, "");
}

function cambiosDe(form: Formulario, config: Configuracion): Cambios {
  const cambios: Cambios = {};

  const nombre = form.nombre.trim();
  if (nombre !== config.nombre) cambios.nombre = nombre;

  if (form.zonaHoraria !== config.zonaHoraria) cambios.zonaHoraria = form.zonaHoraria;
  if (form.moneda !== config.moneda) cambios.moneda = form.moneda;

  if (form.aceptaMascotas !== config.aceptaMascotas) {
    cambios.aceptaMascotas = form.aceptaMascotas;
  }

  const extra = Number(form.extraMascotaPorNoche);
  if (extra !== config.extraMascotaPorNoche) cambios.extraMascotaPorNoche = extra;

  const sena = fraccionDePorcentaje(form.porcentajeSena);
  if (sena !== config.porcentajeSena) cambios.porcentajeSena = sena;

  const hora = Number(form.horaCheckout);
  if (hora !== config.horaCheckout) cambios.horaCheckout = hora;

  const alias = form.pagoAlias.trim() || null;
  if (alias !== config.pagoAlias) cambios.pagoAlias = alias;

  const cbu = limpiarCbu(form.pagoCbuCvu) || null;
  if (cbu !== config.pagoCbuCvu) cambios.pagoCbuCvu = cbu;

  const titular = form.pagoTitular.trim() || null;
  if (titular !== config.pagoTitular) cambios.pagoTitular = titular;

  // Se compara ya normalizado: si el dueño escribe "+54 9 376 412-3456" y lo
  // guardado es "5493764123456", no hay ningún cambio que mandar.
  const whatsapp = soloDigitos(form.whatsappNumero) || null;
  if (whatsapp !== config.whatsappNumero) cambios.whatsappNumero = whatsapp;

  return cambios;
}

/**
 * El problema a mostrar, o null si está todo bien.
 *
 * Es un adelanto de lo que valida el servidor, que es el que manda. Está acá
 * para que el error llegue antes y con la cuenta hecha: "cargaste 21 dígitos"
 * es accionable, "CBU inválido" no.
 */
function validar(form: Formulario): string | null {
  if (form.nombre.trim().length < 2) {
    return "El nombre del hotel es muy corto";
  }

  if (form.zonaHoraria === "") return "Elegí la zona horaria del hotel";

  const whatsapp = soloDigitos(form.whatsappNumero);
  if (whatsapp !== "" && (whatsapp.length < 8 || whatsapp.length > 15)) {
    return "El número de WhatsApp va con código de país y sin el 0 ni el 15. Ejemplo: 5493764123456";
  }

  const sena = Number(form.porcentajeSena);
  if (form.porcentajeSena.trim() === "" || Number.isNaN(sena) || sena < 0 || sena > 100) {
    return "La seña va de 0% a 100% del total de la reserva";
  }

  const extra = Number(form.extraMascotaPorNoche);
  if (
    form.extraMascotaPorNoche.trim() === "" ||
    Number.isNaN(extra) ||
    extra < 0
  ) {
    return "El extra por mascota tiene que ser un número de 0 para arriba";
  }

  const cbu = limpiarCbu(form.pagoCbuCvu);
  if (cbu !== "" && /^\d+$/.test(cbu) && cbu.length !== 22) {
    return `El CBU/CVU tiene 22 dígitos y cargaste ${cbu.length}. Revisalo: si va mal, la transferencia del huésped no llega.`;
  }
  // Cuenta del exterior (trae letras): se controla el largo igual que el
  // servidor. Sin esto, un IBAN al que le falta un pedazo —el caso típico es
  // una pegada que se cortó— sale del navegador como si estuviera completo.
  if (cbu !== "" && !/^\d+$/.test(cbu) && !/^[A-Za-z0-9]{15,34}$/.test(cbu)) {
    return `Esa cuenta del exterior tiene ${cbu.length} caracteres y las cuentas válidas tienen entre 15 y 34. Revisala: si va mal, la transferencia del huésped no llega.`;
  }

  return null;
}

/**
 * El mensaje que va al toast.
 *
 * Un 422 de validación llega con el nombre técnico del campo adelante
 * ("pagoCbuCvu: El CBU/CVU tiene 22 dígitos…"). Los mensajes del servidor ya
 * nombran el campo en castellano, así que el prefijo solo agrega ruido para
 * quien no escribió el código.
 */
function mensajeDeGuardado(error: unknown): string {
  if (error instanceof ErrorApiCliente && error.detalles.length > 0) {
    return error.detalles[0].mensaje;
  }
  return mensajeDeError(error, "No se pudo guardar la configuración");
}

/* ─────────── piezas visuales ─────────── */

function Seccion({
  icono: Icono,
  titulo,
  descripcion,
  children,
}: {
  icono: LucideIcon;
  titulo: string;
  descripcion: string;
  children: ReactNode;
}) {
  return (
    <section className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
      <div className="flex items-start gap-3 mb-6">
        <div className="bg-green-100 p-2.5 rounded-xl shrink-0">
          <Icono className="w-5 h-5 text-green-600" aria-hidden="true" />
        </div>
        <div>
          <h3 className="text-lg font-semibold text-slate-800">{titulo}</h3>
          <p className="text-sm text-slate-500">{descripcion}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

/** Ícono adentro del campo, a la izquierda, como en el resto del panel. */
function IconoCampo({ icono: Icono }: { icono: LucideIcon }) {
  return (
    <Icono
      className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400"
      aria-hidden="true"
    />
  );
}

function Campo({
  id,
  etiqueta,
  ayuda,
  children,
}: {
  id: string;
  etiqueta: string;
  ayuda: ReactNode;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className={CLASE_ETIQUETA}>
        {etiqueta}
      </label>
      {children}
      <p className={CLASE_AYUDA}>{ayuda}</p>
    </div>
  );
}

function EsqueletoConfiguracion() {
  return (
    <div className="space-y-6">
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200 space-y-4"
        >
          <div className="flex items-center gap-3">
            <Skeleton className="h-10 w-10" redondeo="rounded-xl" />
            <div className="space-y-2">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-3 w-64" />
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Skeleton className="h-12" redondeo="rounded-xl" />
            <Skeleton className="h-12" redondeo="rounded-xl" />
          </div>
        </div>
      ))}
    </div>
  );
}

/* ─────────── pantalla ─────────── */

export default function PaginaConfiguracion() {
  const toast = useToast();

  const [config, setConfig] = useState<Configuracion | null>(null);
  const [form, setForm] = useState<Formulario | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  // La hora del hotel se muestra para confirmar que la zona elegida es la
  // correcta; sin refrescarla, a los diez minutos estaría mintiendo.
  const [ahora, setAhora] = useState<Date | null>(null);

  useEffect(() => {
    setAhora(new Date());
    const reloj = setInterval(() => setAhora(new Date()), 30_000);
    return () => clearInterval(reloj);
  }, []);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const datos = await api.get<Configuracion>("/api/hoteles");
      setConfig(datos);
      setForm(aFormulario(datos));
    } catch (e) {
      setConfig(null);
      setForm(null);
      setError(mensajeDeError(e, "No se pudo cargar la configuración del hotel"));
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  /* ── opciones del select de zona horaria ── */

  const zonasDelSistema = useMemo<string[]>(() => {
    // Intl.supportedValuesOf no está en todos los navegadores. Si falta, quedan
    // las destacadas, que son las que usa el 99% de los hoteles que compran.
    if (typeof Intl.supportedValuesOf !== "function") return [];
    const destacadas = new Set(ZONAS_DESTACADAS.map((z) => z.valor));
    return Intl.supportedValuesOf("timeZone").filter((z) => !destacadas.has(z));
  }, []);

  const zonaActual = form?.zonaHoraria ?? "";

  // Una zona guardada que no esté en ninguna de las dos listas (un alias viejo,
  // o un navegador sin la lista completa) tiene que seguir siendo la elegida:
  // si no, el select mostraría otra cosa y guardaría un cambio que nadie pidió.
  const zonaSuelta =
    zonaActual !== "" &&
    !ZONAS_DESTACADAS.some((z) => z.valor === zonaActual) &&
    !zonasDelSistema.includes(zonaActual);

  const monedaSuelta =
    form !== null && !MONEDAS.some((m) => m.valor === form.moneda);

  /* ── derivados del formulario ── */

  const cambios = form && config ? cambiosDe(form, config) : {};
  const hayCambios = Object.keys(cambios).length > 0;

  const senaEjemplo = form ? fraccionDePorcentaje(form.porcentajeSena) : 0;
  const monedaEnPantalla = form?.moneda ?? "ARS";

  const sinDatosDeCobro =
    form !== null &&
    form.pagoAlias.trim() === "" &&
    limpiarCbu(form.pagoCbuCvu) === "";

  const horaEnElHotel =
    ahora && form && form.zonaHoraria !== ""
      ? formatearHora(ahora, form.zonaHoraria)
      : null;

  /* ── acciones ── */

  const cambiarCampo = (campo: keyof Formulario, valor: string | boolean) => {
    setForm((previo) => (previo ? { ...previo, [campo]: valor } : previo));
  };

  const descartar = () => {
    if (!config || guardando) return;
    setForm(aFormulario(config));
  };

  const guardar = async (evento: React.FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (!form || !config || guardando) return;

    const problema = validar(form);
    if (problema) {
      toast.error(problema);
      return;
    }

    const aMandar = cambiosDe(form, config);
    if (Object.keys(aMandar).length === 0) {
      toast.info("No hay cambios para guardar");
      return;
    }

    setGuardando(true);
    try {
      const actualizado = await api.patch<Configuracion>("/api/hoteles", aMandar);
      setConfig(actualizado);
      // Se reescribe el formulario con lo que devolvió el servidor: es donde el
      // dueño ve que su CBU quedó sin los espacios que había pegado.
      setForm(aFormulario(actualizado));
      toast.success(
        aMandar.nombre !== undefined
          ? "Configuración guardada. El nombre nuevo aparece en el menú la próxima vez que entres."
          : "Configuración guardada",
      );
    } catch (e) {
      toast.error(mensajeDeGuardado(e));
    } finally {
      setGuardando(false);
    }
  };

  /* ── render ── */

  if (cargando) {
    return (
      <div className="max-w-3xl mx-auto">
        <EsqueletoConfiguracion />
      </div>
    );
  }

  if (error || !form || !config) {
    return (
      <div className="max-w-3xl mx-auto">
        <div
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center gap-3 bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3"
        >
          <CircleAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span className="text-sm font-medium flex-1">
            {error ?? "No se pudo cargar la configuración del hotel"}
          </span>
          <button
            type="button"
            onClick={() => void cargar()}
            className="self-start sm:self-auto bg-white hover:bg-red-100 text-red-700 font-semibold text-xs px-3 py-1.5 rounded-lg border border-red-200 transition-colors"
          >
            Reintentar
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={guardar} noValidate className="max-w-3xl mx-auto space-y-6">
      {sinDatosDeCobro && (
        <div
          role="alert"
          className="bg-amber-50 border border-amber-200 rounded-2xl p-5 text-amber-900"
        >
          <div className="flex items-start gap-3">
            <CircleAlert className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-2 text-sm">
              <p className="font-semibold text-base">
                Tu página de reservas todavía no puede pedir la seña
              </p>
              <p>
                Cuando un huésped confirma una reserva desde tu página web, la
                pantalla de confirmación tiene que mostrarle a dónde transferir.
                Como no cargaste ni alias ni CBU/CVU, hoy le dice:
              </p>
              <p className="italic bg-white/60 border border-amber-200 rounded-lg px-3 py-2">
                “El hotel se va a comunicar con vos por los datos que dejaste
                para coordinar cómo pagar la seña.”
              </p>
              <p>
                O sea que alguien del hotel tiene que salir a atender cada reserva
                a mano. Cargá los datos abajo, en{" "}
                <strong>Datos para transferencias</strong>, y la página los
                muestra sola.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ─── Datos del hotel ─── */}

      <Seccion
        icono={Building2}
        titulo="Datos del hotel"
        descripcion="Cómo se llama tu hotel y con qué reloj y qué moneda trabaja el sistema."
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="md:col-span-2">
            <Campo
              id="config-nombre"
              etiqueta="Nombre del hotel"
              ayuda="Se ve en el menú, en el pie de las pantallas y en los tickets que se imprimen."
            >
              <input
                id="config-nombre"
                type="text"
                autoComplete="off"
                maxLength={80}
                value={form.nombre}
                onChange={(e) => cambiarCampo("nombre", e.target.value)}
                disabled={guardando}
                className={CLASE_CAMPO}
              />
            </Campo>
          </div>

          <Campo
            id="config-zona"
            etiqueta="Zona horaria"
            ayuda={
              horaEnElHotel
                ? `Con esta zona, en el hotel son las ${horaEnElHotel}. Define qué es "hoy" en las reservas del día, los cierres de caja y el checkout automático.`
                : 'Define qué es "hoy" en las reservas del día, los cierres de caja y el checkout automático.'
            }
          >
            <select
              id="config-zona"
              value={form.zonaHoraria}
              onChange={(e) => cambiarCampo("zonaHoraria", e.target.value)}
              disabled={guardando}
              className={CLASE_CAMPO}
            >
              {zonaSuelta && <option value={zonaActual}>{zonaActual}</option>}
              <optgroup label="Argentina y países limítrofes">
                {ZONAS_DESTACADAS.map((zona) => (
                  <option key={zona.valor} value={zona.valor}>
                    {zona.etiqueta}
                  </option>
                ))}
              </optgroup>
              {zonasDelSistema.length > 0 && (
                <optgroup label="Resto del mundo">
                  {zonasDelSistema.map((zona) => (
                    <option key={zona} value={zona}>
                      {zona.replace(/_/g, " ")}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </Campo>

          <Campo
            id="config-moneda"
            etiqueta="Moneda"
            ayuda="Con esta moneda se muestran los precios, la caja y la seña en tu página de reservas."
          >
            <select
              id="config-moneda"
              value={form.moneda}
              onChange={(e) => cambiarCampo("moneda", e.target.value)}
              disabled={guardando}
              className={CLASE_CAMPO}
            >
              {monedaSuelta && <option value={form.moneda}>{form.moneda}</option>}
              {MONEDAS.map((moneda) => (
                <option key={moneda.valor} value={moneda.valor}>
                  {moneda.etiqueta}
                </option>
              ))}
            </select>
          </Campo>

          {form.moneda !== config.moneda && (
            <p className={`md:col-span-2 ${CLASE_AVISO}`}>
              Cambiar la moneda <strong>no convierte</strong> los precios ya
              cargados: un 15.000 sigue siendo 15.000 y solo cambia el símbolo con
              el que se muestra. Si cambiás de moneda de verdad, revisá la lista de
              precios después de guardar.
            </p>
          )}
        </div>

        {/*
          Antes acá decía "Identificador público: hotel-los-alamos — es el
          nombre con el que tu página web le pide disponibilidad al sistema".
          Era del sistema original, donde el hotel tenía sitio propio. Acá la
          página la hospedamos nosotros y lo que el dueño necesita es la
          dirección entera para compartir, no el pedazo del medio.
        */}
        <div className="mt-6">
          <EnlaceReservas url={config.urlReservas} />
        </div>

        <div className="mt-4 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-600 space-y-1">
          <p>
            La parte <span className="font-mono">{config.slug}</span> de esa
            dirección no se cambia desde acá: si cambiara, los enlaces que ya
            compartiste dejarían de funcionar.
          </p>
          {/*
           * Acá se mostraba `hoteles.plan`, que es un enum trial/basico/pro.
           * Dos cosas estaban mal: se vende un plan único, así que anunciar
           * niveles contradecía la página de precios; y nadie escribía esa
           * columna nunca, así que decía "trial" aunque el hotel viniera
           * pagando hace un año. El estado que vale —prueba, activa, pago
           * rebotado— lo mantienen el webhook y el cron, y se ve en
           * /suscripcion.
           */}
          <p>
            <span className="font-medium text-slate-700">Plan:</span> único, por
            hotel. No hay niveles ni funciones que se destraben pagando más. El
            estado de tu suscripción y el importe se ven en{" "}
            <Link href="/suscripcion" className="text-blue-600 hover:underline font-medium">
              Suscripción
            </Link>
            .
          </p>
        </div>
      </Seccion>

      {/* ─── Reservas y cobro ─── */}

      <Seccion
        icono={Wallet}
        titulo="Reservas y cobro"
        descripcion="Las reglas con las que el sistema cotiza y cierra las reservas."
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Campo
            id="config-sena"
            etiqueta="Adelanto que se le pide al huésped (seña)"
            ayuda={
              Number.isNaN(senaEjemplo)
                ? "Es la parte del total que el huésped tiene que pagar para que la reserva quede confirmada."
                : `Con ${form.porcentajeSena || 0}%, a una reserva de ${formatearMoneda(
                    RESERVA_DE_EJEMPLO,
                    monedaEnPantalla,
                  )} le pedís ${formatearMoneda(
                    RESERVA_DE_EJEMPLO * senaEjemplo,
                    monedaEnPantalla,
                  )} de adelanto. Es lo que le pide tu página de reservas.`
            }
          >
            <div className="relative">
              <IconoCampo icono={Percent} />
              <input
                id="config-sena"
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                step={1}
                value={form.porcentajeSena}
                onChange={(e) => cambiarCampo("porcentajeSena", e.target.value)}
                disabled={guardando}
                className={CLASE_CAMPO_CON_ICONO}
              />
            </div>
          </Campo>

          {/*
            Antes no existía el interruptor: la página de reservas le ofrecía
            "Viajo con mascota" a los huéspedes de todos los hoteles, porque el
            sistema original era de uno solo que sí las recibía. La mayoría no.
            Apagado, la casilla no aparece y el servidor rechaza una reserva
            que venga con mascota igual.
          */}
          <label
            className="md:col-span-2 flex items-start gap-3 cursor-pointer rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5"
          >
            <input
              type="checkbox"
              className="mt-0.5 w-5 h-5 accent-primary-container"
              checked={form.aceptaMascotas}
              onChange={(e) => cambiarCampo("aceptaMascotas", e.target.checked)}
              disabled={guardando}
            />
            <span>
              <span className="block text-sm font-semibold text-slate-800">
                Recibimos mascotas
              </span>
              <span className="block text-xs text-slate-500 mt-0.5">
                Prendido, tu página de reservas le pregunta al huésped si viaja con
                mascota y le suma el extra de abajo. Apagado, ni se lo pregunta.
              </span>
            </span>
          </label>

          {form.aceptaMascotas ? (
          <Campo
            id="config-mascota"
            etiqueta="Extra por mascota, por noche"
            ayuda="Se suma una vez por cada noche cuando el huésped avisa en tu página de reservas que viene con mascota. Cero si no cobrás extra."
          >
            <div className="relative">
              <IconoCampo icono={PawPrint} />
              <input
                id="config-mascota"
                type="number"
                inputMode="decimal"
                min={0}
                step={100}
                value={form.extraMascotaPorNoche}
                onChange={(e) => cambiarCampo("extraMascotaPorNoche", e.target.value)}
                disabled={guardando}
                className={CLASE_CAMPO_CON_ICONO}
              />
            </div>
          </Campo>
          ) : null}

          <Campo
            id="config-checkout"
            etiqueta="Hora de checkout"
            ayuda="A esa hora del hotel, las reservas que terminan ese día se cierran solas y la habitación queda libre para cargar la siguiente."
          >
            <select
              id="config-checkout"
              value={form.horaCheckout}
              onChange={(e) => cambiarCampo("horaCheckout", e.target.value)}
              disabled={guardando}
              className={CLASE_CAMPO}
            >
              {Array.from({ length: 24 }, (_, hora) => (
                <option key={hora} value={String(hora)}>
                  {String(hora).padStart(2, "0")}:00
                </option>
              ))}
            </select>
          </Campo>
        </div>
      </Seccion>

      {/* ─── Datos para transferencias ─── */}

      <Seccion
        icono={Landmark}
        titulo="Datos para transferencias"
        descripcion="A dónde le pedís al huésped que te transfiera la seña."
      >
        <p className="text-sm text-slate-600 mb-6">
          Tu página de reservas le muestra estos datos al huésped apenas confirma
          la reserva. Con cargar <strong>uno solo</strong> (alias o CBU/CVU) ya
          alcanza para que aparezcan; si cargás los dos, muestra los dos. Solo los
          ve quien acaba de reservar: la página los pide con el código de
          confirmación.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Campo
            id="config-alias"
            etiqueta="Alias"
            ayuda="El alias de tu cuenta, tal cual lo escribís en el homebanking. Por ejemplo: hotel.sol.mza"
          >
            <input
              id="config-alias"
              type="text"
              autoComplete="off"
              spellCheck={false}
              maxLength={60}
              placeholder="hotel.sol.mza"
              value={form.pagoAlias}
              onChange={(e) => cambiarCampo("pagoAlias", e.target.value)}
              disabled={guardando}
              className={CLASE_CAMPO}
            />
          </Campo>

          <Campo
            id="config-cbu"
            etiqueta="CBU o CVU"
            ayuda={ayudaCbu(form.pagoCbuCvu)}
          >
            <input
              id="config-cbu"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              spellCheck={false}
              // Tiene que entrar el número CON los separadores del copiar y
              // pegar: un IBAN de 34 caracteres en grupos de cuatro son 42. Con
              // 40 el navegador cortaba la pegada y la cuenta se guardaba
              // incompleta sin que nadie se enterara.
              maxLength={60}
              placeholder="0000003100000000000000"
              value={form.pagoCbuCvu}
              onChange={(e) => cambiarCampo("pagoCbuCvu", e.target.value)}
              disabled={guardando}
              className={`${CLASE_CAMPO} font-mono`}
            />
          </Campo>

          <div className="md:col-span-2">
            <Campo
              id="config-titular"
              etiqueta="Titular de la cuenta"
              ayuda="El nombre que le aparece al huésped al cargar la transferencia. Verlo lo tranquiliza y evita que te escriba para preguntar si está bien."
            >
              <input
                id="config-titular"
                type="text"
                autoComplete="off"
                maxLength={80}
                placeholder="Hotel Sol S.R.L."
                value={form.pagoTitular}
                onChange={(e) => cambiarCampo("pagoTitular", e.target.value)}
                disabled={guardando}
                className={CLASE_CAMPO}
              />
            </Campo>
          </div>
        </div>
      </Seccion>

      {/* ─── WhatsApp de contacto ─── */}

      <Seccion
        icono={MessageCircle}
        titulo="WhatsApp de contacto"
        descripcion="El número por el que te escriben los huéspedes."
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Campo
            id="config-whatsapp"
            etiqueta="Número de WhatsApp del hotel"
            ayuda="Con código de país, sin el 0 ni el 15. Por ejemplo, para un 376 412-3456 de Misiones: 5493764123456. Tu página de reservas lo muestra como botón para que el huésped te escriba."
          >
            <div className="relative">
              <IconoCampo icono={Phone} />
              <input
                id="config-whatsapp"
                type="tel"
                autoComplete="off"
                maxLength={30}
                placeholder="5493764123456"
                value={form.whatsappNumero}
                onChange={(e) => cambiarCampo("whatsappNumero", e.target.value)}
                disabled={guardando}
                className={`${CLASE_CAMPO_CON_ICONO} font-mono`}
              />
            </div>
          </Campo>
        </div>
      </Seccion>

      {/* ─── Guardado ─── */}

      <div className="sticky bottom-4 z-10">
        <div className="bg-white/95 backdrop-blur-sm rounded-2xl shadow-lg border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
          <p className="text-sm text-slate-600">
            {hayCambios
              ? "Tenés cambios sin guardar."
              : "No hay cambios pendientes."}
          </p>

          <div className="flex flex-col sm:flex-row gap-3">
            {hayCambios && (
              <button
                type="button"
                onClick={descartar}
                disabled={guardando}
                className="flex items-center justify-center gap-2 bg-slate-200 hover:bg-slate-300 text-slate-700 px-6 py-3 rounded-xl font-medium transition-all duration-200 disabled:opacity-50"
              >
                <Undo2 className="w-5 h-5" aria-hidden="true" />
                Descartar
              </button>
            )}

            <button
              type="submit"
              disabled={guardando || !hayCambios}
              className="flex items-center justify-center gap-2 bg-green-600 hover:bg-green-700 text-white px-6 py-3 rounded-xl font-medium transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl"
            >
              {guardando ? (
                <LoaderCircle className="w-5 h-5 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="w-5 h-5" aria-hidden="true" />
              )}
              Guardar cambios
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}

/** "14:32" en la zona del hotel. Fuera del componente: no depende de su estado. */
function formatearHora(momento: Date, zonaHoraria: string): string | null {
  try {
    return new Intl.DateTimeFormat("es-AR", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: zonaHoraria,
    }).format(momento);
  } catch {
    // Zona desconocida para este navegador: mejor no decir nada que decir una
    // hora inventada. El servidor igual va a rechazarla al guardar.
    return null;
  }
}
