import { execFileSync } from "node:child_process";
import { once } from "node:events";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { config } from "dotenv";
import { Pool, type PoolClient } from "@neondatabase/serverless";

/*
 * Volcado lógico de la base a un archivo .sql que se puede restaurar de verdad.
 *
 *     npm run db:respaldar                        → ./respaldos/<fecha>.sql
 *     npm run --silent db:respaldar -- --a-stdout → a stdout, para redirigir
 *     npm run db:respaldar -- --salida ruta.sql   → a una ruta puntual
 *     npm run db:restaurar -- respaldos/x.sql     → lo aplica
 *
 * ⚠️ EL `--silent` NO ES DECORATIVO. `npm run` imprime su propio encabezado
 * ("> hotel-saas@0.1.0 db:respaldar") en la salida estándar. Redirigiendo sin
 * `--silent`, esas dos líneas quedan al principio del .sql, no son comentarios
 * SQL válidos y el archivo entero no se puede restaurar. Se descubre el día que
 * hace falta. Si preferís no acordarte: `npx tsx scripts/respaldar.mts
 * --a-stdout > archivo.sql` no pasa por npm y no tiene el problema.
 *
 *
 * POR QUÉ ESTE SCRIPT Y NO pg_dump
 *
 * pg_dump es mejor herramienta y si está instalado, usalo (el comando exacto
 * está en docs/RESPALDOS.md). Este script existe porque no siempre está:
 *
 *   - En esta máquina de desarrollo no hay pg_dump ni psql (Windows, sin
 *     PostgreSQL local: el proyecto nunca lo necesitó porque la base es Neon).
 *     Un respaldo que hay que instalar algo para correr es un respaldo que no
 *     se corre.
 *   - pg_dump se niega a trabajar contra un servidor más nuevo que él. El
 *     runner de GitHub Actions trae un cliente de una versión y Neon corre otra;
 *     el día que Neon actualice el motor, el respaldo automático empieza a
 *     fallar con "server version mismatch" sin que nadie haya tocado nada.
 *   - @neondatabase/serverless ya es dependencia de producción. Cero
 *     instalación, misma versión en la laptop y en CI, y funciona igual en
 *     Windows, Linux y Mac.
 *
 * Lo que se pierde: pg_dump vuelca también el esquema. Este vuelca SOLO DATOS.
 * El esquema de este proyecto vive en drizzle/ y se aplica con `npm run
 * db:migrar` — que además re-afirma las policies de RLS y la restricción
 * anti-sobreventa, cosas que un pg_dump de datos tampoco traería. Por eso el
 * encabezado del archivo anota el commit y la última migración: para saber
 * contra qué esquema hay que restaurarlo.
 *
 *
 * LA TRAMPA QUE HACE QUE UN RESPALDO SALGA VACÍO Y NADIE SE ENTERE
 *
 * Las 11 tablas de dominio tienen RLS con FORCE. Conectándose con `app_runtime`
 * —el rol de la aplicación, el que está en DATABASE_URL— y sin fijar
 * `app.current_hotel_id`, cada una de esas tablas devuelve CERO FILAS. Sin
 * error. El script terminaría con un "listo", el archivo pesaría dos kilobytes
 * y adentro no habría ni una reserva. Eso se descubre a los seis meses, cuando
 * se lo necesita.
 *
 * Por eso acá se exige lo contrario de lo que exige la aplicación: el rol tiene
 * que poder SALTEAR RLS. Se comprueba con row_security_active() tabla por tabla
 * —que es la pregunta correcta, porque contempla el bypass heredado por
 * pertenecer a neon_superuser, cosa que mirar pg_roles.rolbypassrls no hace— y
 * si alguna tabla queda filtrada, el script se planta y no escribe nada.
 *
 *
 * POR QUÉ TODO EL VOLCADO VA EN UNA SOLA TRANSACCIÓN REPEATABLE READ
 *
 * Las tablas se leen de a una, padres primero. Sin un snapshot único, entre que
 * se lee `clientes` y se lee `reservas` alguien puede cargar un cliente nuevo y
 * su reserva: la reserva entra al archivo y el cliente no, y al restaurar
 * rebota contra la clave foránea. Con REPEATABLE READ todas las tablas se leen
 * del mismo instante y el archivo es consistente consigo mismo. (No va un
 * número acá a propósito: son 19 hoy y el sentido de descubrirlas del catálogo
 * es que mañana puedan ser otras sin que nadie toque este archivo.)
 *
 *
 * POR QUÉ LOS VALORES LOS FORMATEA POSTGRES Y NO JAVASCRIPT
 *
 * Cada fila se pide ya escrita como literal SQL
 * (`quote_nullable(columna::text)`). No es una vuelta de más: es lo que hace
 * que el archivo sea exacto.
 *
 *   - `double precision` es lo que guarda la plata (montos, señas, precios).
 *     Pasándolo por un Number de JavaScript y volviéndolo a imprimir se pierden
 *     dígitos. La representación de texto de Postgres vuelve a entrar exacta.
 *   - `timestamptz` en JavaScript es un Date, y un Date impreso arrastra la zona
 *     horaria de la máquina que corrió el respaldo. El texto de Postgres lleva
 *     el offset adentro y no depende de nadie.
 *   - Las comillas, los backslashes y los saltos de línea de un texto libre
 *     (`eventos_pago.cuerpo` guarda el JSON crudo del webhook) los escapa
 *     quote_nullable con las reglas de Postgres, no con una expresión regular
 *     escrita a mano.
 *
 *
 * LAS TABLAS SE DESCUBREN DEL CATÁLOGO, NO DE UNA LISTA
 *
 * Una lista escrita a mano envejece: se agrega una tabla, nadie se acuerda de
 * este archivo, y esa tabla deja de respaldarse en silencio. Acá las tablas,
 * sus columnas y el orden entre ellas salen de pg_class / pg_constraint en cada
 * corrida, y el orden se calcula ordenando el grafo de claves foráneas (padres
 * antes que hijos). Una tabla nueva entra sola.
 */

