"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  CalendarClock,
  Check,
  CircleAlert,
  CircleCheckBig,
  CreditCard,
  Eye,
  LoaderCircle,
  Lock,
  RotateCw,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { ConfirmModal } from "@/components/ConfirmModal";
import { Skeleton } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";
import { useSesion } from "@/hooks/useSesion";
import { api, mensajeDeError, ErrorApiCliente } from "@/lib/cliente-api";
import { formatearMoneda } from "@/lib/moneda";
// `import type` se borra en compilación, así que el union sale del núcleo sin
// arrastrar @/lib/suscripcion —y con él @/db— al bundle del navegador. Si
// mañana se agrega un sexto estado, el switch de fichaDe() deja de compilar.
import type { EstadoSuscripcion } from "@/lib/suscripcion";

/*
 * Suscripción del hotel: en qué anda y cómo se paga.
 *
 * Quien abre esta pantalla está casi siempre en uno de dos momentos: quiere
 * empezar a pagar, o algo se rompió y no lo deja cargar una reserva. Por eso
 * cada estado dice tres cosas y en este orden: qué pasa, hasta cuándo, y qué
 * tocar ahora. Sin jerga de facturación: no hay "procesamiento de la
 * transacción", hay "no pudimos cobrar".
 *
 * Tres cuidados que no se aflojan:
 *
 *   - Tiene que funcionar con el hotel SUSPENDIDO, que es justo cuando más se
 *     la necesita. Acá adentro no se llama a ningún endpoint de escritura que
 *     no sea /api/suscripcion, el único que la API deja pasar con la
 *     suscripción caída (`siempreDisponible` en rutaProtegida).
 *
 *   - No se le miente sobre sus datos. No pagar nunca borra nada: pasa a solo
 *     lectura. Eso se dice con todas las letras en cada estado donde aplica,
 *     porque "¿pierdo las reservas?" es la primera pregunta que aparece.
 *
 *   - Volver del proveedor de pago no puede terminar en "no pudimos cobrar".
 *     El estado lo mueve el webhook y puede tardar unos segundos: mientras
 *     tanto la pantalla dice que está confirmando y, sobre todo, dice que NO
 *     pague de nuevo. Un cobro duplicado es peor que una espera.
 */

/* ─────────── contrato con la API ─────────── */

/*
 * Lo que devuelve GET /api/suscripcion.
 *
 * Todo lo que no sea `estado` puede faltar, a propósito: esta pantalla se
 * escribió contra el contrato acordado y no contra la ruta ya construida. Una
 * pantalla de cobro que se rompe entera porque faltó una fecha es peor que una
 * que muestra un dato menos, así que `normalizar()` aguanta las diferencias y
 * cada bloque de texto se banca el null.
 */
type Suscripcion = {
  estado: EstadoSuscripcion;
  /** Fin de lo que tiene hoy (prueba o gracia), tal como lo calcula el núcleo. */
  venceEn: string | null;
  pruebaHasta: string | null;
  finPeriodo: string | null;
  graciaHasta: string | null;
  canceladaEn: string | null;
  /** Congelado al suscribirse: si sube la lista, este hotel sigue pagando lo suyo. */
  montoMensual: number | null;
  moneda: string | null;
  /*
   * Precio vigente para quien todavía no se suscribió. Lo decide el servidor
   * (lib/precio.ts, la misma fuente que usa la landing), NUNCA esta pantalla:
   * si acá dijera un número y allá se cobrara otro, el que la persona ve antes
   * de apretar no sería el que se le termina debitando.
   */
  precioMonto: number | null;
  precioMoneda: string | null;
  /** Si el cobro está configurado del lado del servidor (`hayMercadoPago()`). */
  cobroDisponible: boolean;
};

/*
 * Las dos rutas de escritura. Las dos están declaradas con `siempreDisponible`
 * en rutaProtegida, que es lo que le permite pagar —y darse de baja— a un hotel
 * suspendido.
 *
 * NINGUNA DE LAS DOS LLEVA CUERPO, y no es un detalle de estilo: el POST del
 * alta valida con `z.strictObject({})`, así que cualquier campo que esta
 * pantalla mandara —accion, monto, plan— vuelve como 422 y NADIE PUEDE PAGAR.
 * Del otro lado es a propósito: lo que decide plata no sale del cliente. Acá lo
 * único que hay que hacer es no mandar nada.
 *
 * La baja es una ruta aparte (`/api/suscripcion/cancelar`), no una acción del
 * mismo endpoint: mandarle `{accion:"cancelar"}` al alta no da de baja nada.
 */
const RUTA_SUSCRIPCION = "/api/suscripcion";
const RUTA_BAJA = "/api/suscripcion/cancelar";

/* ─────────── constantes ─────────── */

/*
 * Qué incluye. Es la misma lista de la página pública, con las mismas dos
 * aclaraciones: WhatsApp y las reservas desde el sitio del hotel necesitan una
 * conexión inicial.
 */
const INCLUIDO = [
  "Reservas, calendario, check-in y check-out",
  "Restobar: pedidos y ticket térmico",
  "Stock, gastos y caja del día",
  "Precios por temporada y por ocupación",
  "Clientes y actividades",
  "Analytics del hotel",
  "Usuarios de recepción sin límite",
  "Chatbot de WhatsApp (requiere conexión)",
  "Reservas desde tu sitio web (requiere conexión)",
];

/*
 * Salida de emergencia. Es el mismo mail que el pie de la página pública, y
 * arrastra la misma deuda: cuando ese se cambie por soporte@<dominio>, este
 * también.
 */
const MAIL_SOPORTE = "santinomartins539@gmail.com";

/*
 * Se escribe como Record<EstadoSuscripcion, true> y no como una lista de
 * strings a propósito: así el día que se agregue un sexto estado al enum de la
 * base, esto deja de compilar. Con una lista suelta seguiría compilando y el
 * hotel que cayera en el estado nuevo vería "no pudimos leer tu suscripción"
 * en la única pantalla desde la que puede pagar.
 */
