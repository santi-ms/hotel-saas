import { and, eq, lte } from "drizzle-orm";
import { db } from "@/db";
import { eventosPago, hoteles, suscripciones, usuarios } from "@/db/schema";
import { rutaPublica } from "@/lib/api";
import { enviarCorreo, escaparHtml } from "@/lib/correo";
import { verificarCron } from "@/lib/cron";
import { partesEn } from "@/lib/fechas";
import { conRegistro } from "@/lib/registro-cron";
import { purgarIntentosViejos } from "@/lib/rate-limit";
import {
  DIAS_GRACIA,
  olvidarAcceso,
  type EstadoSuscripcion,
} from "@/lib/suscripcion";

/*
 * Cron diario de suscripciones: es lo único que hace avanzar el tiempo.
 *
 * Sin esto los estados quedan congelados donde los dejó el último webhook: la
 * prueba no vence nunca, la gracia no termina nunca, y un hotel cuyo cobro
 * rebotó en silencio (webhook que nunca llegó) sigue "activa" para siempre.
 *
 * Mueve tres cosas, en este orden:
 *   1. prueba con pruebaHasta vencida        → suspendida
 *   2. pago_fallido con graciaHasta vencida  → suspendida
 *   3. activa con finPeriodo vencido         → pago_fallido + gracia
 *
 * POR QUÉ ACÁ SE USA `db` Y NO EL `tx` DE rutaProtegida
 *
 * Igual que el cron de checkout: no hay sesión, así que no hay un hotelId con
 * el cual abrir el tenant — hay que recorrer todos los hoteles. Además las
 * cuatro tablas que se tocan acá (hoteles, suscripciones, usuarios,
 * eventos_pago) están deliberadamente FUERA de RLS, porque se consultan antes
 * de saber quién llama. Eso significa que Postgres NO filtra por hotel: el
 * WHERE por hotelId es la única barrera y va explícito en cada consulta.
 *
 * UN HOTEL QUE FALLA NO SE LLEVA PUESTO AL CRON. Cada hotel se procesa aparte y
 * su error se registra en el detalle; los demás siguen.
 *
 * POR QUÉ LOS UPDATE LLEVAN EL ESTADO VIEJO EN EL WHERE
 *
 * Entre que se lee la suscripción y se la escribe puede entrar el webhook de
 * Mercado Pago con un pago que acaba de acreditarse. Si el UPDATE fuera "poné
 * suspendida", le pisaríamos el pago a un hotel que pagó y lo dejaríamos en
 * solo lectura por un error nuestro. Con el estado esperado y la fecha en el
 * WHERE, el UPDATE no encuentra fila y no cambia nada: gana el webhook, que es
 * la información más nueva.
 *
 * QUÉ PASA SI ESTE CRON NO CORRE
 *
 * No pasa nada, y esa es exactamente la falla más cara que tiene el sistema:
 * ninguna prueba vence, ninguna gracia termina, nadie deja de escribir, nadie
 * paga. No hay error que buscar porque no hubo ejecución. Por eso `conRegistro`
 * deja una fila por corrida y /api/cron/estado avisa cuando pasaron más de 26
 * horas sin ninguna.
 */

// El barrido de muchos hoteles, con envíos de correo en el medio, no entra en
// los 10 s del default de Vercel.
export const maxDuration = 60;

const MS_DIA = 86_400_000;

type TipoAviso = "prueba-7d" | "prueba-vence" | "suspendida";

/**
 * Qué pasó con un aviso.
 *
 * - `enviado`: el proveedor de correo lo aceptó para al menos un dueño.
 * - `omitido`: no había que mandarlo (ya había salido, o no hay dueño activo).
 * - `sin-entregar`: se reservó la clave de idempotencia pero no salió ninguno.
 *   Como la reserva no se deshace, este aviso NO se reintenta.
 */
type ResultadoAviso = "enviado" | "omitido" | "sin-entregar";

type HotelDelCron = {
  id: string;
  slug: string;
  nombre: string;
  zonaHoraria: string;
};

type Novedad = {
  estadoAnterior: EstadoSuscripcion | null;
  estadoNuevo: EstadoSuscripcion | null;
  avisos: TipoAviso[];
  /** Avisos que se reservaron pero que el proveedor de correo no aceptó. */
  sinEntregar: TipoAviso[];
};

