import type { TenantDb } from "@/db";
import { auditoriaReservas, type Reserva } from "@/db/schema";
import { reportarError } from "./observar";

/*
 * Auditoría de reservas: quién tocó qué, cuándo y desde dónde.
 *
 * EL PROBLEMA QUE RESUELVE
 *
 * "Perdí una reserva" es el llamado número uno de un hotel de 15 habitaciones y
 * hasta acá era literalmente incontestable: la cancelación no dejaba ni quién ni
 * cuándo, y la edición pisaba fechas, precio y estado sin ningún rastro. Lo
 * único que se podía contestar era "en la base dice esto", que es exactamente lo
 * que el hotel ya está viendo y no le sirve.
 *
 * QUÉ SE GUARDA Y QUÉ NO
 *
 * Solo los campos que REALMENTE cambiaron, y de cada uno el valor ANTERIOR. El
 * valor nuevo ya está en la fila de la reserva: duplicarlo engorda la tabla sin
 * agregar información. Y si no cambió nada, no se escribe fila: una auditoría
 * llena de filas vacías no se lee, y una auditoría que no se lee no existe.
 */

/* ─────────── CAMPOS ─────────── */

/*
 * Lo que se compara. Están las columnas por las que alguien llama por teléfono
 * —las fechas, la habitación, la plata, el estado y los datos del huésped— más
 * todo lo que el panel deja editar: un campo editable que no esté acá produce
 * un UPDATE sin fila de auditoría, que es la peor de las dos fallas posibles.
 *
 * NO están `creadoEn`, `checkoutRealizadoEn` ni `checkoutAutomatico`: son
 * columnas técnicas que cambian solas y que nadie reclama. Si aparecieran acá,
 * cada checkout dejaría una fila con tres campos de los cuales dos no le
 * importan a nadie, y el que lee tendría que aprender a ignorarlos.
 *
 * `Pick<Reserva, CampoAuditado>` más abajo es lo que hace que esta lista no se
 * pueda desincronizar del esquema: un nombre mal escrito acá no compila.
 */
export const CAMPOS_AUDITADOS = [
  "fechaCheckin",
  "fechaCheckout",
  "habitacionId",
  "totalEstadia",
  "sena",
  "formaPago",
  "estado",
  "nombreHuesped",
  "cantidadPersonas",
  "observaciones",
  /*
   * `mascota` está acá porque es el ÚNICO campo que el modal de edición del
   * panel sabe mandar y que no se auditaba. Sin él, destildar "viene con
   * mascota" y guardar hacía un UPDATE real cuyo diff daba vacío, o sea que
   * armarFila devolvía null y la edición no dejaba NINGUNA fila: el historial
   * contestaba "esta reserva no se tocó" sobre una reserva que se acababa de
   * tocar. Una edición invisible es peor que una edición sin detalle.
   */
  "mascota",
] as const;

export type CampoAuditado = (typeof CAMPOS_AUDITADOS)[number];

/** Los campos auditables de una reserva. Una `Reserva` entera encaja acá. */
export type EstadoReserva = Pick<Reserva, CampoAuditado>;

/** Lo mismo pero parcial: lo que trae un PATCH que toca dos columnas. */
export type CambioReserva = Partial<EstadoReserva>;

/** Los que guardan un instante y hay que formatear en la zona del hotel. */
export const CAMPOS_FECHA: readonly CampoAuditado[] = [
  "fechaCheckin",
  "fechaCheckout",
];

/** Cómo se llama cada campo para alguien que no programó el sistema. */
export const ETIQUETAS: Record<CampoAuditado, string> = {
  fechaCheckin: "Check-in",
  fechaCheckout: "Check-out",
  habitacionId: "Habitación",
  totalEstadia: "Total de la estadía",
  sena: "Seña",
  formaPago: "Forma de pago",
  estado: "Estado",
  nombreHuesped: "Huésped",
  cantidadPersonas: "Cantidad de personas",
  observaciones: "Observaciones",
  mascota: "Viaja con mascota",
};

export type AccionReserva = "creada" | "editada" | "cancelada" | "checkout" | "pago";

/**
 * De dónde salió el cambio. Importa sobre todo cuando `usuarioId` es null:
 * el bot de WhatsApp, el formulario web y el cron no tienen usuario del panel,
 * y sin esto los tres serían el mismo "nadie".
 */
export type OrigenReserva = "panel" | "web" | "whatsapp" | "cron";

/** El valor anterior de un campo, ya listo para serializar a JSON. */
export type ValorAuditado = string | number | boolean | null;