const ESTADOS: Record<EstadoSuscripcion, true> = {
  prueba: true,
  activa: true,
  pago_fallido: true,
  suspendida: true,
  cancelada: true,
};

/* ─────────── lectura de la respuesta ─────────── */

function esEstado(valor: unknown): valor is EstadoSuscripcion {
  // Se compara contra `true` y no se usa `in`: `"toString" in ESTADOS` da true
  // por la cadena de prototipos, y ese estado inventado se colaría hasta el
  // switch de fichaDe(), que no tiene rama para él y devolvería undefined.
  return (
    typeof valor === "string" &&
    ESTADOS[valor as EstadoSuscripcion] === true
  );
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor !== "" ? valor : null;
}

function numero(valor: unknown): number | null {
  return typeof valor === "number" && Number.isFinite(valor) ? valor : null;
}

function objeto(valor: unknown): Record<string, unknown> {
  return valor !== null && typeof valor === "object"
    ? (valor as Record<string, unknown>)
    : {};
}

/**
 * De lo que devolvió la API a lo que dibuja la pantalla.
 *
 * Acepta el objeto plano y también `{ suscripcion, acceso }`: son las dos
 * formas razonables de devolver esto y no vale la pena que la pantalla de
 * cobro quede en blanco porque del otro lado se eligió la otra.
 *
 * `acceso` pisa a `suscripcion` porque es lo que ya pasó por evaluarAcceso():
 * una prueba vencida figura "prueba" en la fila de la base y "suspendida" en el
 * acceso, y lo segundo es lo que la persona está viviendo del otro lado de la
 * pantalla. Devuelve null si no hay un estado reconocible; el que llama lo
 * muestra como "no pudimos leerlo", que es distinto de "estás mal".
 */
function normalizar(bruto: unknown): Suscripcion | null {
  if (bruto === null || typeof bruto !== "object") return null;

  const raiz = objeto(bruto);
  const campos = { ...raiz, ...objeto(raiz.suscripcion), ...objeto(raiz.acceso) };

  if (!esEstado(campos.estado)) return null;

  // El precio de lista puede venir anidado (`precio: { monto, moneda }`) o
  // plano. Las dos son formas razonables y ninguna vale una pantalla rota.
  const precio = objeto(campos.precio);

  return {
    estado: campos.estado,
    venceEn: texto(campos.venceEn),
    pruebaHasta: texto(campos.pruebaHasta),
    finPeriodo: texto(campos.finPeriodo),
    graciaHasta: texto(campos.graciaHasta),
    canceladaEn: texto(campos.canceladaEn),
    montoMensual: numero(campos.montoMensual),
    moneda: texto(campos.moneda),
    precioMonto: numero(precio.monto) ?? numero(campos.precioMensual),
    precioMoneda: texto(precio.moneda) ?? texto(campos.precioMoneda),
    /*
     * El servidor avisa si el cobro está configurado (falta MP_ACCESS_TOKEN ⇒
     * todo POST de alta devuelve 503). Que falte el campo significa "no
     * sabemos", y ahí se ofrece el botón igual: esconderlo por un campo que no
     * vino sería dejar sin pagar a un hotel que sí puede.
     */
    cobroDisponible: campos.cobroDisponible !== false,
  };
}

/**
 * A dónde mandar a la persona a pagar.
 *
 * El nombre que devuelve POST /api/suscripcion es `init_point`, tal cual lo
 * llama Mercado Pago; los otros tres se aceptan por tolerancia. Ojo con esto:
 * si acá no está el nombre real, `destino` queda en null, la pantalla NO navega
 * al checkout y encima le dice a la persona que salió todo bien —con un
 * preapproval ya creado del otro lado y nada pagado.
 *
 * Se exige https:// antes de mover el navegador: una respuesta de la API no
 * debería poder mandar a nadie a un `javascript:`. No verifica el dominio, así
 * que esto NO es una defensa contra un redirect abierto: es la API propia la
 * que se está creyendo.
 */
function urlDePago(respuesta: unknown): string | null {
  const campos = objeto(respuesta);
  const bruta =
    texto(campos.init_point) ??
    texto(campos.initPoint) ??
    texto(campos.urlPago) ??
    texto(campos.url);

  if (bruta === null) return null;
  return bruta.startsWith("https://") ? bruta : null;
}

/* ─────────── fechas y plata ─────────── */