type DetalleHotel = {
  hotel_id: string;
  slug: string;
  estado_anterior?: EstadoSuscripcion;
  estado_nuevo?: EstadoSuscripcion;
  avisos?: TipoAviso[];
  avisos_sin_entregar?: TipoAviso[];
  error?: string;
};

export const GET = rutaPublica(async (req) => {
  // Antes de abrir la corrida: una llamada sin el secreto no tiene que dejar
  // fila en `corridas_cron`, o /api/cron/estado mostraría esta tarea como
  // recién ejecutada cuando Vercel hace días que no la dispara.
  verificarCron(req);

  return conRegistro("suscripciones", async () => {
    const activos = await db
      .select({
        id: hoteles.id,
        slug: hoteles.slug,
        nombre: hoteles.nombre,
        zonaHoraria: hoteles.zonaHoraria,
      })
      .from(hoteles)
      .where(eq(hoteles.activo, true));

    // Un solo instante para toda la corrida: si tardara y se recalculara "hoy"
    // en el medio, dos hoteles con el mismo vencimiento podrían caer de
    // distinto lado de la línea.
    const ahora = new Date();

    const panel = enlaceAlPanel(req.nextUrl.origin);

    const detalle: DetalleHotel[] = [];
    let cambiadas = 0;
    let avisosEnviados = 0;
    let avisosSinEntregar = 0;
    let fallados = 0;

    for (const hotel of activos) {
      try {
        const novedad = await revisarHotel(hotel, ahora, panel);

        // Solo se listan los hoteles donde pasó algo. En un día normal no pasa
        // nada en ninguno, y una línea por hotel enterraría lo que importa.
        if (
          !novedad.estadoNuevo &&
          novedad.avisos.length === 0 &&
          novedad.sinEntregar.length === 0
        ) {
          continue;
        }

        if (novedad.estadoNuevo) cambiadas++;
        avisosEnviados += novedad.avisos.length;
        avisosSinEntregar += novedad.sinEntregar.length;

        detalle.push({
          hotel_id: hotel.id,
          slug: hotel.slug,
          estado_anterior: novedad.estadoAnterior ?? undefined,
          estado_nuevo: novedad.estadoNuevo ?? undefined,
          avisos: novedad.avisos.length ? novedad.avisos : undefined,
          avisos_sin_entregar: novedad.sinEntregar.length
            ? novedad.sinEntregar
            : undefined,
        });
      } catch (error) {
        fallados++;
        console.error(
          `El cron de suscripciones falló en el hotel ${hotel.slug}:`,
          error,
        );
        detalle.push({
          hotel_id: hotel.id,
          slug: hotel.slug,
          error: "La revisión de este hotel falló; el resto siguió",
        });
      }
    }

    // `hoteles_con_error` y `avisos_sin_entregar` son los dos campos que lee
    // contarFallas() de registro-cron.ts para decidir si sale el correo a
    // ADMIN_EMAIL. Si se les cambia el nombre, cambiarlos también allá.
    return {
      ok: true,
      ejecutado_en: ahora.toISOString(),
      hoteles: activos.length,
      hoteles_con_error: fallados,
      suscripciones_cambiadas: cambiadas,
      avisos_enviados: avisosEnviados,
      // Avisos que quedaron reservados pero que el proveedor de correo no
      // aceptó. No se reintentan (la reserva ya está hecha), así que un número
      // distinto de cero significa que hay dueños a los que les cambiamos el
      // estado sin decírselo.
      avisos_sin_entregar: avisosSinEntregar,
      detalle,
      /*
       * La purga del rate limit viajaba en su propio cron.
       *
       * El plan Hobby de Vercel admite DOS crons por cuenta y había tres
       * declarados, así que uno se iba a ignorar en silencio. Si el que
       * quedaba afuera era éste, las pruebas no vencían nunca y nadie se
       * enteraba: el peor de los tres para perder.
       *
       * Borrar filas viejas de `limites_intentos` es mantenimiento diario
       * sin hora crítica, igual que mover los vencimientos, así que van
       * juntos. Va al final y con su propio catch: una purga que falla no
       * puede tapar el trabajo que sí importa.
       */
      intentos_purgados: await purgarSinRomper(),
    };
  });
});