export type RegistroAuditoria = {
  hotelId: string;
  reservaId: string;
  accion: AccionReserva;
  /** null para el bot, la reserva web y el cron: no hay usuario del panel. */
  usuarioId?: string | null;
  origen: OrigenReserva;
  /** La fila COMO ESTABA antes de tocarla. Ausente en un alta. */
  antes?: CambioReserva | null;
  /** Los valores que se escribieron. Ausente ⇒ no se calcula diff. */
  despues?: CambioReserva | null;
  /**
   * Deja la fila aunque el diff dé vacío.
   *
   * Para las operaciones que escriben columnas que NO se auditan: el checkout
   * mueve `checkout_realizado_en` y `checkout_automatico`, que son técnicas y
   * están afuera de CAMPOS_AUDITADOS a propósito. Sin esto, un checkout sobre
   * una reserva que ya estaba en "completada" (se la puede dejar así desde PUT
   * /reservas/{id}) y cuya fecha de salida ya pasó no dejaría NINGÚN rastro:
   * justo la operación cuyo "¿quién la cerró?" hay que poder contestar.
   *
   * NO se usa donde el silencio es lo correcto: cancelar dos veces o reenviar
   * la misma forma de pago no cambió nada y no tiene que ensuciar la línea de
   * tiempo.
   */
  registrarSinCambios?: boolean;
};

/* ─────────── ESCRITURA ─────────── */

/**
 * Registra un cambio sobre una reserva. NUNCA lanza.
 *
 * `tx` tiene que ser el mismo de la operación: `auditoria_reservas` es tabla de
 * dominio y está bajo RLS, así que fuera de una transacción con el tenant fijado
 * el INSERT lo rechaza la policy.
 */
export async function registrarCambioReserva(
  tx: TenantDb,
  registro: RegistroAuditoria,
): Promise<void> {
  return registrarCambiosReservas(tx, [registro]);
}

/**
 * La versión de a muchos, para el barrido de checkout.
 *
 * Un INSERT con N filas y no N INSERT: el barrido cierra hasta 500 reservas por
 * corrida y cada statement contra Neon es un ida y vuelta por WebSocket.
 */
export async function registrarCambiosReservas(
  tx: TenantDb,
  registros: RegistroAuditoria[],
): Promise<void> {
  if (registros.length === 0) return;

  /*
   * PRIMERA MITAD DE "AUDITAR NO PUEDE TUMBAR LA OPERACIÓN": armar el diff y
   * serializarlo es código nuestro corriendo en JS, o sea que puede tener un
   * bug —un valor con una forma que no previmos, un JSON.stringify que se
   * ahoga— y ese bug no puede ser el motivo por el que una recepción no puede
   * cargar una reserva. Si falla acá no se escribe nada y la operación sigue.
   */
  let filas: (typeof auditoriaReservas.$inferInsert)[] = [];
  try {
    filas = registros
      .map(armarFila)
      .filter((f): f is typeof auditoriaReservas.$inferInsert => f !== null);
  } catch (error) {
    void reportarError(error, contextoDe(registros, "armado"));
    return;
  }

  // Nada cambió: no se escribe. Ver el comentario de cabecera.
  if (filas.length === 0) return;

  /*
   * SEGUNDA MITAD, Y ACÁ ESTÁ LA TENSIÓN DEL DISEÑO.
   *
   * Se pide que la auditoría vaya en la MISMA transacción que el cambio (si el
   * cambio se revierte, la auditoría también: un registro de algo que no pasó es
   * peor que no tener registro) y que además un fallo al auditar NO tumbe la
   * operación. Las dos cosas juntas no se resuelven con un try/catch a secas:
   * en Postgres, un statement que falla aborta la transacción ENTERA. Atrapar el
   * error en JavaScript no la resucita — la siguiente consulta contesta
   * "current transaction is aborted" y el COMMIT falla igual. O sea que el
   * try/catch daría una falsa sensación de seguridad: la reserva se perdería lo
   * mismo, pero sin error claro.
   *
   * La pieza que sí existe para esto es el SAVEPOINT, y es lo que emite drizzle
   * cuando se anida `tx.transaction()` adentro de una transacción abierta:
   * SAVEPOINT antes, RELEASE si salió bien, ROLLBACK TO SAVEPOINT si falló. Con
   * eso un INSERT de auditoría que rebota (una FK, una policy, un enum que no
   * matchea) deshace SOLO la auditoría y deja la transacción viva, así que el
   * UPDATE de la reserva —que ya se ejecutó antes— commitea igual.
   *
   * Se conservan las dos propiedades: si la operación se revierte, la auditoría
   * se va con ella (está adentro de la misma transacción); si la auditoría falla,
   * la operación sobrevive (está adentro de su propio savepoint). El precio son
   * dos statements extra por escritura auditada, que es barato al lado de no
   * poder contestar quién canceló una reserva.
   *
   * ORDEN OBLIGATORIO: la auditoría va DESPUÉS del cambio. Al revés, el
   * ROLLBACK TO SAVEPOINT no desharía el cambio pero el savepoint se tomaría
   * antes, y la lectura del "antes" ya no sería confiable.
   */
  try {
    await tx.transaction(async (sp) => {
      await sp.insert(auditoriaReservas).values(filas);
    });
  } catch (error) {
    void reportarError(error, contextoDe(registros, "insert"));
  }
}