function aFecha(iso: string | null): Date | null {
  if (!iso) return null;
  const fecha = new Date(iso);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

/*
 * Mismo redondeo hacia arriba que diasHasta() en el núcleo. Tiene que dar
 * igual: si la pantalla dijera 4 días y el aviso del panel 5, el hotel no sabe
 * a cuál creerle justo cuando la cuenta importa.
 */
function diasHasta(fecha: Date | null, ahora: Date): number | null {
  if (!fecha) return null;
  return Math.max(0, Math.ceil((fecha.getTime() - ahora.getTime()) / 86_400_000));
}

function enDias(dias: number): string {
  return `${dias} ${dias === 1 ? "día" : "días"}`;
}

/** La fecha que importa según el estado, con lo que haya venido. */
function fechaClave(s: Suscripcion): string | null {
  if (s.venceEn) return s.venceEn;
  switch (s.estado) {
    case "prueba":
      return s.pruebaHasta;
    case "activa":
      return s.finPeriodo;
    case "pago_fallido":
      return s.graciaHasta;
    default:
      return null;
  }
}

/**
 * Un importe con su moneda, o null si no se sabe con certeza cuál es.
 *
 * NUNCA se adivina la moneda. Entre ARS y USD hay cien veces de diferencia:
 * mostrar "25.000" con el código equivocado —o con uno puesto por defecto
 * porque el campo no vino— no es un detalle de formato, es prometer un precio
 * que no es el que se debita. Si el servidor no dijo la moneda, esta pantalla
 * no dice el número: dice que el importe se confirma antes de cobrar.
 */
function importe(monto: number | null, moneda: string | null): string | null {
  if (monto === null || monto <= 0 || moneda === null) return null;

  try {
    // El código va al lado del importe a propósito: "$ 30" no distingue
    // dólares de pesos.
    return `${formatearMoneda(monto, moneda)} ${moneda}`;
  } catch {
    // Intl revienta con un código de moneda que no conoce. Un número crudo se
    // entiende igual; una pantalla de cobro caída, no.
    return `${monto} ${moneda}`;
  }
}

/**
 * Lo que cuesta activar hoy, según el servidor.
 *
 * No hay precio de lista escrito acá a mano. Lo hubo ("USD 30", copiado de la
 * landing) y era una promesa falsa: mientras tanto el servidor cobraba en
 * pesos. Hoy el importe y la moneda salen los dos de lib/precio.ts, que es
 * también de donde los lee la landing. Una pantalla de cobro que inventa un
 * número cuando el servidor no lo mandó es exactamente cómo se genera un
 * reclamo.
 */
function precioTexto(s: Suscripcion): string | null {
  return importe(s.precioMonto, s.precioMoneda);
}

/**
 * Lo que paga este hotel.
 *
 * `montoMensual` queda congelado al suscribirse: el que ya está adentro tiene
 * que ver lo que efectivamente se le cobra, no lo que dice la lista de hoy.
 */
function montoMensualTexto(s: Suscripcion): string | null {
  return importe(s.montoMensual, s.moneda) ?? precioTexto(s);
}

/** "$ 25.000 ARS por mes", o null si no hay un importe confiable que mostrar. */
function porMes(valor: string | null): string | null {
  return valor === null ? null : `${valor} por mes`;
}

/**
 * Un dato de la grilla, o ninguno si no hay valor.
 *
 * Se usa con spread. Un recuadro que dice "Se cobra por mes: —" en una pantalla
 * de cobro no informa nada y encima asusta.
 */
function dato(etiqueta: string, valor: string | null): Dato[] {
  return valor === null ? [] : [{ etiqueta, valor }];
}

/**
 * Formateador de fecha larga en la zona del hotel.
 *
 * Si la zona guardada no la conoce este navegador, cae en la del dispositivo:
 * un día corrido es mejor que una excepción que deja la pantalla en blanco.
 */
function formateadorDeFecha(zona: string): Intl.DateTimeFormat {
  const opciones: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: "long",
    year: "numeric",
  };
  try {
    return new Intl.DateTimeFormat("es-AR", { ...opciones, timeZone: zona });
  } catch {
    return new Intl.DateTimeFormat("es-AR", opciones);
  }
}

/* ─────────── qué se muestra en cada estado ─────────── */

type Tono = "info" | "ok" | "aviso" | "peligro" | "neutro";

type Dato = { etiqueta: string; valor: string };

type Ficha = {
  tono: Tono;
  icono: LucideIcon;
  insignia: string;
  titulo: string;
  cuerpo: ReactNode;
  datos: Dato[];
  /** Pasos concretos, para cuando algo está mal y hay que decir qué hacer. */
  pasos?: string[];
  principal?: { etiqueta: string; rojo?: boolean };
  ofrecerBaja?: boolean;
};

/**
 * El contenido de la tarjeta de arriba, por estado.
 *
 * Está todo junto acá y no repartido en el JSX para que el texto se pueda leer
 * de corrido y revisar como se revisa un texto: cinco situaciones, una al lado
 * de la otra.
 */