config({ path: ".env.local" });

/* ─────────── ARGUMENTOS ─────────── */

const args = process.argv.slice(2);

if (args.includes("--ayuda") || args.includes("-h") || args.includes("--help")) {
  process.stdout.write(ayuda());
  process.exit(0);
}

const aStdout = args.includes("--a-stdout");
const rutaRestaurar = leerValor("--restaurar");
const salidaPedida = leerValor("--salida");

if (aStdout && salidaPedida) {
  abortar("--a-stdout y --salida son incompatibles: elegí uno.");
}

/*
 * Va contra el rol DUEÑO (DATABASE_URL_UNPOOLED), igual que las migraciones.
 * DATABASE_URL es app_runtime, que es exactamente el rol que NO puede leer las
 * tablas de dominio (ver el comentario largo de arriba). Se acepta igual como
 * último recurso —una máquina que solo tiene esa variable configurada— porque
 * la verificación de RLS de más abajo lo va a frenar con un mensaje claro antes
 * de escribir un archivo vacío.
 *
 * `||` y no `??`: una variable que EXISTE pero está VACÍA llega como cadena
 * vacía, no como undefined, y `??` la dejaría pasar. Es el caso normal en CI
 * —en GitHub Actions, un `env:` que apunta a un secreto sin cargar define la
 * variable en cadena vacía— y también el de un .env.local con la línea a medio
 * escribir. Sin esto, el driver termina yendo a los valores por defecto
 * (localhost) y el error no nombra la causa. scripts/migrar.mts ya usa un
 * chequeo por falsedad; esto lo iguala.
 */
const url: string =
  process.env.DATABASE_URL_UNPOOLED ||
  process.env.DATABASE_URL ||
  abortar(
    "Falta DATABASE_URL_UNPOOLED en .env.local (es la del rol dueño, la que\n" +
      "sale del panel de Neon). Ver .env.example.\n\n" +
      "Si la variable está pero vacía, es lo mismo que no estar.",
  );

/*
 * El endpoint POOLED no es lugar para esto, y es un aviso y no un abort porque
 * en general funciona.
 *
 * Todo el volcado es UNA transacción REPEATABLE READ que puede durar minutos.
 * Un pooler en modo transacción sostiene esa conexión del lado del servidor
 * todo ese tiempo —que es exactamente lo que un pooler existe para no hacer— y
 * los `set local` de más abajo dependen de que la sesión sea la misma de punta
 * a punta. El secreto y el .env.example piden el endpoint DIRECTO (sin
 * "-pooler") justamente por esto. Mismo aviso que scripts/migrar.mts.
 */
if (url.includes("-pooler")) {
  process.stderr.write(
    "\n⚠️  La connection string es la del endpoint POOLED. El volcado corre en\n" +
      "   una sola transacción larga y el pooler no está para eso. Usá el host\n" +
      "   sin '-pooler' (DATABASE_URL_UNPOOLED, el directo del panel de Neon).\n\n",
  );
}

const pool = new Pool({ connectionString: url });

try {
  if (rutaRestaurar) {
    await restaurar(rutaRestaurar);
  } else {
    await respaldar();
  }
} finally {
  await pool.end();
}

/* ═══════════════════════════════════════════════════════════════════════════
 * RESPALDAR
 * ═══════════════════════════════════════════════════════════════════════════ */

