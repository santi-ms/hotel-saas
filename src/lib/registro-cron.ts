import { eq } from "drizzle-orm";
import { db } from "@/db";
import { corridasCron } from "@/db/schema";
import { enviarCorreo, escaparHtml } from "./correo";
import { reportarError } from "./observar";

/*
 * Registro de las corridas de los crons.
 *
 * EL PROBLEMA
 *
 * Los tres crons arman un informe con todo lo que hicieron y lo devuelven en
 * el cuerpo de la respuesta. Vercel tira ese cuerpo a la basura: en el panel
 * queda el código de estado, y los logs se rotan en horas. Resultado: si el
 * cron de suscripciones falla un domingo para un hotel, el lunes esa
 * información ya no existe. Y si el cron directamente no corre, no hay ni un
 * error que buscar — no pasa nada, en silencio, para siempre.
 *
 * Este módulo hace dos cosas y nada más:
 *   1. deja una fila por corrida en `corridas_cron`, con el informe adentro;
 *   2. si la corrida terminó mal —o terminó bien pero adentro falló algún
 *      hotel— manda un correo a ADMIN_EMAIL.
 *
 * QUIÉN RECIBE ESE CORREO
 *
 * El que opera la plataforma, NO el hotel. Es la diferencia con el correo del
 * cron de suscripciones, que le avisa al dueño de un hotel que su prueba se
 * vence. Acá el destinatario es quien puede arreglar el sistema, y el
 * contenido nombra a varios hoteles a la vez: mandárselo a un cliente sería
 * filtrarle los datos de los demás.
 *
 * NUNCA TUMBA EL CRON
 *
 * Todas las funciones de acá tragan sus propios errores. Si la base no
 * responde, si falta la variable, si Resend está caído: se loguea y el cron
 * sigue. Registrar que el trabajo se hizo nunca puede ser el motivo por el que
 * el trabajo no se haga. Esa es la razón de que `Corrida.id` pueda ser null.
 *
 * POR QUÉ SE USA `db` Y NO withTenant
 *
 * `corridas_cron` es tabla de plataforma: no tiene hotelId y está fuera de
 * RLS. Un cron corre sin tenant, así que no hay hotel con el cual abrir la
 * transacción. Es la misma excepción que ya hacen los tres crons para leer la
 * lista de hoteles.
 *
 * POR QUÉ TODO SE HACE CON `await` Y NO CON `void`
 *
 * En src/lib/api.ts el reporte a Sentry va con `void` para no hacer esperar al
 * request. Acá NO: apenas la función serverless devuelve la respuesta, Vercel
 * congela el proceso. Una promesa suelta —el insert, el correo, el POST a
 * Sentry— se corta ahí y nunca pasa. Los pocos cientos de milisegundos que se
 * agregan a un cron que ya tiene maxDuration de 60 s no le importan a nadie;
 * el aviso que no sale, sí.
 */

/*
 * Las tareas que existen. Es la lista cerrada de verdad (la columna es text
 * para no atarse a una migración de enum).
 *
 * Está tipada a propósito: un typo en el nombre no daría error, crearía una
 * cuarta tarea fantasma con una sola corrida y dejaría a la de verdad
 * pareciendo que nunca corrió. Con el tipo, no compila.
 */
export const TAREAS = ["checkout", "suscripciones", "purgar-intentos"] as const;

export type Tarea = (typeof TAREAS)[number];

/*
 * Cuántas horas puede pasar sin correr antes de que sea un problema.
 *
 * Las tres están programadas todos los días en vercel.json. Se toleran 26 y no
 * 24 para que no salte por el corrimiento normal del scheduler ni por un
 * cambio de horario. Lo usa /api/cron/estado, que es lo único capaz de
 * detectar "no corrió": una corrida que no ocurrió no deja fila, así que no
 * hay ningún catch que pueda enterarse.
 */
export const MAX_HORAS_SIN_CORRER: Record<Tarea, number> = {
  checkout: 26,
  suscripciones: 26,
  "purgar-intentos": 26,
};