/** La purga, sin dejar que un fallo suyo tumbe la corrida entera. */
async function purgarSinRomper(): Promise<number | null> {
  try {
    return await purgarIntentosViejos();
  } catch (error) {
    console.error("[suscripciones] falló la purga de rate limit:", error);
    return null;
  }
}

/**
 * A dónde apunta el botón "activar la suscripción" de los correos.
 *
 * NO puede salir sólo de req.nextUrl.origin, como sí hace el mail de
 * recuperación de contraseña: allá el origin lo trae el navegador del dueño, o
 * sea el dominio real por el que entró. Acá la request la origina el scheduler
 * de Vercel contra el deployment de producción, así que el Host que llega es el
 * alias del proyecto (algo.vercel.app) y no el dominio propio del producto. Si
 * además está activa Deployment Protection, ese alias pide login de Vercel: el
 * dueño recibe "quedaste en modo consulta", hace clic para ir a pagar, y se
 * come un muro de autenticación ajeno.
 *
 * APP_URL es la misma variable que ya usa el módulo de Mercado Pago. Si está
 * mal escrita se cae a `origin` en vez de tirar: un enlace con el host raro es
 * malo, pero que el cron entero devuelva 500 y nadie venza es peor.
 */
function enlaceAlPanel(origin: string): string {
  const configurada = process.env.APP_URL?.trim().replace(/\/+$/, "");

  if (configurada) {
    try {
      return new URL("/suscripcion", configurada).toString();
    } catch {
      console.error(
        `[suscripciones] APP_URL no es una URL válida ("${configurada}"): ` +
          "los enlaces de los correos salen con el host de la request.",
      );
    }
  }

  return new URL("/suscripcion", origin).toString();
}

/* ─────────── UN HOTEL ─────────── */