async function respaldar(): Promise<void> {
  const destino = aStdout ? null : resolve(salidaPedida ?? rutaPorFecha());

  // Un cliente dedicado y no `pool.query`: todo el volcado tiene que correr en
  // la MISMA sesión, que es donde vive la transacción del snapshot.
  const cli = await pool.connect();

  const filasPorTabla: Record<string, number> = {};
  let total = 0;

  try {
    await cli.query("begin");
    // Debe ser la primera sentencia de la transacción.
    await cli.query(
      "set transaction isolation level repeatable read, read only",
    );

    // `local`: valen para esta transacción y no ensucian la conexión.
    //   timezone=UTC          → los timestamptz salen con offset +00 siempre,
    //                           sin importar dónde se corrió el respaldo.
    //   extra_float_digits=3  → los double precision salen con los dígitos que
    //                           hacen falta para volver a entrar idénticos.
    //   standard_conforming_strings=on → quote_nullable escapa con las reglas
    //                           que el archivo declara en su encabezado.
    //   los dos timeouts en 0 → un volcado largo no se corta a la mitad.
    await cli.query(`
      set local timezone = 'UTC';
      set local datestyle = 'ISO, DMY';
      set local extra_float_digits = 3;
      set local standard_conforming_strings = on;
      set local statement_timeout = 0;
      set local idle_in_transaction_session_timeout = 0;
    `);

    // TODAS las comprobaciones ANTES de crear el archivo. Un .sql de cero bytes
    // tirado en respaldos/ porque el script se plantó es peor que no tener
    // nada: dentro de un mes parece un respaldo.
    const info = await datosDeLaBase(cli);
    await verificarQueSeVeTodo(cli);
    const tablas = await inventariar(cli);

    log(`\nRespaldando ${info.base} (${tablas.length} tablas)\n`);

    /*
     * Se escribe en un archivo `.parcial` y recién al final se le saca el
     * sufijo. Si el volcado se corta a la mitad —se cae la red, se corta la
     * transacción— lo que queda en el disco NO tiene nombre de respaldo bueno,
     * y nadie lo va a agarrar a las 3 de la mañana creyendo que está completo.
     */
    const enCurso = destino ? `${destino}.parcial` : null;

    if (enCurso) mkdirSync(dirname(enCurso), { recursive: true });

    const salida = enCurso
      ? createWriteStream(enCurso, { encoding: "utf8" })
      : process.stdout;

    /** Escribe respetando la contrapresión: sin esto, una base grande llena la
     *  memoria del proceso en vez de ir al disco. */
    const escribir = async (texto: string) => {
      if (!salida.write(texto)) await once(salida, "drain");
    };

    try {
      await escribir(encabezado(info, tablas));
      await escribir(PREAMBULO);

      for (const t of tablas) {
        const n = await volcarTabla(cli, t, escribir);
        filasPorTabla[t.nombre] = n;
        total += n;
        log(`  ${t.nombre.padEnd(24)} ${String(n).padStart(8)} filas`);
      }

      await escribir(await volcarSecuencias(cli));
      await escribir(verificacionFinal(filasPorTabla));
      await escribir("\ncommit;\n\n-- fin del respaldo\n");
    } catch (error) {
      if (enCurso) {
        salida.end();
        await once(salida, "finish").catch(() => {});
        rmSync(enCurso, { force: true });
      }
      throw error;
    }

    if (enCurso && destino) {
      salida.end();
      await once(salida, "finish");
      renameSync(enCurso, destino);
    }

    // El COMMIT de una transacción de solo lectura no escribe nada; cierra el
    // snapshot y libera la conexión.
    await cli.query("commit");
  } catch (error) {
    await cli.query("rollback").catch(() => {});
    throw error;
  } finally {
    cli.release();
  }

  const resumen = `${total} filas en ${tablasConDatos(filasPorTabla)} tablas`;

  if (destino) {
    const kb = Math.max(1, Math.round(statSync(destino).size / 1024));

    log(`\n  ${resumen} · ${kb} kB`);
    log(`  ${destino}\n`);
    log("Este archivo NO va al repositorio (respaldos/ está en .gitignore) y");
    log("tiene datos personales de huéspedes adentro. Copialo AFUERA de Neon:");
    log("un respaldo guardado en el mismo lugar que el original no es un");
    log("respaldo.\n");
    log("Ver docs/RESPALDOS.md — cómo restaurarlo y dónde guardarlo.\n");
  } else {
    log(`\n  ${resumen}\n`);
  }

  if (total === 0) {
    log(
      "⚠️  El respaldo salió VACÍO. Si la base tiene datos, el rol de la\n" +
        "    connection string no los está viendo. Ver docs/RESPALDOS.md.\n",
    );
  }
}

/* ─────────── LO QUE HAY EN LA BASE ─────────── */

type InfoBase = {
  base: string;
  host: string;
  rol: string;
  version: string;
  migracionesAplicadas: number;
};

async function datosDeLaBase(cli: PoolClient): Promise<InfoBase> {
  const { rows } = await cli.query<{
    base: string;
    rol: string;
    version: string;
  }>(
    "select current_database() as base, current_user as rol, version() as version",
  );

  /*
   * Primero se pregunta si la tabla existe y recién después se la cuenta.
   *
   * No es una vuelta de más: esto corre DENTRO de la transacción del snapshot,
   * y en Postgres una consulta que falla aborta la transacción entera. Un
   * try/catch alrededor de "select count(*) from drizzle.__drizzle_migrations"
   * atraparía el error en JavaScript, sí, pero la transacción ya quedaría
   * muerta y todo el volcado que viene después fallaría con "current
   * transaction is aborted". Y eso pasa justo en las bases creadas con
   * db:push, que son las que no tienen esa tabla.
   */
  const { rows: reg } = await cli.query<{ existe: boolean }>(
    "select to_regclass('drizzle.__drizzle_migrations') is not null as existe",
  );

  let migracionesAplicadas = -1;

  if (reg[0]?.existe) {
    const r = await cli.query<{ n: string }>(
      "select count(*) as n from drizzle.__drizzle_migrations",
    );
    migracionesAplicadas = Number(r.rows[0]?.n ?? 0);
  }

  // El host sin credenciales: el archivo se manda por mail o se sube a un
  // bucket, y la contraseña de la base no puede viajar adentro.
  let host = "desconocido";
  try {
    host = new URL(url).host;
  } catch {
    /* connection string con formato raro; no vale la pena romper por esto */
  }

  return {
    base: rows[0].base,
    rol: rows[0].rol,
    host,
    version: rows[0].version.split(" ").slice(0, 2).join(" "),
    migracionesAplicadas,
  };
}