/**
 * El informe que devuelve un cron.
 *
 * Que no lleve datos de huéspedes: esto se guarda sin RLS y se manda por
 * correo. Hoteles, contadores y mensajes de error, nada más.
 */
export type Resumen = Record<string, unknown>;

export type Corrida = {
  /**
   * `null` cuando no se pudo abrir la fila. El trabajo corre igual; lo único
   * que se pierde es el registro, y el aviso por correo sale lo mismo.
   */
  id: string | null;
  tarea: Tarea;
  iniciadoEn: Date;
};

export type Fin = {
  resumen: Resumen;
  /**
   * Poné `false` si el cron sabe que salió mal por algo que el resumen no
   * cuenta.
   *
   * `true` NO alcanza para dar la corrida por buena: si el resumen dice que
   * hubo hoteles con error, se marca mal igual y el correo sale. Es a
   * propósito — el caso que este frente resuelve es justamente el del cron que
   * devuelve `ok: true` con tres hoteles rotos adentro.
   */
  ok?: boolean;
};

/* Topes para que un informe enorme no llene la tabla ni reviente el correo. */
const MAX_RESUMEN = 20_000;
const MAX_ERROR = 4_000;

/**
 * Corre `fn` y se traga lo que salga. Es la red final de "nunca tumba el cron".
 *
 * Cada paso de acá adentro ya maneja su propio error, pero eso es una promesa
 * que hay que volver a cumplir cada vez que se toca el archivo. Esto la hace
 * estructural: por más que mañana alguien agregue un `JSON.parse` o un
 * `.toISOString()` sobre algo que vino null, no puede convertirse en el motivo
 * por el que el cron devuelve 500 después de haber hecho todo su trabajo.
 */
async function nuncaTira(que: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (error) {
    console.error(
      `[registro-cron] Falló ${que}. El trabajo del cron NO se ve afectado, ` +
        "lo único que se pierde es el registro:",
      error,
    );
  }
}

/* ─────────── API ─────────── */

/**
 * Abre la fila de la corrida. Nunca tira.
 *
 * `iniciadoEn` se calcula acá y se manda explícito en vez de dejarlo en el
 * `defaultNow()` de la columna: si el insert falla, el handle igual tiene una
 * hora de arranque de verdad y el correo de aviso puede decir cuánto duró.
 */
export async function empezarCorrida(tarea: Tarea): Promise<Corrida> {
  const iniciadoEn = new Date();

  try {
    const [fila] = await db
      .insert(corridasCron)
      .values({ tarea, iniciadoEn })
      .returning({ id: corridasCron.id });

    return { id: fila?.id ?? null, tarea, iniciadoEn };
  } catch (error) {
    console.error(
      `[registro-cron] No se pudo abrir la corrida de "${tarea}". El cron ` +
        "sigue igual, pero esta corrida no va a quedar registrada:",
      error,
    );
    return { id: null, tarea, iniciadoEn };
  }
}

/**
 * Cierra la corrida con su informe. Nunca tira.
 *
 * Marca `ok = false` y manda el aviso si el resumen delata fallas parciales,
 * aunque quien llama haya pasado `ok: true`.
 */
export async function terminarCorrida(
  corrida: Corrida,
  fin: Fin,
): Promise<void> {
  await nuncaTira(`el cierre de la corrida de "${corrida.tarea}"`, () =>
    registrarFin(corrida, fin),
  );
}

async function registrarFin(corrida: Corrida, fin: Fin): Promise<void> {
  const { fallas, motivos } = contarFallas(fin.resumen);
  const ok = (fin.ok ?? true) && fallas === 0;
  const resumen = serializar(fin.resumen);

  await cerrar(corrida, { ok, resumen });

  if (ok) return;

  const detalle = motivos.length
    ? motivos.join(", ")
    : "el cron la marcó como fallida";

  await alertar(corrida, {
    asunto: `[hotel-saas] El cron "${corrida.tarea}" terminó con problemas`,
    lineas: [
      `La corrida terminó, pero adentro falló algo: ${detalle}.`,
      "",
      "El informe completo está abajo y también en la tabla corridas_cron.",
      "Los hoteles que fallaron están en `detalle`, cada uno con su motivo.",
      "",
      resumen,
    ],
    // Sin Error real: se arma uno para que Sentry lo agrupe por tarea.
    error: new Error(
      `El cron "${corrida.tarea}" terminó con fallas parciales (${detalle})`,
    ),
  });
}