async function revisarHotel(
  hotel: HotelDelCron,
  ahora: Date,
  panel: string,
): Promise<Novedad> {
  // WHERE por hotelId explícito: `suscripciones` está fuera de RLS.
  const [s] = await db
    .select()
    .from(suscripciones)
    .where(eq(suscripciones.hotelId, hotel.id))
    .limit(1);

  // Un hotel sin fila es uno que todavía no entró nunca al panel: la fila la
  // crea obtenerSuscripcion() en su primer request. No hay nada que vencer.
  if (!s) {
    return {
      estadoAnterior: null,
      estadoNuevo: null,
      avisos: [],
      sinEntregar: [],
    };
  }

  const avisos: TipoAviso[] = [];
  const sinEntregar: TipoAviso[] = [];

  // El resultado de avisar() se anota en una de las dos listas: "salió" y "se
  // reservó pero no salió" son cosas distintas y la segunda no puede quedar
  // sólo en un console.error.
  const anotar = (tipo: TipoAviso, r: ResultadoAviso) => {
    if (r === "enviado") avisos.push(tipo);
    else if (r === "sin-entregar") sinEntregar.push(tipo);
  };

  /* ── Avisos de prueba (antes de tocar el estado) ── */

  if (s.estado === "prueba" && s.pruebaHasta && s.pruebaHasta > ahora) {
    // Días de CALENDARIO en la zona del hotel, no la resta de instantes.
    // Restando milisegundos, una prueba que vence mañana a las 8 de la mañana
    // da "falta 1 día" cuando el cron corre hoy a las 9, así que el dueño
    // recibe hoy un mail que dice "hoy se termina la prueba" — y mañana, que
    // es el día que de verdad vence, ya no recibe ninguno porque a esa hora la
    // prueba está vencida y sale directo el de suspensión. Además la fecha que
    // el mail muestra sale de la zona del hotel: tienen que contar lo mismo.
    const dias = diasCalendario(ahora, s.pruebaHasta, hotel.zonaHoraria);

    /*
     * ÚLTIMA VENTANA PARA AVISAR.
     *
     * Contar sólo "vence hoy" (dias === 0) deja sin el aviso del último día a
     * toda prueba que se termine ANTES de la hora del cron. Y no es un caso
     * raro: pruebaHasta hereda la hora del alta, así que un hotel que se dio de
     * alta a las 3 de la mañana vence a las 3 de la mañana, y cuando el cron
     * corre a las 9 ya está vencida — el bloque de avisos ni siquiera se
     * ejecuta y sale directo el de suspensión. Ese dueño pasa del mail de
     * "faltan 7 días" a "quedaste en modo consulta" sin nada en el medio.
     *
     * Como el cron es diario, todo lo que venza dentro de las próximas 24 h no
     * va a llegar a otra corrida: este es el último momento para decirlo.
     */
    const ultimaVentana =
      dias <= 1 && s.pruebaHasta.getTime() - ahora.getTime() <= MS_DIA;

    // La clave de idempotencia lleva la fecha del VENCIMIENTO, no la de la
    // corrida: así el aviso sale una sola vez aunque el cron corra dos veces
    // el mismo día, y sale igual —tarde, pero una vez— si el cron estuvo caído
    // justo el día que correspondía.
    if (dias === 0 || ultimaVentana) {
      const hoy = dias === 0;
      const r = await avisar({
        hotel,
        suscripcionId: s.id,
        tipo: "prueba-vence",
        clave: diaUtc(s.pruebaHasta),
        asunto: hoy
          ? `Hoy termina la prueba de ${hotel.nombre}`
          : `Mañana termina la prueba de ${hotel.nombre}`,
        parrafos: [
          "Hola.",
          hoy
            ? `Hoy se termina la prueba gratis de ${hotel.nombre}.`
            : `Mañana a primera hora se termina la prueba gratis de ` +
              `${hotel.nombre}.`,
          "Cuando termine, el sistema pasa a modo consulta: vas a seguir " +
            "entrando y viendo las reservas del día, el historial y los " +
            "reportes como siempre, pero para cargar reservas, pedidos o " +
            "gastos nuevos hay que activar la suscripción.",
        ],
        panel,
      });
      anotar("prueba-vence", r);
    } else if (dias <= 7) {
      const vence = fechaLegible(s.pruebaHasta, hotel.zonaHoraria);
      const r = await avisar({
        hotel,
        suscripcionId: s.id,
        tipo: "prueba-7d",
        clave: diaUtc(s.pruebaHasta),
        asunto: `La prueba de ${hotel.nombre} termina en ${plural(dias)}`,
        parrafos: [
          "Hola.",
          `La prueba gratis de ${hotel.nombre} se termina el ${vence}: ` +
            `te quedan ${plural(dias)}.`,
          "Cuando se termine vas a poder seguir consultando todo lo que " +
            "tenés cargado, pero para cargar reservas, pedidos o gastos " +
            "nuevos hay que activar la suscripción.",
        ],
        panel,
      });
      anotar("prueba-7d", r);
    }
  }

  /* ── Transiciones de estado ── */

  let estadoNuevo: EstadoSuscripcion | null = null;
  let motivoSuspension: string | null = null;

  if (s.estado === "prueba" && s.pruebaHasta && s.pruebaHasta <= ahora) {
    if (await suspender(hotel.id, "prueba", ahora)) {
      estadoNuevo = "suspendida";
      motivoSuspension = "porque se terminó la prueba gratis";
    }
  } else if (
    s.estado === "pago_fallido" &&
    s.graciaHasta &&
    s.graciaHasta <= ahora
  ) {
    if (await suspender(hotel.id, "pago_fallido", ahora)) {
      estadoNuevo = "suspendida";
      motivoSuspension =
        "porque no pudimos cobrar la suscripción y se terminó el plazo para " +
        "regularizarla";
    }
  } else if (s.estado === "activa" && s.finPeriodo && s.finPeriodo <= ahora) {
    // El período pago venció y no llegó ningún webhook de renovación. Sin este
    // paso el hotel se queda "activa" para siempre: el cobro falló en silencio
    // y nadie se entera. Se le abren los días de gracia igual que si el
    // proveedor nos hubiera avisado del rechazo.
    if (await marcarPagoFallido(hotel.id, ahora)) {
      estadoNuevo = "pago_fallido";
    }
  }

  if (estadoNuevo) {
    // El caché es por instancia y el cron corre en la suya, así que esto no
    // limpia el de las instancias que atienden requests — esas se enteran
    // cuando vence el TTL de 60 s. Se llama igual porque es gratis y porque
    // deja de ser cierto el día que el caché sea compartido.
    olvidarAcceso(hotel.id);
  }

  if (estadoNuevo === "suspendida" && motivoSuspension) {
    const r = await avisar({
      hotel,
      suscripcionId: s.id,
      tipo: "suspendida",
      clave: diaUtc(ahora),
      asunto: `${hotel.nombre}: la suscripción quedó en modo consulta`,
      parrafos: [
        "Hola.",
        `Desde hoy el sistema de ${hotel.nombre} está en modo consulta ` +
          `${motivoSuspension}.`,
        "Tus datos están todos ahí y no se toca nada: podés entrar, ver las " +
          "reservas del día, el historial y los reportes como siempre. Lo " +
          "único que no se puede hacer es cargar cosas nuevas hasta activar " +
          "la suscripción.",
      ],
      panel,
    });
    anotar("suspendida", r);
  }

  return { estadoAnterior: s.estado, estadoNuevo, avisos, sinEntregar };
}