function fichaDe(
  s: Suscripcion,
  ahora: Date,
  fecha: (iso: string | null) => string | null,
): Ficha {
  const precio = precioTexto(s);
  const monto = montoMensualTexto(s);
  const cuando = fecha(fechaClave(s));
  const dias = diasHasta(aFecha(fechaClave(s)), ahora);

  switch (s.estado) {
    case "prueba":
      return {
        tono: "info",
        icono: CalendarClock,
        insignia: "Prueba gratis",
        titulo:
          dias === null
            ? "Estás probando el sistema"
            : dias === 0
              ? "Hoy se termina la prueba"
              : `Te ${dias === 1 ? "queda" : "quedan"} ${enDias(dias)} de prueba`,
        cuerpo: (
          <>
            <p>
              Podés usar todo el sistema sin pagar nada
              {cuando ? ` hasta el ${cuando}` : ""}. No hace falta cargar la
              tarjeta hasta que quieras activar.
            </p>
            <p>
              {precio
                ? `Cuando termine la prueba, la suscripción cuesta ${precio} por mes.`
                : "Cuando termine la prueba hay que activar la suscripción; el importe te lo confirmamos antes de cobrarte."}{" "}
              Si no la activás, no perdés nada de lo que cargaste: el sistema
              queda para consultar —vas a seguir viendo todas tus reservas—
              hasta que la actives.
            </p>
          </>
        ),
        datos: [
          ...(cuando ? [{ etiqueta: "La prueba termina el", valor: cuando }] : []),
          ...dato("Desde ese día se cobra", porMes(precio)),
        ],
        principal: { etiqueta: "Activar suscripción" },
      };

    case "activa":
      return {
        tono: "ok",
        icono: CircleCheckBig,
        insignia: "Al día",
        titulo: "La suscripción está activa",
        cuerpo: (
          <>
            <p>
              {cuando ? `Está paga hasta el ${cuando}. Ese día se` : "Se"}{" "}
              renueva sola
              {monto
                ? ` y se cobra ${monto} al medio de pago que dejaste.`
                : " con el medio de pago que dejaste."}
            </p>
            <p>Está todo en orden: no tenés que hacer nada acá.</p>
          </>
        ),
        datos: [
          ...(cuando ? [{ etiqueta: "Paga hasta el", valor: cuando }] : []),
          ...dato("Se cobra por mes", monto),
        ],
        ofrecerBaja: true,
      };

    case "pago_fallido":
      return {
        tono: "peligro",
        icono: TriangleAlert,
        insignia: "Hay que resolverlo",
        titulo: "No pudimos cobrar la suscripción",
        cuerpo: (
          <>
            <p>
              El cobro de este mes no salió. Casi siempre es la tarjeta: vencida,
              sin límite disponible, o el banco que frenó el débito automático.
            </p>
            <p>
              {dias !== null && dias > 0 ? (
                <>
                  Podés seguir trabajando normal{" "}
                  <strong>{enDias(dias)} más</strong>
                  {cuando ? `, hasta el ${cuando}` : ""}. Pasada esa fecha el
                  sistema queda para consultar: vas a poder ver todo lo cargado,
                  pero no cargar reservas, pedidos ni gastos nuevos.
                </>
              ) : (
                <>
                  El plazo para resolverlo se está terminando. Cuando se acabe,
                  el sistema queda para consultar: vas a poder ver todo lo
                  cargado, pero no cargar reservas, pedidos ni gastos nuevos.
                </>
              )}
            </p>
            <p className="font-medium text-slate-800">
              Tus datos no se tocan. Nada se borra ni se pierde.
            </p>
          </>
        ),
        datos: [
          ...(cuando
            ? [
                {
                  etiqueta: "Podés cargar normal hasta el",
                  valor:
                    dias !== null && dias > 0
                      ? `${cuando} (${enDias(dias)})`
                      : cuando,
                },
              ]
            : []),
          ...dato("Importe de la suscripción", monto),
        ],
        pasos: [
          "Fijate que la tarjeta esté vigente y con límite disponible.",
          "Tocá «Reintentar el pago»: te lleva al proveedor y ahí confirmás la misma tarjeta o cargás otra.",
          "Si el banco la sigue rechazando, llamalos: a veces frenan los débitos automáticos por seguridad y se destraba con un llamado.",
        ],
        principal: { etiqueta: "Reintentar el pago", rojo: true },
      };

    case "suspendida": {
      /*
       * Dos caminos llegan acá y no se le dice lo mismo a los dos. A quien se
       * le venció la prueba nunca se le cobró nada: decirle "la suscripción no
       * está al día" suena a que debe plata que nadie le pidió.
       *
       * Se exige `pruebaHasta` presente y no sólo la ausencia de los datos de
       * cobro: si la API devolviera menos campos de los acordados, la ausencia
       * sola daría "se terminó la prueba" a un hotel que pagó ocho meses.
       */
      const nuncaPago =
        s.pruebaHasta !== null && s.finPeriodo === null && s.montoMensual === null;

      return {
        tono: "aviso",
        icono: Lock,
        insignia: "Solo lectura",
        titulo: nuncaPago
          ? "Se terminó la prueba: podés consultar, pero no cargar"
          : "Podés consultar, pero no cargar",
        cuerpo: (
          <>
            <p>
              {nuncaPago
                ? "Se terminó la prueba gratis, así que el sistema quedó en modo consulta."
                : "La suscripción no está al día, así que el sistema quedó en modo consulta."}{" "}
              Podés entrar y ver todo: reservas, clientes, pedidos, stock y caja
              siguen ahí, completos.
            </p>
            <p>
              Lo que no se puede hasta activarla es cargar cosas nuevas ni
              modificar: una reserva, un pedido del restobar, un gasto.
            </p>
            <p>
              Ni bien se acredite el pago se libera solo. Puede tardar un minuto
              en volver a habilitarse.
            </p>
          </>
        ),
        datos: dato("Para volver a cargar", porMes(precio)),
        principal: { etiqueta: "Activar suscripción" },
      };
    }

    case "cancelada":
      return {
        tono: "neutro",
        icono: CircleAlert,
        insignia: "Dada de baja",
        titulo: "La suscripción está dada de baja",
        cuerpo: (
          <>
            <p>No se te va a cobrar más.</p>
            <p>
              Tus datos siguen acá: reservas, clientes, pedidos, stock y caja.
              Podés entrar a consultarlos cuando quieras, no hay ningún plazo
              después del cual se borren.
            </p>
            <p>
              Para volver a cargar cosas nuevas hay que activarla de nuevo.
              Cuando vuelvas, seguís exactamente donde dejaste.
            </p>
          </>
        ),
        datos: [
          ...dato("Diste de baja el", fecha(s.canceladaEn)),
          ...dato("Volver a activar cuesta", porMes(precio)),
        ],
        principal: { etiqueta: "Volver a activar" },
      };
  }
}

/* ─────────── piezas visuales ─────────── */

const CLASES_TONO: Record<
  Tono,
  { tarjeta: string; icono: string; insignia: string }
> = {
  ok: {
    tarjeta: "border-green-200",
    icono: "bg-green-100 text-green-600",
    insignia: "bg-green-50 text-green-700 border-green-200",
  },
  info: {
    tarjeta: "border-blue-200",
    icono: "bg-blue-100 text-blue-600",
    insignia: "bg-blue-50 text-blue-700 border-blue-200",
  },
  aviso: {
    tarjeta: "border-amber-300 ring-4 ring-amber-50",
    icono: "bg-amber-100 text-amber-600",
    insignia: "bg-amber-50 text-amber-800 border-amber-200",
  },
  peligro: {
    tarjeta: "border-red-300 ring-4 ring-red-50",
    icono: "bg-red-100 text-red-600",
    insignia: "bg-red-50 text-red-700 border-red-200",
  },
  neutro: {
    tarjeta: "border-slate-200",
    icono: "bg-slate-100 text-slate-600",
    insignia: "bg-slate-100 text-slate-600 border-slate-200",
  },
};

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

function EsqueletoSuscripcion() {
  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200 space-y-4">
        <div className="flex items-center gap-3">
          <Skeleton className="h-11 w-11" redondeo="rounded-xl" />
          <div className="space-y-2">
            <Skeleton className="h-5 w-56" />
            <Skeleton className="h-3 w-40" />
          </div>
        </div>
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-4/5" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Skeleton className="h-16" redondeo="rounded-xl" />
          <Skeleton className="h-16" redondeo="rounded-xl" />
        </div>
        <Skeleton className="h-12 w-52" redondeo="rounded-xl" />
      </div>
      <div className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200 space-y-3">
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-2/3" />
      </div>
    </div>
  );
}

/* ─────────── vuelta del proveedor de pago ─────────── */