/**
 * Cierra la corrida como fallida. Nunca tira.
 *
 * Es para el `catch`: lo que llegue acá tumbó el cron entero, no un hotel.
 */
export async function fallarCorrida(
  corrida: Corrida,
  error: unknown,
): Promise<void> {
  await nuncaTira(`el registro de la falla de "${corrida.tarea}"`, () =>
    registrarFalla(corrida, error),
  );
}

async function registrarFalla(corrida: Corrida, error: unknown): Promise<void> {
  const texto = describirError(error);

  await cerrar(corrida, { ok: false, error: texto });

  await alertar(corrida, {
    asunto: `[hotel-saas] El cron "${corrida.tarea}" FALLÓ`,
    lineas: [
      "La corrida se cortó por un error: no llegó a hacer su trabajo.",
      "",
      corrida.tarea === "suscripciones"
        ? "Mientras esto siga fallando, ninguna prueba vence y ninguna " +
          "suspensión avanza: los estados quedan congelados."
        : corrida.tarea === "checkout"
          ? "Mientras esto siga fallando, las habitaciones no se liberan " +
            "solas y la recepción las ve ocupadas."
          : "Mientras esto siga fallando, la tabla de rate limiting crece " +
            "sin límite.",
      "",
      texto,
    ],
    error,
  });
}

/**
 * Envoltorio para el cuerpo de un cron: abre la corrida, corre el trabajo y la
 * cierra bien o mal según cómo haya salido.
 *
 *     export const GET = rutaPublica(async (req) => {
 *       verificarCron(req);
 *       return conRegistro("checkout", async () => {
 *         ...
 *         return { ok: true, hoteles_con_error: 0, detalle };
 *       });
 *     });
 *
 * Devuelve lo mismo que `trabajo`, así que el cuerpo de la respuesta no
 * cambia: lo que se agrega es la fila y el correo.
 */
export async function conRegistro<T extends Resumen>(
  tarea: Tarea,
  trabajo: () => Promise<T>,
): Promise<T> {
  const corrida = await empezarCorrida(tarea);

  let resumen: T;

  /*
   * El try envuelve SOLO el trabajo, no el cierre de la corrida.
   *
   * Con `await terminarCorrida(...)` adentro del try, cualquier tropiezo al
   * registrar —la base que no responde justo en el update, un serializar que
   * se atraganta— caía en este mismo catch y se trataba como si hubiera
   * fallado el cron: se pisaba la fila que ya había quedado bien, salía un
   * correo diciendo "la corrida se cortó, no llegó a hacer su trabajo" cuando
   * el trabajo estaba hecho, y el error se relanzaba como 500. O sea:
   * registrar habría sido el motivo por el que el cron figura fallado, que es
   * exactamente lo que este módulo promete que no puede pasar.
   */
  try {
    resumen = await trabajo();
  } catch (error) {
    await fallarCorrida(corrida, error);
    /*
     * Se relanza a propósito. rutaPublica lo convierte en 500 y Vercel marca
     * la invocación como fallida; tragarlo acá dejaría el cron en verde en el
     * panel mientras la base dice lo contrario, que es la peor combinación.
     *
     * Efecto secundario conocido: el error llega a Sentry dos veces, una con
     * la etiqueta `cron/<tarea>` (desde acá) y otra con la ruta (desde el
     * manejarError de api.ts). Son el mismo error, no dos fallas.
     */
    throw error;
  }

  await terminarCorrida(corrida, { resumen });
  return resumen;
}

/* ─────────── QUÉ CUENTA COMO FALLA ─────────── */