/**
 * Se planta si el rol de la conexión queda sujeto a RLS.
 *
 * row_security_active() contesta la pregunta que importa —"¿a MÍ me van a
 * filtrar esta tabla?"— y contempla el bypass heredado por pertenecer a
 * neon_superuser. Mirar pg_roles.rolbypassrls no alcanza: puede decir false en
 * un rol que igual saltea RLS por herencia, y la mentira sería al revés (nos
 * plantaríamos con un rol que sí sirve).
 */
async function verificarQueSeVeTodo(cli: PoolClient): Promise<void> {
  const { rows } = await cli.query<{ tabla: string }>(`
    select c.relname as tabla
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'r'
      and c.relrowsecurity
      and row_security_active(c.oid::regclass)
    order by c.relname
  `);

  if (rows.length === 0) return;

  abortar(
    `El rol de esta conexión no puede leer ${rows.length} tabla(s): ` +
      `${rows.map((r) => r.tabla).join(", ")}.\n\n` +
      "Row Level Security las filtra y devolverían CERO FILAS, así que el\n" +
      "respaldo saldría vacío sin ningún error. Por eso el script no escribe\n" +
      "nada.\n\n" +
      "Pasa cuando la connection string es la de `app_runtime` (DATABASE_URL,\n" +
      "la que usa la aplicación). El respaldo tiene que correr con el rol\n" +
      "dueño, o sea DATABASE_URL_UNPOOLED — la que sale del panel de Neon.\n\n" +
      "Es al revés que en la aplicación, y es a propósito: la app necesita un\n" +
      "rol que NO pueda saltear el aislamiento, y el respaldo necesita uno que\n" +
      "sí. Ver docs/RESPALDOS.md.",
  );
}

type Tabla = { nombre: string; columnas: string[]; pk: string | null };

async function inventariar(cli: PoolClient): Promise<Tabla[]> {
  // attgenerated = '': las columnas generadas las calcula Postgres y no se
  // pueden insertar. Hoy no hay ninguna; el filtro está para el día que haya.
  const { rows: cols } = await cli.query<{ tabla: string; columna: string }>(`
    select c.relname as tabla, a.attname as columna
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid
    where n.nspname = 'public'
      and c.relkind = 'r'
      and a.attnum > 0
      and not a.attisdropped
      and a.attgenerated = ''
    order by c.relname, a.attnum
  `);

  if (cols.length === 0) {
    abortar(
      "No hay ninguna tabla en el esquema `public`. ¿Es la base correcta?\n" +
        "Si es una base nueva: npm run db:migrar",
    );
  }

  /*
   * El descubrimiento de arriba toma `relkind = 'r'` (tabla común). Todo lo
   * demás que pueda guardar filas —particionadas, foráneas, vistas
   * materializadas— queda afuera. Hoy no hay ninguna, y el día que aparezca
   * una, lo peligroso no es que este script no la vuelque: es que no la
   * vuelque SIN DECIRLO. El aviso sale por stderr/stdout, no aborta: una tabla
   * rara no es motivo para quedarse sin el respaldo de todas las demás.
   */
  const { rows: otras } = await cli.query<{ tabla: string; clase: string }>(`
    select c.relname as tabla, c.relkind::text as clase
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('p', 'f', 'm')
    order by c.relname
  `);

  if (otras.length > 0) {
    const nombres = otras.map((o) => `${o.tabla} (relkind=${o.clase})`);
    aviso(
      `ESTE RESPALDO NO INCLUYE: ${nombres.join(", ")}. Son particionadas, ` +
        "foráneas o vistas materializadas, y este script solo vuelca tablas " +
        "comunes. Ver docs/RESPALDOS.md.",
    );
  }

  // Clave primaria de una sola columna: es por donde se pagina.
  const { rows: pks } = await cli.query<{ tabla: string; columna: string }>(`
    select c.relname as tabla, a.attname as columna
    from pg_index i
    join pg_class c on c.oid = i.indrelid
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attnum = i.indkey[0]
    where i.indisprimary and n.nspname = 'public' and i.indnatts = 1
  `);

  const { rows: fks } = await cli.query<{ hija: string; padre: string }>(`
    select hija.relname as hija, padre.relname as padre
    from pg_constraint con
    join pg_class hija on hija.oid = con.conrelid
    join pg_class padre on padre.oid = con.confrelid
    join pg_namespace n on n.oid = hija.relnamespace
    where con.contype = 'f' and n.nspname = 'public'
  `);

  const porTabla = new Map<string, Tabla>();
  for (const { tabla, columna } of cols) {
    const t = porTabla.get(tabla) ?? { nombre: tabla, columnas: [], pk: null };
    t.columnas.push(columna);
    porTabla.set(tabla, t);
  }
  for (const { tabla, columna } of pks) {
    const t = porTabla.get(tabla);
    if (t) t.pk = columna;
  }

  const nombres = [...porTabla.keys()];

  for (const t of porTabla.values()) {
    if (!t.pk) {
      aviso(
        `${t.nombre}: sin clave primaria de una sola columna, se lee de una ` +
          "sola vez (puede pesar en memoria si tiene muchas filas).",
      );
    }
  }

  const autoReferencias = fks
    .filter((f) => f.hija === f.padre)
    .map((f) => f.hija);
  if (autoReferencias.length > 0) {
    aviso(
      `${[...new Set(autoReferencias)].join(", ")} se referencia(n) a sí ` +
        "misma(s): el orden DENTRO de la tabla puede rebotar al restaurar.",
    );
  }

  return ordenarPorDependencias(nombres, fks).map((n) => porTabla.get(n)!);
}