/** El registro convertido en fila, o null si no hay nada que registrar. */
function armarFila(
  registro: RegistroAuditoria,
): typeof auditoriaReservas.$inferInsert | null {
  const base = {
    hotelId: registro.hotelId,
    reservaId: registro.reservaId,
    accion: registro.accion,
    usuarioId: registro.usuarioId ?? null,
    origen: registro.origen,
  };

  /*
   * Sin `antes` (un alta) o sin `despues` (una acción cuyo detalle por campo no
   * se calcula) no hay diff posible. La fila se escribe igual con cambios null:
   * el hecho de que la acción ocurrió, con quién y cuándo, ya es la mitad de la
   * respuesta que hoy no existe.
   */
  if (!registro.antes || !registro.despues) {
    return { ...base, cambios: null };
  }

  const cambios = diferencias(registro.antes, registro.despues);

  if (Object.keys(cambios).length === 0) {
    // Ningún campo AUDITADO se movió. Puede ser que no pasó nada (cancelar dos
    // veces) o que lo que se movió son columnas técnicas que no se auditan; el
    // llamador es el único que sabe cuál de las dos. Ver `registrarSinCambios`.
    return registro.registrarSinCambios ? { ...base, cambios: null } : null;
  }

  return { ...base, cambios: JSON.stringify(cambios) };
}

/** Los campos que cambiaron, con el valor que tenían ANTES. */
function diferencias(
  antes: CambioReserva,
  despues: CambioReserva,
): Record<string, ValorAuditado> {
  const cambios: Record<string, ValorAuditado> = {};

  for (const campo of CAMPOS_AUDITADOS) {
    // El llamador no tocó este campo: no es un cambio, es un campo ausente.
    if (despues[campo] === undefined) continue;
    // Sin el antes no se puede afirmar que cambió, y una auditoría que
    // adivina es peor que una incompleta.
    if (antes[campo] === undefined) continue;

    if (sonIguales(antes[campo], despues[campo])) continue;

    cambios[campo] = serializar(antes[campo]);
  }

  return cambios;
}

/**
 * Igualdad para valores de columna.
 *
 * Las fechas se comparan por instante y no por identidad: un PUT que reenvía la
 * misma fecha llega como un `Date` distinto con el mismo valor, y sin esto cada
 * guardado de la pantalla de edición dejaría un cambio de fechas que no ocurrió.
 */
function sonIguales(a: unknown, b: unknown): boolean {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (a instanceof Date || b instanceof Date) return false;
  // null y undefined son los dos "sin dato": pasar de uno al otro no es cambio.
  if (a == null && b == null) return true;
  return a === b;
}

/**
 * Valor de columna ⇒ algo que entra en JSON.
 *
 * Las fechas van en ISO con offset (UTC), que es el instante sin ambigüedad. La
 * traducción a la hora del hotel la hace quien muestra el historial: si se
 * guardara ya formateada, un hotel que cambia de zona horaria reescribiría el
 * pasado.
 */
function serializar(valor: unknown): ValorAuditado {
  if (valor === undefined || valor === null) return null;
  if (valor instanceof Date) return valor.toISOString();

  const tipo = typeof valor;
  if (tipo === "string" || tipo === "number" || tipo === "boolean") {
    return valor as ValorAuditado;
  }

  return String(valor);
}

/**
 * Contexto para Sentry.
 *
 * A propósito NO va el contenido de `cambios`: adentro hay nombre del huésped y
 * observaciones, o sea datos personales del cliente de nuestro cliente. Lo que
 * se necesita para diagnosticar es qué acción, desde dónde y cuántas filas.
 */
function contextoDe(registros: RegistroAuditoria[], etapa: string) {
  return {
    ruta: "lib/auditoria",
    hotelId: registros[0]?.hotelId,
    extra: {
      etapa,
      accion: registros[0]?.accion ?? null,
      origen: registros[0]?.origen ?? null,
      registros: registros.length,
    },
  };
}
