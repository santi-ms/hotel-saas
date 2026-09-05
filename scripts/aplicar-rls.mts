import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { config } from "dotenv";
import { Pool } from "@neondatabase/serverless";

/*
 * Aplica drizzle/siempre/aislamiento.sql. Equivale a:
 *     psql "$DATABASE_URL_UNPOOLED" -f drizzle/siempre/aislamiento.sql
 * pero sin depender de tener psql instalado.
 *
 * Correr DESPUÉS de db:push:  npm run db:rls
 * Es idempotente: se puede correr las veces que haga falta.
 */

config({ path: ".env.local" });

const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;

if (!url) {
  console.error("Falta DATABASE_URL_UNPOOLED (o DATABASE_URL) en .env.local");
  process.exit(1);
}

if (url.includes("-pooler")) {
  console.warn(
    "⚠️  Estás usando el endpoint POOLED para DDL. Puede fallar de forma\n" +
      "   intermitente. Poné el host sin '-pooler' en DATABASE_URL_UNPOOLED.\n",
  );
}

const sql = readFileSync(resolve("drizzle/siempre/aislamiento.sql"), "utf8");
const pool = new Pool({ connectionString: url });

try {
  const resultados = await pool.query(sql);

  // La última sentencia del archivo es el SELECT de verificación.
  const verificacion = Array.isArray(resultados)
    ? resultados[resultados.length - 1]
    : resultados;

  const filas = (verificacion?.rows ?? []) as Array<{
    tabla: string;
    rls_activo: boolean;
    rls_forzado: boolean;
    policies: string;
  }>;

  const protegidas = filas.filter((f) => f.rls_activo && f.rls_forzado);
  const sinProteger = filas.filter((f) => !f.rls_activo);

  console.log(`\n✅ RLS aplicado sobre ${protegidas.length} tablas de dominio:\n`);
  for (const f of protegidas) {
    console.log(`   ${f.tabla.padEnd(22)} policies: ${f.policies}`);
  }

  if (sinProteger.length > 0) {
    console.log(
      `\n   Sin RLS (esperado — son las tablas de auth):\n` +
        sinProteger.map((f) => `   ${f.tabla}`).join("\n"),
    );
  }

  // El piso sube cuando se agrega una tabla de dominio a la lista de
  // drizzle/siempre/aislamiento.sql. Si no sube, el día que una tabla nueva no
  // reciba policy este script lo festeja igual.
  if (protegidas.length < 11) {
    console.error(
      `\n❌ Se esperaban 11 tablas de dominio protegidas y hay ${protegidas.length}.` +
        `\n   ¿Corriste 'npm run db:push' antes?\n`,
    );
    process.exit(1);
  }

  console.log("");
} catch (error) {
  console.error("\n❌ Falló la aplicación de RLS:\n", error);
  process.exit(1);
} finally {
  await pool.end();
}