/**
 * Padres antes que hijos, para que las claves foráneas se cumplan al restaurar.
 *
 * Es un orden topológico (Kahn) sobre el grafo de claves foráneas. El desempate
 * alfabético es a propósito: dos respaldos de la misma base dan archivos
 * comparables con diff, que es lo que se hace cuando algo no cierra.
 */
function ordenarPorDependencias(
  tablas: string[],
  fks: { hija: string; padre: string }[],
): string[] {
  const padres = new Map<string, Set<string>>();
  for (const t of tablas) padres.set(t, new Set());

  for (const { hija, padre } of fks) {
    if (hija === padre) continue; // se avisa aparte; no ordena nada entre tablas
    if (!padres.has(hija) || !padres.has(padre)) continue;
    padres.get(hija)!.add(padre);
  }

  const orden: string[] = [];
  const listo = new Set<string>();

  while (orden.length < tablas.length) {
    const disponibles = tablas
      .filter((t) => !listo.has(t))
      .filter((t) => [...padres.get(t)!].every((p) => listo.has(p)))
      .sort();

    if (disponibles.length === 0) {
      const trabadas = tablas.filter((t) => !listo.has(t));
      abortar(
        `Hay un ciclo de claves foráneas entre: ${trabadas.join(", ")}.\n` +
          "No existe un orden de inserción que las respete a todas. Hay que\n" +
          "declarar alguna de esas claves como DEFERRABLE INITIALLY DEFERRED\n" +
          "y volcar dentro de una transacción, o romper el ciclo.",
      );
    }

    for (const t of disponibles) {
      orden.push(t);
      listo.add(t);
    }
  }

  return orden;
}

/* ─────────── UNA TABLA ─────────── */

/** Una fila del volcado: el INSERT ya armado y el valor del cursor. */
type FilaVolcado = { fila: string; cursor: string | null };

const FILAS_POR_PAGINA = 500;

async function volcarTabla(
  cli: PoolClient,
  tabla: Tabla,
  escribir: (t: string) => Promise<void>,
): Promise<number> {
  const columnas = tabla.columnas.map(id).join(", ");

  /*
   * Cada fila vuelve ya escrita como literal SQL: "('uuid', 'texto', 7000)".
   *
   * concat_ws saltea los argumentos NULL, pero quote_nullable NUNCA devuelve
   * NULL —para una columna nula devuelve el texto 'NULL' sin comillas— así que
   * no se puede saltear ninguna columna y el orden siempre cierra con la lista
   * del INSERT.
   */
  const literales = tabla.columnas
    .map((c) => `quote_nullable(${id(c)}::text)`)
    .join(", ");

  let filas = 0;
  let cursor: string | null = null;
  let primera = true;

  for (;;) {
    const pk = tabla.pk;

    // El tipo va explícito: sin él, TypeScript intenta inferirlo desde `cursor`,
    // que se reasigna más abajo a partir de `rows` — y `rows` depende de esta
    // misma consulta. La inferencia se muerde la cola y cae en `any`.
    const consulta: string = pk
      ? `select format('(%s)', concat_ws(', ', ${literales})) as fila,
                ${id(pk)}::text as cursor
           from public.${id(tabla.nombre)}
          ${cursor === null ? "" : `where ${id(pk)} > $1`}
          order by ${id(pk)}
          limit ${FILAS_POR_PAGINA}`
      : `select format('(%s)', concat_ws(', ', ${literales})) as fila,
                null::text as cursor
           from public.${id(tabla.nombre)}`;

    // Sin parámetros se manda `undefined` y no un array vacío: con un array,
    // `pg` usa el protocolo extendido igual, y el simple es el que sirve para
    // lo demás de este archivo. Acá da lo mismo, pero la regla vale.
    // Igual que `consulta`: el tipo se anota a mano porque `cursor` se
    // reasigna desde estas filas y la inferencia se vuelve circular.
    const paginaFilas: FilaVolcado[] = (
      await cli.query<FilaVolcado>(
        consulta,
        pk && cursor !== null ? [cursor] : undefined,
      )
    ).rows;
    const rows = paginaFilas;

    if (rows.length === 0) break;

    if (primera) {
      await escribir(`\n-- ─────────── ${tabla.nombre} ───────────\n`);
      primera = false;
    }

    // Con `public.` adelante: el archivo se restaura con un rol que puede no
    // ser el mismo que lo generó, y Postgres pone "$user" primero en el
    // search_path. Sin el esquema explícito, un esquema homónimo del rol
    // desviaría los insert a otras tablas.
    await escribir(
      `insert into public.${id(tabla.nombre)} (${columnas}) values\n` +
        rows.map((r) => r.fila).join(",\n") +
        ";\n",
    );

    filas += rows.length;

    if (!pk || rows.length < FILAS_POR_PAGINA) break;
    cursor = rows[rows.length - 1].cursor;
  }

  if (filas === 0) {
    await escribir(`\n-- ${tabla.nombre}: sin filas\n`);
  }

  return filas;
}