/*
 * Campos del informe que, con un número mayor a cero, significan que la
 * corrida terminó pero algo adentro se rompió en silencio.
 *
 * Está acotado a una lista escrita a mano en vez de adivinar por el nombre:
 * agregar un campo nuevo tiene que ser una decisión, no un accidente de
 * nomenclatura. Los dos de hoy salen de los crons que ya existen:
 *
 *   hoteles_con_error   → un hotel cuyo procesamiento se revirtió (checkout y
 *                         suscripciones). Los demás siguieron.
 *   avisos_sin_entregar → un dueño al que se le cambió el estado de la
 *                         suscripción y el correo no salió. Como la clave de
 *                         idempotencia ya quedó reservada, ese aviso NO se
 *                         reintenta nunca: se enteran acá o no se enteran.
 */
const CAMPOS_DE_FALLA = ["hoteles_con_error", "avisos_sin_entregar"] as const;

/** Cuántas fallas parciales declara el informe, y con qué nombre. */
export function contarFallas(resumen: Resumen): {
  fallas: number;
  motivos: string[];
} {
  const motivos: string[] = [];
  let fallas = 0;
  let contadoPorCampo = false;

  for (const campo of CAMPOS_DE_FALLA) {
    const valor = resumen[campo];
    if (typeof valor === "number" && valor > 0) {
      fallas += valor;
      motivos.push(`${campo} = ${valor}`);
      if (campo === "hoteles_con_error") contadoPorCampo = true;
    }
  }

  /*
   * Red de seguridad: un cron que anota los errores en `detalle` pero se
   * olvida del contador de arriba dispara el aviso igual. Se saltea cuando
   * `hoteles_con_error` ya vino, para no contar dos veces lo mismo.
   */
  const detalle = resumen.detalle;
  if (!contadoPorCampo && Array.isArray(detalle)) {
    const conError = detalle.filter(
      (fila) =>
        typeof fila === "object" &&
        fila !== null &&
        typeof (fila as { error?: unknown }).error === "string",
    ).length;

    if (conError > 0) {
      fallas += conError;
      motivos.push(`${conError} fila(s) del detalle con error`);
    }
  }

  return { fallas, motivos };
}

/* ─────────── ESCRITURA ─────────── */

async function cerrar(
  corrida: Corrida,
  datos: { ok: boolean; resumen?: string; error?: string },
): Promise<void> {
  if (!corrida.id) return;

  try {
    await db
      .update(corridasCron)
      .set({
        terminadoEn: new Date(),
        ok: datos.ok,
        resumen: datos.resumen ?? null,
        error: datos.error ?? null,
      })
      // Direccionada por id: la tabla no tiene hotelId y no hay tenant que
      // fijar, así que el id de la fila que abrimos es todo el filtro.
      .where(eq(corridasCron.id, corrida.id));
  } catch (error) {
    console.error(
      `[registro-cron] No se pudo cerrar la corrida ${corrida.id} de ` +
        `"${corrida.tarea}". Va a quedar como corrida abierta:`,
      error,
    );
  }
}

/* ─────────── AVISO A LA ADMINISTRACIÓN ─────────── */

type Alerta = {
  asunto: string;
  lineas: string[];
  /** Lo que también se manda a Sentry. */
  error: unknown;
};

/**
 * Avisa que una corrida salió mal. Nunca tira.
 *
 * Tres destinos, EN ESTE ORDEN y por este motivo: si el cron se pasa de los
 * 60 s de maxDuration, Vercel mata el proceso en el medio de esta función y lo
 * que quedó atrás no pasa. Así que primero va lo instantáneo y lo que más
 * sirve.
 *
 *   1. La consola. Cuesta cero y queda aunque no haya ninguna de las dos
 *      variables configuradas.
 *   2. El correo a ADMIN_EMAIL: es lo único de los tres que llega a un
 *      teléfono un domingo.
 *   3. Sentry, vía reportarError. Agrupa, guarda el stack y sobrevive a la
 *      rotación de los logs de Vercel; nada de eso urge a los dos minutos.
 */