/* ─────────── ESCRITURAS ─────────── */

/**
 * Pasa a suspendida si —y solo si— la suscripción sigue en el estado que
 * habíamos leído y el vencimiento sigue cumplido. Devuelve si cambió algo.
 */
async function suspender(
  hotelId: string,
  desde: "prueba" | "pago_fallido",
  ahora: Date,
): Promise<boolean> {
  const vencido =
    desde === "prueba"
      ? lte(suscripciones.pruebaHasta, ahora)
      : lte(suscripciones.graciaHasta, ahora);

  const cambiadas = await db
    .update(suscripciones)
    .set({ estado: "suspendida", actualizadoEn: ahora })
    .where(
      and(
        eq(suscripciones.hotelId, hotelId),
        eq(suscripciones.estado, desde),
        vencido,
      ),
    )
    .returning({ id: suscripciones.id });

  return cambiadas.length > 0;
}

/** Activa cuyo período venció sin renovación: se le abre la gracia. */
async function marcarPagoFallido(
  hotelId: string,
  ahora: Date,
): Promise<boolean> {
  const cambiadas = await db
    .update(suscripciones)
    .set({
      estado: "pago_fallido",
      graciaHasta: new Date(ahora.getTime() + DIAS_GRACIA * MS_DIA),
      actualizadoEn: ahora,
    })
    .where(
      and(
        eq(suscripciones.hotelId, hotelId),
        eq(suscripciones.estado, "activa"),
        lte(suscripciones.finPeriodo, ahora),
      ),
    )
    .returning({ id: suscripciones.id });

  return cambiadas.length > 0;
}

/* ─────────── AVISOS ─────────── */

type Aviso = {
  hotel: HotelDelCron;
  suscripcionId: string;
  tipo: TipoAviso;
  /** Fecha que hace estable la clave de idempotencia. */
  clave: string;
  asunto: string;
  parrafos: string[];
  panel: string;
};

/**
 * Manda un aviso al dueño del hotel, una sola vez.
 *
 * La idempotencia es la misma que usa el webhook: se reserva una fila en
 * `eventos_pago` con un id sintético y estable, y el unique de esa columna hace
 * el trabajo. Si el aviso ya salió, el insert choca, no devuelve fila y acá se
 * corta. Reservar ANTES de mandar y no después es a propósito: si el proceso se
 * muere en el medio, el peor caso es un aviso que no salió, no uno que salió
 * dos veces.
 *
 * Devuelve QUÉ pasó, no un booleano: "no salió porque ya había salido" y "no
 * salió porque el proveedor de correo lo rechazó" son cosas opuestas. La
 * segunda deja al dueño sin enterarse de un cambio de estado que ya ocurrió, y
 * como la reserva ya está hecha nadie lo reintenta — tiene que verse.
 */