/**
 * Las secuencias, si algún día hay alguna.
 *
 * Hoy todas las claves primarias son uuid con defaultRandom(), así que no hay
 * ninguna secuencia que restaurar. Está igual porque el día que alguien agregue
 * una columna `serial`, un respaldo que no la traiga deja la secuencia en 1 y
 * el primer insert después de restaurar choca contra una clave duplicada — un
 * error rarísimo de diagnosticar a las 3 de la mañana.
 */
async function volcarSecuencias(cli: PoolClient): Promise<string> {
  const { rows } = await cli.query<{ secuencia: string }>(`
    select c.relname as secuencia
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'S'
    order by c.relname
  `);

  if (rows.length === 0) return "";

  let salida = "\n-- ─────────── secuencias ───────────\n";

  for (const { secuencia } of rows) {
    const r = await cli.query<{ last_value: string; is_called: boolean }>(
      `select last_value, is_called from public.${id(secuencia)}`,
    );
    const s = r.rows[0];
    if (!s) continue;
    salida +=
      `select setval('public.${secuencia.replace(/'/g, "''")}', ` +
      `${s.last_value}, ${s.is_called});\n`;
  }

  return salida;
}

/* ─────────── LO QUE VA ESCRITO EN EL ARCHIVO ─────────── */

function encabezado(info: InfoBase, tablas: Tabla[]): string {
  const commit = commitDelRepo();
  const migracion = ultimaMigracionDelRepo();

  return `-- ============================================================================
-- RESPALDO DE hotel-saas — SOLO DATOS
--
-- Generado ....... ${new Date().toISOString()}
-- Base ........... ${info.base} @ ${info.host}
-- Rol ............ ${info.rol}
-- Postgres ....... ${info.version}
-- Tablas ......... ${tablas.length}
-- Commit del repo  ${commit}
-- Migraciones .... ${info.migracionesAplicadas >= 0 ? `${info.migracionesAplicadas} aplicadas en la base` : "la base no lleva registro (db:push)"}, última en el repo: ${migracion}
--
-- ⚠️ DATOS PERSONALES. Adentro hay nombres, DNI, teléfonos y correos de
--    huéspedes, hashes de contraseñas, hashes de claves de API del chatbot y
--    los datos bancarios de cobro de cada hotel. No se sube al repositorio, no
--    se manda por chat y no se deja en una carpeta compartida sin cifrar.
--
-- CÓMO SE RESTAURA (el detalle está en docs/RESPALDOS.md)
--
--   1. Una base VACÍA. Lo natural es un branch de Neon SIN DATOS — el
--      --schema-only no es opcional: un branch común copia las filas del
--      padre y el paso 4 se niega a correr sobre una base que ya tiene
--      hoteles.       neon branches create --name rescate --schema-only
--   2. SOLO si el branch es --schema-only (ya viene con las tablas y los
--      tipos, pero con el registro de migraciones VACÍO): hay que anotar
--      que ese esquema ya está, o el migrador arranca por 0000 y muere en
--      la primera línea con 'type "categoria_stock" already exists'.
--                        npm run db:migrar -- --marcar-aplicadas
--      En un proyecto de Neon nuevo y vacío este paso NO va.
--   3. RLS y anti-sobreventa: npm run db:migrar
--   4. Estos datos:    npm run db:restaurar -- <este archivo>
--      o con psql:     psql "$DATABASE_URL_UNPOOLED" -v ON_ERROR_STOP=1 -f <este archivo>
--   5. El rol de la app: npm run db:rol
--   6. Comprobar:      npm run db:verificar
--
-- Este archivo NO trae el esquema: lo trae el repositorio, en drizzle/. Se
-- restaura contra el commit anotado arriba. Con un esquema más nuevo puede
-- andar igual (las columnas nuevas toman su valor por defecto); con uno más
-- viejo va a fallar, fuerte y claro, en el primer insert que sobre una columna.
--
-- Todo va en UNA transacción: si algo falla, no queda nada a medias.
-- ============================================================================
`;
}