/*
 * Mercado Pago devuelve al dueño a /suscripcion?vuelta=mercadopago (el back_url
 * que arma lib/mercadopago.ts). Entre que autorizó el débito y que el webhook
 * mueve el estado pasan segundos, a veces algo más.
 *
 * Sin esto, quien acaba de pagar vuelve a una pantalla que le sigue diciendo
 * "no pudimos cobrar la suscripción" y el reflejo es pagar otra vez. Un cobro
 * duplicado se devuelve, pero primero hay que enterarse, y mientras tanto el
 * hotel ya desconfía del sistema con el que trabaja todos los días.
 */
type FaseVuelta = "no" | "confirmando" | "listo" | "sin-novedad";

/** Seis relecturas cada tres segundos: unos 20 s, que es lo que suele tardar. */
const INTENTOS_VUELTA = 6;
const MS_ENTRE_INTENTOS = 3_000;

/* ─────────── pantalla ─────────── */

type ModoCarga = "inicial" | "manual" | "fondo";

export default function PaginaSuscripcion() {
  const toast = useToast();
  const { hotel } = useSesion();

  const [suscripcion, setSuscripcion] = useState<Suscripcion | null>(null);
  const [cargando, setCargando] = useState(true);
  const [actualizando, setActualizando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pagando, setPagando] = useState(false);
  const [confirmarBaja, setConfirmarBaja] = useState(false);
  const [vuelta, setVuelta] = useState<FaseVuelta>("no");

  const montado = useRef(true);
  const ultimaLectura = useRef(0);

  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  /*
   * El reloj se arranca después de montar. En el servidor no hay forma de saber
   * qué hora es en el navegador, y calcular los días restantes durante el render
   * del servidor dejaría el HTML distinto del primer render del cliente.
   */
  const [ahora, setAhora] = useState<Date | null>(null);

  useEffect(() => {
    setAhora(new Date());
    const reloj = setInterval(() => setAhora(new Date()), 60_000);
    return () => clearInterval(reloj);
  }, []);

  /* ── datos ── */

  const cargar = useCallback(
    async (modo: ModoCarga = "inicial") => {
      if (modo === "inicial") setCargando(true);
      else setActualizando(true);

      try {
        const datos = await api.get<unknown>(RUTA_SUSCRIPCION);
        if (!montado.current) return;

        const normalizada = normalizar(datos);
        if (!normalizada) {
          // Respondió, pero con algo que no sabemos leer. No es lo mismo que
          // "estás mal": se dice que no lo pudimos leer y se ofrece reintentar.
          throw new Error("No pudimos leer el estado de tu suscripción");
        }

        setSuscripcion(normalizada);
        setError(null);
        ultimaLectura.current = Date.now();
      } catch (e) {
        if (!montado.current) return;
        const mensaje = mensajeDeError(
          e,
          "No pudimos leer el estado de tu suscripción",
        );

        if (modo === "inicial") {
          setSuscripcion(null);
          setError(mensaje);
        } else if (modo === "manual") {
          // Ya hay algo en pantalla: pisarlo con un error sería esconder
          // información que sigue siendo válida.
          toast.error(mensaje);
        }
        // "fondo" no dice nada: son relecturas que nadie pidió y que se
        // reintentan solas. Un toast por cada una sería ruido puro.
      } finally {
        if (montado.current) {
          setCargando(false);
          setActualizando(false);
        }
      }
    },
    [toast],
  );

  useEffect(() => {
    void cargar();
  }, [cargar]);

  /*
   * Se vuelve a leer al volver a la pestaña.
   *
   * El caso real: la persona se fue a pagar al proveedor, vuelve, y esta
   * pantalla seguiría diciendo "no pudimos cobrar" hasta que se le ocurra
   * recargar. La ventana de 10 segundos evita releer por cada alt-tab.
   */
  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - ultimaLectura.current < 10_000) return;
      void cargar("fondo");
    };
    document.addEventListener("visibilitychange", alVolver);
    return () => document.removeEventListener("visibilitychange", alVolver);
  }, [cargar]);

  /* ── vuelta del proveedor ── */

  /*
   * El parámetro se lee de window.location y no con useSearchParams(), igual
   * que en /login y /restablecer: así no hay que envolver la pantalla en un
   * <Suspense> sólo para mirar un query param una vez.
   */
  useEffect(() => {
    const parametros = new URLSearchParams(window.location.search);

    /*
     * Dos señales, porque una sola no alcanza:
     *
     *   - `vuelta=mercadopago`, que lo agrega urlDeRetorno() en
     *     /api/suscripcion al armar el back_url. Es la nuestra y la que manda.
     *   - `preapproval_id`, que lo cuelga Mercado Pago al redirigir. Es de
     *     ellos, así que puede cambiar sin avisar, pero si un día el back_url
     *     se arma sin nuestro parámetro esto sigue tapando el agujero.
     *
     * El agujero importa: sin ninguna de las dos, quien acaba de autorizar el
     * débito vuelve a una pantalla que le sigue diciendo "no pudimos cobrar" y
     * el reflejo es pagar otra vez.
     */
    const volvio =
      parametros.get("vuelta") === "mercadopago" ||
      parametros.has("preapproval_id");

    if (!volvio) return;

    // Se saca de la URL: si no, un F5 media hora después vuelve a mostrar el
    // cartel de "estamos confirmando" sobre un estado que ya está resuelto.
    parametros.delete("vuelta");
    parametros.delete("preapproval_id");
    const resto = parametros.toString();
    window.history.replaceState(
      null,
      "",
      window.location.pathname + (resto ? `?${resto}` : ""),
    );

    setVuelta("confirmando");
  }, []);

  useEffect(() => {
    if (vuelta !== "confirmando") return;

    let intentos = 0;
    const tic = setInterval(() => {
      intentos++;
      void cargar("fondo");
      if (intentos >= INTENTOS_VUELTA) {
        clearInterval(tic);
        // Puede haber quedado en "listo" mientras corría: no se pisa.
        setVuelta((fase) => (fase === "confirmando" ? "sin-novedad" : fase));
      }
    }, MS_ENTRE_INTENTOS);

    return () => clearInterval(tic);
  }, [vuelta, cargar]);

  // Ni bien el estado deja de ser un problema, se corta la espera.
  useEffect(() => {
    if (vuelta !== "confirmando" && vuelta !== "sin-novedad") return;
    if (suscripcion?.estado === "activa") setVuelta("listo");
  }, [vuelta, suscripcion?.estado]);

  /* ── fechas ── */

  // La zona del hotel; hasta que responde la sesión, la del dispositivo.
  const zona =
    hotel?.zonaHoraria ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

  const formato = useMemo(() => formateadorDeFecha(zona), [zona]);

  const fecha = useCallback(
    (iso: string | null): string | null => {
      const valor = aFecha(iso);
      return valor ? formato.format(valor) : null;
    },
    [formato],
  );

  /* ── acciones ── */

  const pagar = async () => {
    if (pagando) return;
    setPagando(true);
    try {
      // Sin cuerpo: el servidor valida con strictObject({}) y cualquier campo
      // de más vuelve 422. Ver RUTA_SUSCRIPCION.
      const respuesta = await api.post<unknown>(RUTA_SUSCRIPCION);
      const destino = urlDePago(respuesta);

      if (destino) {
        // Se va del sistema a la página del proveedor. No se limpia estado
        // porque la pestaña deja de ser nuestra.
        window.location.assign(destino);
        return;
      }

      /*
       * Respondió 2xx pero sin enlace de checkout. Del otro lado eso no debería
       * pasar (o devuelve init_point, o corta con error), así que acá NO se
       * felicita a nadie: quedó un alta empezada en el proveedor y ni un peso
       * pagado. Decirle "listo" es la forma más cara de equivocarse — se va
       * tranquilo y el mes que viene descubre que nunca se activó.
       */
      await cargar("manual");
      if (montado.current) {
        toast.error(
          "No pudimos abrir la página de pago. Probá de nuevo; si vuelve a " +
            `pasar, escribinos a ${MAIL_SOPORTE}.`,
        );
      }
    } catch (e) {
      if (montado.current) toast.error(mensajeDeErrorDePago(e));
    } finally {
      if (montado.current) setPagando(false);
    }
  };

  /*
   * La baja la maneja el ConfirmModal: espera la promesa, y si el servidor
   * rechaza, el diálogo queda abierto con el mensaje en vez de cerrarse como si
   * hubiera salido bien.
   */
  const darDeBaja = async () => {
    // Ruta propia y sin cuerpo. Mandarle `{accion:"cancelar"}` al alta no daba
    // de baja nada: lo rechazaba con 422 y, si hubiera pasado, habría creado un
    // preapproval nuevo en vez de cancelar el que hay.
    await api.post(RUTA_BAJA);
    await cargar("manual");
    if (montado.current) {
      toast.success("Dimos de baja la suscripción. Tus datos quedan como están.");
    }
  };

  /* ── render ── */

  if (cargando || ahora === null) {
    return (
      <div className="max-w-3xl mx-auto">
        <EsqueletoSuscripcion />
      </div>
    );
  }

  if (error || !suscripcion) {
    return (
      <div className="max-w-3xl mx-auto space-y-4">
        {/*
         * El cartel de la vuelta va TAMBIÉN acá, y no sólo en el camino feliz.
         * Justo cuando la lectura del estado falla es cuando alguien que acaba
         * de pagar más necesita leer "no lo pagues de nuevo": si sólo ve el
         * error rojo, el reflejo es volver a la tarjeta.
         */}
        {vuelta !== "no" && (
          <AvisoVuelta fase={vuelta} alCerrar={() => setVuelta("no")} />
        )}
        <div
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center gap-3 bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3"
        >
          <CircleAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span className="text-sm font-medium flex-1">
            {error ?? "No pudimos leer el estado de tu suscripción"}
          </span>
          <button
            type="button"
            onClick={() => void cargar()}
            className="self-start sm:self-auto bg-white hover:bg-red-100 text-red-700 font-semibold text-xs px-3 py-1.5 rounded-lg border border-red-200 transition-colors"
          >
            Reintentar
          </button>
        </div>
        <p className="text-sm text-slate-600">
          Esto es un problema para leer el dato, no un problema con tu pago: si
          estabas al día, seguís al día y el sistema sigue funcionando igual. Si
          insiste, escribinos a{" "}
          <a
            href={`mailto:${MAIL_SOPORTE}`}
            className="font-medium text-slate-800 underline underline-offset-2"
          >
            {MAIL_SOPORTE}
          </a>
          .
        </p>
      </div>
    );
  }

  const ficha = fichaDe(suscripcion, ahora, fecha);
  const tono = CLASES_TONO[ficha.tono];
  const Icono = ficha.icono;

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* ─── Vuelta del proveedor de pago ─── */}

      {vuelta !== "no" && (
        <AvisoVuelta fase={vuelta} alCerrar={() => setVuelta("no")} />
      )}

      {/* ─── Estado y acción ─── */}

      <section
        className={`bg-white rounded-2xl shadow-lg p-6 border ${tono.tarjeta}`}
        aria-live="polite"
      >
        <div className="flex items-start gap-3">
          <div className={`p-2.5 rounded-xl shrink-0 ${tono.icono}`}>
            <Icono className="w-6 h-6" aria-hidden="true" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-full border text-xs font-medium ${tono.insignia}`}
              >
                {ficha.insignia}
              </span>
              <button
                type="button"
                onClick={() => void cargar("manual")}
                disabled={actualizando}
                className="ml-auto inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-700 disabled:opacity-50 transition-colors"
              >
                <RotateCw
                  className={`w-3.5 h-3.5 ${actualizando ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                Actualizar
              </button>
            </div>

            <h2 className="mt-2 text-xl font-bold text-slate-800">
              {ficha.titulo}
            </h2>

            <div className="mt-2 space-y-2 text-sm text-slate-600 leading-relaxed">
              {ficha.cuerpo}
            </div>
          </div>
        </div>

        {ficha.datos.length > 0 && (
          <dl className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {ficha.datos.map((fila) => (
              <div
                key={fila.etiqueta}
                className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3"
              >
                <dt className="text-xs text-slate-500">{fila.etiqueta}</dt>
                <dd className="text-sm font-semibold text-slate-800 mt-0.5">
                  {fila.valor}
                </dd>
              </div>
            ))}
          </dl>
        )}

        {ficha.pasos && (
          <div className="mt-5 bg-slate-50 border border-slate-200 rounded-xl px-4 py-4">
            <p className="text-sm font-semibold text-slate-800 mb-3">
              Qué hacer, en orden
            </p>
            <ol className="space-y-2.5">
              {ficha.pasos.map((paso, indice) => (
                <li key={paso} className="flex items-start gap-3">
                  <span className="shrink-0 w-6 h-6 rounded-full bg-white border border-slate-300 text-slate-700 text-xs font-semibold flex items-center justify-center">
                    {indice + 1}
                  </span>
                  <span className="text-sm text-slate-600 leading-relaxed">
                    {paso}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}

        {/*
         * El servidor avisa que el cobro no está configurado (falta el token
         * del proveedor). Ofrecer igual el botón sería mandar a alguien contra
         * un 503 y dejarlo con la sensación de que el que hizo algo mal fue él.
         */}
        {ficha.principal && !suscripcion.cobroDisponible && (
          <div className="mt-6 bg-amber-50 border border-amber-200 rounded-xl px-4 py-4 text-sm text-amber-900">
            <p className="font-semibold">
              El pago online todavía no está habilitado de nuestro lado
            </p>
            <p className="mt-1">
              No es nada tuyo y no estás perdiendo nada mientras tanto.
              Escribinos a{" "}
              <a
                href={`mailto:${MAIL_SOPORTE}`}
                className="underline underline-offset-2 font-medium"
              >
                {MAIL_SOPORTE}
              </a>{" "}
              y lo activamos nosotros.
            </p>
          </div>
        )}

        {((ficha.principal && suscripcion.cobroDisponible) ||
          ficha.ofrecerBaja) && (
          <div className="mt-6 flex flex-col sm:flex-row sm:items-center gap-4">
            {ficha.principal && suscripcion.cobroDisponible && (
              <div>
                <button
                  type="button"
                  onClick={() => void pagar()}
                  disabled={pagando}
                  className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-semibold text-white transition-all duration-200 shadow-lg hover:shadow-xl disabled:opacity-50 disabled:cursor-not-allowed ${
                    ficha.principal.rojo
                      ? "bg-red-600 hover:bg-red-700"
                      : "bg-green-600 hover:bg-green-700"
                  }`}
                >
                  {pagando ? (
                    <LoaderCircle
                      className="w-5 h-5 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <CreditCard className="w-5 h-5" aria-hidden="true" />
                  )}
                  {pagando ? "Abriendo el pago…" : ficha.principal.etiqueta}
                </button>
                <p className="text-xs text-slate-500 mt-2">
                  Te lleva a la página del proveedor de pago para cargar la
                  tarjeta. El sistema se libera solo cuando el pago se acredita.
                </p>
              </div>
            )}

            {ficha.ofrecerBaja && (
              <button
                type="button"
                onClick={() => setConfirmarBaja(true)}
                disabled={pagando}
                className="sm:ml-auto self-start text-sm font-medium text-slate-500 hover:text-slate-700 underline underline-offset-4 disabled:opacity-50 transition-colors"
              >
                Dar de baja la suscripción
              </button>
            )}
          </div>
        )}
      </section>

      {/* ─── Qué incluye ─── */}

      <Seccion
        icono={CreditCard}
        titulo={
          precioTexto(suscripcion)
            ? `Plan único: ${precioTexto(suscripcion)} por mes, por hotel`
            : "Plan único, por hotel"
        }
        descripcion="No hay niveles ni funciones que se destraban pagando más. Está todo adentro."
      >
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
          {INCLUIDO.map((item) => (
            <li key={item} className="flex items-start gap-2.5 text-sm text-slate-700">
              <Check
                className="w-4 h-4 text-green-600 mt-0.5 shrink-0"
                aria-hidden="true"
              />
              {item}
            </li>
          ))}
        </ul>

        <p className="text-xs text-slate-500 mt-5">
          Se cobra por hotel: si administrás más de uno, cada uno tiene su
          suscripción. Sin permanencia mínima, se da de baja desde esta misma
          pantalla.
        </p>
      </Seccion>

      {/* ─── Qué pasa si no se paga ─── */}

      <Seccion
        icono={ShieldCheck}
        titulo="Qué pasa si un mes no se paga"
        descripcion="Para que no te agarre de sorpresa un martes a las 8 de la mañana."
      >
        <ul className="space-y-4">
          <li className="flex items-start gap-3">
            <Eye className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-sm text-slate-600 leading-relaxed">
              <span className="font-medium text-slate-800">
                Nunca perdés el acceso a tus datos.
              </span>{" "}
              Reservas, clientes, pedidos, stock y caja se siguen viendo siempre.
              No se borra nada.
            </p>
          </li>
          <li className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-sm text-slate-600 leading-relaxed">
              <span className="font-medium text-slate-800">
                Lo que se corta es cargar cosas nuevas.
              </span>{" "}
              Una reserva, un pedido del restobar, un gasto: eso queda bloqueado
              hasta que la suscripción vuelva a estar al día.
            </p>
          </li>
          <li className="flex items-start gap-3">
            <CalendarClock
              className="w-5 h-5 text-slate-400 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <p className="text-sm text-slate-600 leading-relaxed">
              <span className="font-medium text-slate-800">
                Primero hay una semana de margen.
              </span>{" "}
              Si un cobro rebota, te avisamos y seguís trabajando normal unos
              días antes de que el sistema pase a solo lectura.
            </p>
          </li>
          <li className="flex items-start gap-3">
            <CircleCheckBig
              className="w-5 h-5 text-slate-400 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <p className="text-sm text-slate-600 leading-relaxed">
              <span className="font-medium text-slate-800">
                Al pagar, vuelve todo solo.
              </span>{" "}
              No hay que reconfigurar nada ni llamar a nadie: seguís donde
              dejaste.
            </p>
          </li>
        </ul>

        <p className="text-xs text-slate-500 mt-5">
          ¿Algo no cierra con lo que te cobraron, o el pago no se acredita?
          Escribinos a{" "}
          <a
            href={`mailto:${MAIL_SOPORTE}`}
            className="font-medium text-slate-700 underline underline-offset-2"
          >
            {MAIL_SOPORTE}
          </a>{" "}
          y lo miramos con vos. Nadie se queda sin poder trabajar por un error
          nuestro.
        </p>
      </Seccion>

      <ConfirmModal
        abierto={confirmarBaja}
        alCerrar={() => setConfirmarBaja(false)}
        alConfirmar={darDeBaja}
        titulo="Dar de baja la suscripción"
        tipo="advertencia"
        textoConfirmar="Sí, dar de baja"
        textoCancelar="No, dejala como está"
        mensaje={
          <div className="space-y-2">
            <p>No se te vuelve a cobrar.</p>
            <p>
              Tus datos quedan todos: vas a poder seguir consultando reservas,
              clientes, pedidos y caja. Lo que no vas a poder es cargar cosas
              nuevas hasta que la actives de nuevo.
            </p>
            {suscripcion.finPeriodo && fecha(suscripcion.finPeriodo) && (
              <p>
                El mes que ya pagaste está cubierto hasta el{" "}
                {fecha(suscripcion.finPeriodo)}.
              </p>
            )}
            <p>Podés volver cuando quieras y seguís donde dejaste.</p>
          </div>
        }
      />
    </div>
  );
}

/* ─────────── cartel de la vuelta del pago ─────────── */

/**
 * Lo que ve quien vuelve del proveedor.
 *
 * Las tres fases dicen cosas distintas y ninguna afirma que se cobró: eso lo
 * confirma el webhook, no el hecho de que el navegador haya vuelto. Lo único
 * que se repite en las tres es lo que evita el daño: no volver a pagar.
 */
function AvisoVuelta({
  fase,
  alCerrar,
}: {
  fase: FaseVuelta;
  alCerrar: () => void;
}) {
  if (fase === "no") return null;

  if (fase === "listo") {
    return (
      <div
        role="status"
        className="bg-green-50 border border-green-200 rounded-2xl p-5 text-green-900"
      >
        <div className="flex items-start gap-3">
          <CircleCheckBig className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="flex-1 text-sm space-y-1">
            <p className="font-semibold text-base">Listo, quedó activa</p>
            <p>
              Ya podés cargar reservas, pedidos y gastos como siempre. Si tenías
              alguna pantalla abierta en otra pestaña, actualizala: hasta un
              minuto después del pago puede seguir rechazando lo que cargues.
            </p>
          </div>
          <button
            type="button"
            onClick={alCerrar}
            className="text-xs font-semibold text-green-800 hover:text-green-900 underline underline-offset-4"
          >
            Entendido
          </button>
        </div>
      </div>
    );
  }

  if (fase === "confirmando") {
    return (
      <div
        role="status"
        className="bg-blue-50 border border-blue-200 rounded-2xl p-5 text-blue-900"
      >
        <div className="flex items-start gap-3">
          <LoaderCircle
            className="w-5 h-5 shrink-0 mt-0.5 animate-spin"
            aria-hidden="true"
          />
          <div className="text-sm space-y-1">
            <p className="font-semibold text-base">
              Estamos confirmando el pago
            </p>
            <p>
              Volviste del proveedor. La confirmación puede tardar hasta un
              minuto en llegarnos; esta pantalla se actualiza sola.
            </p>
            <p className="font-medium">
              No lo pagues de nuevo: si ya autorizaste el débito, está hecho.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      className="bg-amber-50 border border-amber-200 rounded-2xl p-5 text-amber-900"
    >
      <div className="flex items-start gap-3">
        <CircleAlert className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="flex-1 text-sm space-y-1">
          <p className="font-semibold text-base">
            Todavía no nos llegó la confirmación
          </p>
          <p>
            Puede ser que esté demorada, o que hayas salido del proveedor sin
            terminar. Si cancelaste, no se te cobró nada.
          </p>
          <p className="font-medium">
            Si ya autorizaste el pago, no lo hagas de nuevo: esperá unos minutos
            y tocá «Actualizar» acá abajo. Si sigue igual, escribinos a{" "}
            <a
              href={`mailto:${MAIL_SOPORTE}`}
              className="underline underline-offset-2"
            >
              {MAIL_SOPORTE}
            </a>
            .
          </p>
        </div>
        <button
          type="button"
          onClick={alCerrar}
          className="text-xs font-semibold text-amber-900 hover:text-amber-950 underline underline-offset-4"
        >
          Cerrar
        </button>
      </div>
    </div>
  );
}

/**
 * El mensaje del error al intentar pagar.
 *
 * Dos códigos tienen tratamiento propio, y los dos son errores nuestros:
 *
 *   402 — la ruta de suscripción se bloqueó a sí misma por falta de pago, o
 *         sea, la trampa de dejar al cliente afuera y después pedirle que
 *         entre.
 *   503 — falta configurar el cobro en el servidor (el token del proveedor).
 *
 * En los dos casos la persona no tiene nada que arreglar de su lado, y el
 * mensaje crudo del servidor nombra variables de entorno que no le dicen nada.
 * Lo único útil que se le puede dar es a dónde escribir, y la certeza de que
 * no está perdiendo nada mientras tanto.
 */
function mensajeDeErrorDePago(error: unknown): string {
  if (error instanceof ErrorApiCliente) {
    if (error.status === 402) {
      return `No pudimos abrir el pago desde acá. Escribinos a ${MAIL_SOPORTE} y lo activamos nosotros.`;
    }
    if (error.status === 503) {
      return `El cobro todavía no está habilitado de nuestro lado. No es algo tuyo: escribinos a ${MAIL_SOPORTE} y lo resolvemos. Mientras tanto seguís usando el sistema igual.`;
    }
  }
  return mensajeDeError(
    error,
    "No pudimos abrir la página de pago. Probá de nuevo en un minuto.",
  );
}