async function avisar(aviso: Aviso): Promise<ResultadoAviso> {
  // WHERE por hotelId explícito: `usuarios` está fuera de RLS. Sin él, este
  // correo se le mandaría a los dueños de todos los hoteles.
  const dueños = await db
    .select({ email: usuarios.email, nombre: usuarios.nombre })
    .from(usuarios)
    .where(
      and(
        eq(usuarios.hotelId, aviso.hotel.id),
        eq(usuarios.rol, "dueño"),
        eq(usuarios.activo, true),
      ),
    );

  // Sin destinatarios no se quema la clave de idempotencia: si mañana vuelve a
  // haber un dueño activo, el aviso sale entonces.
  if (dueños.length === 0) {
    console.warn(
      `[suscripciones] El hotel ${aviso.hotel.slug} no tiene ningún dueño ` +
        `activo: no se pudo mandar el aviso "${aviso.tipo}".`,
    );
    return "omitido";
  }

  const [reserva] = await db
    .insert(eventosPago)
    .values({
      proveedorEventoId: `aviso:${aviso.tipo}:${aviso.suscripcionId}:${aviso.clave}`,
      tipo: `aviso:${aviso.tipo}`,
      suscripcionId: aviso.suscripcionId,
      resultado: "pendiente",
    })
    .onConflictDoNothing({ target: eventosPago.proveedorEventoId })
    .returning({ id: eventosPago.id });

  if (!reserva) return "omitido";

  const cierre = "Podés activar la suscripción desde el panel:";
  const enlace = escaparHtml(aviso.panel);

  let entregados = 0;

  for (const dueño of dueños) {
    const nombre = dueño.nombre?.trim();
    const parrafos = [...aviso.parrafos];
    if (nombre) parrafos[0] = `Hola, ${nombre}.`;

    try {
      // enviarCorreo NO tira cuando Resend rechaza el mensaje ni cuando falta
      // CORREO_DESDE: devuelve false. Contar el `await` como entrega —que es lo
      // que se hacía antes— dejaba en eventos_pago un "enviado a 1 de 1" con
      // cero correos salidos, y ese registro es justamente lo que se mira
      // cuando un hotel dice "a mí nunca me avisaron".
      const salio = await enviarCorreo({
        para: dueño.email,
        asunto: aviso.asunto,
        texto: `${parrafos.join("\n\n")}\n\n${cierre}\n${aviso.panel}`,
        html:
          parrafos.map((p) => `<p>${escaparHtml(p)}</p>`).join("") +
          `<p>${cierre}</p>` +
          `<p><a href="${enlace}">${enlace}</a></p>`,
      });
      if (salio) entregados++;
    } catch (error) {
      // Acá sólo cae lo inesperado (red, SDK). Un correo que no sale no puede
      // tumbar la corrida ni tapar el cambio de estado, que es lo que de verdad
      // importa. No se loguea el email del destinatario, sólo el hotel.
      console.error(
        `[suscripciones] Falló el envío del aviso "${aviso.tipo}" del hotel ` +
          `${aviso.hotel.slug}:`,
        error,
      );
    }
  }

  const entregado = entregados > 0;

  // `eventos_pago` no tiene hotelId (el webhook llega sin tenant conocido): se
  // direcciona por el id de la fila que acabamos de insertar.
  await db
    .update(eventosPago)
    .set({
      resultado: entregado
        ? `entregado a ${entregados} de ${dueños.length}`
        : `SIN ENTREGAR: 0 de ${dueños.length}`,
    })
    .where(eq(eventosPago.id, reserva.id));

  if (!entregado) {
    // La reserva ya está hecha, así que este aviso no se reintenta nunca: el
    // dueño quedó con el estado cambiado y sin enterarse. Va al log Y a la
    // respuesta del cron.
    console.error(
      `[suscripciones] El aviso "${aviso.tipo}" del hotel ` +
        `${aviso.hotel.slug} NO se entregó a ninguno de sus ` +
        `${dueños.length} dueños y no se va a reintentar.`,
    );
  }

  return entregado ? "enviado" : "sin-entregar";
}

/* ─────────── AUXILIARES ─────────── */

/**
 * Días de calendario entre dos instantes, contados en la zona del hotel.
 *
 * Cuenta fechas, no bloques de 24 horas: lo que importa es en qué día se
 * despierta el dueño, que es el mismo criterio con el que lee el mail.
 */
function diasCalendario(desde: Date, hasta: Date, zonaHoraria: string): number {
  const a = partesEn(desde, zonaHoraria);
  const b = partesEn(hasta, zonaHoraria);
  const diaA = Date.UTC(a.año, a.mes - 1, a.dia);
  const diaB = Date.UTC(b.año, b.mes - 1, b.dia);
  return Math.round((diaB - diaA) / MS_DIA);
}

/** "YYYY-MM-DD" en UTC. Solo se usa para armar claves de idempotencia. */
function diaUtc(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

/** Fecha en la zona horaria del hotel, como la escribiría el dueño. */
function fechaLegible(instante: Date, zonaHoraria: string): string {
  const p = partesEn(instante, zonaHoraria);
  return `${String(p.dia).padStart(2, "0")}/${String(p.mes).padStart(2, "0")}/${p.año}`;
}

function plural(dias: number): string {
  return `${dias} ${dias === 1 ? "día" : "días"}`;
}