const PREAMBULO = `
set client_encoding = 'UTF8';
set standard_conforming_strings = on;
set datestyle = 'ISO, DMY';
set timezone = 'UTC';
set client_min_messages = notice;

begin;

-- ─────────── ANTES DE TOCAR NADA ───────────

do $respaldo$
declare
  hoteles_existentes bigint;
  tablas_filtradas text;
begin
  if to_regclass('public.hoteles') is null then
    raise exception
      'Esta base todavía no tiene el esquema. Corré primero: npm run db:migrar';
  end if;

  -- Con RLS activo sobre el rol que restaura, cada insert en una tabla de
  -- dominio rebota contra la policy (hotel_id no coincide con
  -- app.current_hotel_id, que acá no está fijado). Mejor un mensaje que miles
  -- de violaciones de policy.
  select string_agg(c.relname, ', ' order by c.relname)
    into tablas_filtradas
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relkind = 'r'
     and c.relrowsecurity
     and row_security_active(c.oid::regclass);

  if tablas_filtradas is not null then
    raise exception
      'El rol "%" está sujeto a RLS en: %. Los insert van a rebotar contra la policy. Restaurá con DATABASE_URL_UNPOOLED (el rol dueño), no con app_runtime.',
      current_user, tablas_filtradas;
  end if;

  -- Un respaldo se restaura sobre una base VACÍA. Sobre una que ya tiene
  -- hoteles, esto duplicaría todo en vez de recuperar algo. Para recuperar
  -- unas pocas filas dentro de una base que sigue viva, el procedimiento es
  -- otro y está en docs/RESPALDOS.md ("Recuperar unas filas sin pisar el resto").
  select count(*) into hoteles_existentes from hoteles;

  if hoteles_existentes > 0 then
    raise exception
      'Esta base ya tiene % hotel(es) cargados. Este archivo se restaura sobre una base VACÍA: aplicarlo acá duplicaría los datos en lugar de recuperarlos. Ver docs/RESPALDOS.md.',
      hoteles_existentes;
  end if;
end
$respaldo$;
`;

/**
 * Cuenta las filas restauradas y las compara contra las que había.
 *
 * Como todo corre en una transacción sobre una base vacía, los números tienen
 * que dar exactos. Si no dan, algo se perdió en el camino y es preferible que
 * la restauración falle entera —y se revierta— a que alguien se lleve una base
 * incompleta creyendo que está completa.
 */
