import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { config } from "dotenv";
import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { migrate } from "drizzle-orm/neon-serverless/migrator";
import { readMigrationFiles } from "drizzle-orm/migrator";

/*
 * Deja la base en el estado correcto, con un solo comando y desde donde esté.
 *
 *     npm run db:migrar
 *
 * Son tres pasos y el orden importa:
 *
 *   1. MIGRACIONES DE ESQUEMA (drizzle/0000_*.sql y las que vengan).
 *      Las aplica el migrador de Drizzle, que lleva registro en la tabla
 *      __drizzle_migrations y corre cada archivo exactamente una vez.
 *
 *   2. POLÍTICAS DE AISLAMIENTO (drizzle/siempre/aislamiento.sql).
 *   3. RESTRICCIÓN CONTRA SOBREVENTA (drizzle/siempre/anti-sobreventa.sql).
 *
 * POR QUÉ 2 Y 3 NO ESTÁN EN EL REGISTRO DE DRIZZLE
 *
 * No son cambios que se aplican una vez: son estado declarado que hay que
 * volver a afirmar en cada despliegue. El archivo de RLS recorre una lista de
 * tablas y les activa las policies; si mañana se agrega una tabla de dominio,
 * lo que hace falta es que ese archivo vuelva a correr, no que se saltee por
 * haber corrido una vez. Los dos están escritos para ser idempotentes
 * (`drop policy if exists`, `create extension if not exists`), así que
 * repetirlos no cuesta nada y olvidarlos cuesta el aislamiento entre hoteles.
 *
 * Va contra DATABASE_URL_UNPOOLED: las migraciones necesitan permisos de DDL
 * que el rol de la aplicación no tiene, y el pooler hace fallar el DDL de
 * forma intermitente.
 */

config({ path: ".env.local" });

const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;

if (!url) {
  console.error("Falta DATABASE_URL_UNPOOLED en .env.local");
  process.exit(1);
}

if (url.includes("-pooler")) {
  console.warn(
    "\n⚠️  Estás usando el endpoint POOLED para migrar. Puede fallar de forma\n" +
      "   intermitente. Poné el host sin '-pooler' en DATABASE_URL_UNPOOLED.\n",
  );
}

const pool = new Pool({ connectionString: url });

/** Corre un .sql con varias sentencias. `pg` no acepta multi-sentencia en una
 *  consulta preparada, pero sí en una simple sin parámetros. */
async function aplicarArchivo(nombre: string, descripcion: string) {
  const sql = readFileSync(resolve("drizzle", "siempre", nombre), "utf8");
  await pool.query(sql);
  console.log(`  ok   ${nombre.padEnd(34)} ${descripcion}`);
}

/*
 * Marca las migraciones de esquema como aplicadas SIN ejecutarlas.
 *
 * Hace falta para una base que se creó con `db:push`, que sincroniza el esquema
 * pero no deja registro. Sin esto, la primera corrida del migrador intentaría
 * crear tablas que ya existen y fallaría.
 *
 * Solo tiene sentido cuando la base YA tiene la forma del esquema actual.
 * Verificalo antes con `npm run db:verificar`.
 */
async function marcarComoAplicadas() {
  const migraciones = readMigrationFiles({ migrationsFolder: resolve("drizzle") });

  await pool.query("create schema if not exists drizzle");
  await pool.query(`
    create table if not exists drizzle.__drizzle_migrations (
      id serial primary key,
      hash text not null,
      created_at bigint
    )
  `);

  let nuevas = 0;

  for (const m of migraciones) {
    const { rowCount } = await pool.query(
      "select 1 from drizzle.__drizzle_migrations where hash = $1",
      [m.hash],
    );
    if (rowCount === 0) {
      await pool.query(
        "insert into drizzle.__drizzle_migrations (hash, created_at) values ($1, $2)",
        [m.hash, m.folderMillis],
      );
      nuevas++;
    }
  }

  console.log(
    `  ok   ${nuevas} migración(es) marcadas como aplicadas (no se ejecutaron)\n`,
  );
}

try {
  if (process.argv.includes("--marcar-aplicadas")) {
    console.log("\nMarcando el esquema existente como ya migrado\n");
    await marcarComoAplicadas();
    console.log(
      "Ahora `npm run db:migrar` funciona normalmente sobre esta base.\n",
    );
    process.exit(0);
  }

  console.log("\nMigrando la base\n");

  /* ── 1. Esquema ── */

  const antes = await contarMigraciones();
  await migrate(drizzle(pool), { migrationsFolder: resolve("drizzle") });
  const despues = await contarMigraciones();

  const nuevas = despues - antes;
  console.log(
    `  ok   esquema${" ".repeat(28)}` +
      (nuevas > 0
        ? `${nuevas} migración(es) aplicada(s)`
        : "sin cambios pendientes"),
  );

  /* ── 2 y 3. Estado que se re-afirma siempre ── */

  await aplicarArchivo("aislamiento.sql", "aislamiento entre hoteles");
  await aplicarArchivo(
    "anti-sobreventa.sql",
    "restricción anti-sobreventa",
  );

  console.log(
    "\nListo. Verificá que quedó bien con:  npm run db:verificar\n" +
      "(y acordate de que la aplicación se conecta con app_runtime, no con el\n" +
      "rol dueño: npm run db:rol)\n",
  );
} finally {
  await pool.end();
}

async function contarMigraciones(): Promise<number> {
  try {
    const { rows } = await pool.query<{ n: string }>(
      "select count(*) as n from drizzle.__drizzle_migrations",
    );
    return Number(rows[0]?.n ?? 0);
  } catch {
    // Todavía no existe: es la primera corrida.
    return 0;
  }
}