async function alertar(corrida: Corrida, alerta: Alerta): Promise<void> {
  const duracion = `${Math.round((Date.now() - corrida.iniciadoEn.getTime()) / 1000)} s`;

  const encabezado = [
    `Tarea:      ${corrida.tarea}`,
    `Arrancó:    ${corrida.iniciadoEn.toISOString()}`,
    `Duró:       ${duracion}`,
    `Entorno:    ${process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "development"}`,
    `Corrida:    ${corrida.id ?? "(no se pudo registrar en la base)"}`,
  ];

  const cuerpo = [...encabezado, "", ...alerta.lineas].join("\n");

  console.error(`[registro-cron] ${alerta.asunto}`);

  await mandarCorreos(corrida, alerta, cuerpo);

  try {
    await reportarError(alerta.error, {
      ruta: `cron/${corrida.tarea}`,
      metodo: "GET",
      extra: { corrida: corrida.id },
    });
  } catch {
    // reportarError promete no tirar, pero este camino no puede depender de
    // que esa promesa se cumpla.
  }
}

async function mandarCorreos(
  corrida: Corrida,
  alerta: Alerta,
  cuerpo: string,
): Promise<void> {
  const destinatarios = destinatariosAdmin();

  if (destinatarios.length === 0) {
    // Sin la variable no se rompe nada: queda el aviso completo en el log,
    // igual que hacen correo.ts y observar.ts cuando les falta la suya.
    console.error(
      "\n[registro-cron] ADMIN_EMAIL no está configurada, así que este aviso " +
        "NO le llegó a nadie: queda acá y nada más. Ponela en las variables " +
        "del proyecto — es la dirección del que opera la plataforma, no la " +
        "de ningún hotel.\n" +
        "  ------------------------------------------------------------\n" +
        cuerpo +
        "\n  ------------------------------------------------------------\n",
    );
    return;
  }

  const html =
    cuerpo
      .split("\n\n")
      .map((bloque) => `<pre style="white-space:pre-wrap;margin:0 0 1em">${escaparHtml(bloque)}</pre>`)
      .join("") +
    "<p>Últimas corridas de cada cron: " +
    "<code>GET /api/cron/estado</code> con el header " +
    "<code>Authorization: Bearer $CRON_SECRET</code>.</p>";

  for (const para of destinatarios) {
    try {
      const salio = await enviarCorreo({
        para,
        asunto: alerta.asunto,
        texto:
          cuerpo +
          "\n\nÚltimas corridas de cada cron:\n" +
          "  GET /api/cron/estado  (header: Authorization: Bearer $CRON_SECRET)\n",
        html,
      });

      if (!salio) {
        console.error(
          `[registro-cron] El aviso de "${corrida.tarea}" no se pudo entregar. ` +
            "Revisá RESEND_API_KEY y CORREO_DESDE.",
        );
      }
    } catch (error) {
      // Un correo que no sale no puede tumbar el cron ni tapar lo que ya se
      // registró en la base. No se loguea la dirección.
      console.error(
        `[registro-cron] Falló el envío del aviso de "${corrida.tarea}":`,
        error,
      );
    }
  }
}

/**
 * A quién avisarle. Acepta varias direcciones separadas por coma o punto y
 * coma: un solo destinatario significa que el día que esa persona esté en un
 * avión nadie se entera de nada.
 */
function destinatariosAdmin(): string[] {
  return (process.env.ADMIN_EMAIL ?? "")
    .split(/[,;]/)
    .map((d) => d.trim())
    .filter((d) => d.includes("@"));
}

/* ─────────── AUXILIARES ─────────── */

function serializar(resumen: Resumen): string {
  let texto: string;

  try {
    texto = JSON.stringify(resumen, null, 2);
  } catch {
    // Referencias circulares o un BigInt suelto. Guardar algo servible es
    // mejor que no guardar nada por un problema de formato.
    texto = String(resumen);
  }

  return recortar(texto, MAX_RESUMEN);
}

function describirError(error: unknown): string {
  if (!(error instanceof Error)) return recortar(String(error), MAX_ERROR);

  const stack = (error.stack ?? "")
    .split("\n")
    .slice(1, 11)
    .join("\n");

  return recortar(
    `${error.name}: ${error.message}` + (stack ? `\n${stack}` : ""),
    MAX_ERROR,
  );
}

function recortar(texto: string, maximo: number): string {
  return texto.length <= maximo
    ? texto
    : `${texto.slice(0, maximo)}\n… (recortado; eran ${texto.length} caracteres)`;
}