function verificacionFinal(filas: Record<string, number>): string {
  const json = JSON.stringify(filas).replace(/'/g, "''");

  return `
-- ─────────── VERIFICACIÓN ───────────

do $respaldo$
declare
  esperado constant jsonb := '${json}'::jsonb;
  tabla text;
  esperadas bigint;
  hay bigint;
  total bigint := 0;
begin
  for tabla, esperadas in
    select key, value::bigint from jsonb_each_text(esperado)
  loop
    -- Con el esquema explícito: si el rol que restaura tiene un esquema propio
    -- adelante en su search_path (Postgres pone "$user" primero), %I a secas
    -- podría contar una tabla homónima que no es la que se acaba de llenar.
    execute format('select count(*) from public.%I', tabla) into hay;

    if hay <> esperadas then
      raise exception
        'La tabla % quedó con % fila(s) y el respaldo traía %. No se restauró nada.',
        tabla, hay, esperadas;
    end if;

    total := total + hay;
  end loop;

  raise notice 'Respaldo verificado: % filas en % tablas.',
    total, (select count(*) from jsonb_each(esperado));
end
$respaldo$;
`;
}

/* ═══════════════════════════════════════════════════════════════════════════
 * RESTAURAR
 * ═══════════════════════════════════════════════════════════════════════════ */

/**
 * Aplica un respaldo.
 *
 * Existe porque en esta máquina no hay psql, y un respaldo que no se puede
 * restaurar con lo que hay instalado no sirve de nada. Manda el archivo entero
 * como una consulta simple —igual que scripts/migrar.mts con los .sql de
 * drizzle/siempre—, así que el begin/commit que trae adentro vale y es todo o
 * nada.
 *
 * Para archivos muy grandes (decenas de MB) conviene psql, que va por partes en
 * vez de mandar todo en un mensaje. El límite exacto depende de la memoria de la
 * máquina; si este comando se queda sin aire, ese es el motivo.
 */
async function restaurar(ruta: string): Promise<void> {
  const archivo = resolve(ruta);

  if (!existsSync(archivo)) {
    abortar(`No existe el archivo: ${archivo}`);
  }

  const sql = readFileSync(archivo, "utf8");
  const kb = Math.round(statSync(archivo).size / 1024);

  if (!sql.includes("RESPALDO DE hotel-saas")) {
    abortar(
      `${archivo} no parece un respaldo de este sistema (le falta el\n` +
        "encabezado). Si lo generó otra herramienta, aplicalo con psql y\n" +
        "revisalo antes.",
    );
  }

  let destino = "la base configurada";
  try {
    destino = new URL(url).host;
  } catch {
    /* no vale la pena romper una restauración por esto */
  }

  log(`\nRestaurando ${archivo} (${kb} kB)`);
  log(`  hacia ${destino}\n`);
  for (const linea of sql.split("\n").slice(0, 8)) log(`  ${linea}`);
  log("");

  const cli = await pool.connect();

  // El `raise notice` de la verificación final llega por acá. Sin esto, la
  // única confirmación de que los números dieron sería el silencio.
  cli.on("notice", (aviso) => log(`  ${String(aviso?.message ?? aviso)}`));

  try {
    await cli.query(sql);
    log("\n  Listo. La base quedó con los datos del respaldo.\n");
    log("  Siguiente: npm run db:rol   (crea app_runtime en esta base)");
    log("             npm run db:verificar\n");
  } finally {
    cli.release();
  }
}

/* ═══════════════════════════════════════════════════════════════════════════
 * AUXILIARES
 * ═══════════════════════════════════════════════════════════════════════════ */

/** Identificador SQL entre comillas. Duplicar la comilla es el escape. */
function id(nombre: string): string {
  return `"${nombre.replace(/"/g, '""')}"`;
}

function rutaPorFecha(): string {
  // Windows no acepta ":" en un nombre de archivo, así que el ISO va con
  // guiones. Ordena alfabéticamente igual, que es de lo que se trata.
  const marca = new Date()
    .toISOString()
    .replace(/\.\d+Z$/, "Z")
    .replace(/:/g, "-");

  return resolve("respaldos", `hotel-saas-${marca}.sql`);
}

function commitDelRepo(): string {
  try {
    const sha = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();

    const sucio = execFileSync("git", ["status", "--porcelain"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();

    // Un respaldo hecho con cambios sin commitear puede corresponder a un
    // esquema que no está en ningún lado. Conviene que quede anotado.
    return sucio ? `${sha} (con cambios sin commitear)` : sha;
  } catch {
    return "desconocido (no se pudo leer git)";
  }
}

function ultimaMigracionDelRepo(): string {
  try {
    const journal = JSON.parse(
      readFileSync(resolve("drizzle", "meta", "_journal.json"), "utf8"),
    ) as { entries?: { tag?: string }[] };

    return journal.entries?.at(-1)?.tag ?? "desconocida";
  } catch {
    return "desconocida";
  }
}

function tablasConDatos(filas: Record<string, number>): number {
  return Object.values(filas).filter((n) => n > 0).length;
}

function leerValor(bandera: string): string | null {
  const conIgual = args.find((a) => a.startsWith(`${bandera}=`));
  if (conIgual) return conIgual.slice(bandera.length + 1);

  const i = args.indexOf(bandera);
  if (i === -1) return null;

  const valor = args[i + 1];
  if (!valor || valor.startsWith("--")) {
    abortar(`${bandera} necesita un valor. Ejemplo: ${bandera} respaldos/x.sql`);
  }
  return valor;
}

/**
 * Los mensajes van a stderr cuando el volcado va a stdout.
 *
 * Es la diferencia entre un archivo restaurable y uno con "Respaldando neondb"
 * en el medio del SQL.
 */
function log(mensaje: string): void {
  if (aStdout) process.stderr.write(`${mensaje}\n`);
  else process.stdout.write(`${mensaje}\n`);
}

/**
 * Un aviso que tiene que verse aunque la corrida termine bien.
 *
 * El respaldo automático corre solo, sale en verde y nadie lee el log de un
 * job que salió bien: un aviso impreso ahí adentro es un aviso que no existe.
 * Y el aviso más importante de este script —"esta tabla NO se respaldó"— es
 * justo de los que aparecen en una corrida exitosa. Bajo GitHub Actions sale
 * además como anotación del job, que sí se ve en el resumen de la corrida.
 */
function aviso(mensaje: string): void {
  log(`  aviso  ${mensaje}`);

  // Con --a-stdout, stdout ES el archivo .sql: una línea "::warning::" en el
  // medio lo dejaría sin poder restaurarse. Ahí el aviso queda solo por
  // stderr, que es donde va todo lo demás en ese modo.
  if (process.env.GITHUB_ACTIONS && !aStdout) {
    process.stdout.write(`::warning::${mensaje.replace(/\s+/g, " ").trim()}\n`);
  }
}

function abortar(mensaje: string): never {
  /*
   * writeSync y no process.stderr.write.
   *
   * En Windows la escritura a una consola o a un pipe es ASÍNCRONA, y
   * process.exit() no espera a que se vacíe: el mensaje se pierde justo cuando
   * más falta hace, y el que corrió `npm run db:respaldar` ve un código 1
   * pelado sin ninguna explicación. Estos mensajes son la mitad del valor del
   * script — que se planta ANTES de escribir un respaldo vacío — así que no
   * pueden depender del sistema operativo.
   */
  writeSync(2, `\n${mensaje}\n\n`);
  process.exit(1);
}

/** Se declara como función y no como constante: se usa arriba de todo, antes
 *  de que este archivo llegue a ejecutar esta línea. */
function ayuda(): string {
  return `
Respaldo lógico de la base de hotel-saas.

  npm run db:respaldar
      Escribe ./respaldos/hotel-saas-<fecha>.sql

  npm run --silent db:respaldar -- --a-stdout > donde-sea.sql
      Manda el volcado a stdout. El --silent es obligatorio: sin él npm
      escribe su encabezado en stdout y arruina el archivo.

  npm run db:respaldar -- --salida ruta/archivo.sql
      A una ruta puntual.

  npm run db:restaurar -- respaldos/hotel-saas-<fecha>.sql
      Aplica un respaldo sobre una base VACÍA que ya tenga el esquema
      (npm run db:migrar).

Corre contra DATABASE_URL_UNPOOLED (el rol dueño). Con DATABASE_URL —que es
app_runtime— Row Level Security oculta las tablas de dominio y el respaldo
saldría vacío; el script lo detecta y se planta antes de escribir nada.

Todo lo demás está en docs/RESPALDOS.md.
`;
}
