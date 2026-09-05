import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

// Next.js lee .env.local, pero drizzle-kit corre fuera de Next y no lo sabe.
config({ path: ".env.local" });

/*
 * Las migraciones van contra el endpoint SIN pooler (DATABASE_URL_UNPOOLED).
 * El pooler de Neon corre en modo transaction y no soporta las sentencias DDL
 * con estado que usa drizzle-kit; contra el pooler las migraciones fallan de
 * formas raras e intermitentes.
 */
/*
 * `schema` es una LISTA, no un archivo suelto.
 *
 * Las tablas de plataforma (las que no llevan hotelId y viven fuera de RLS)
 * están en archivos aparte a propósito. Si acá quedara solo schema.ts,
 * drizzle-kit no las vería: `generate` nunca emitiría el CREATE TABLE y
 * `push` —peor— las trataría como sobrantes de la base. La tabla existiría en
 * TypeScript, compilaría, y en producción cada insert fallaría con
 * "relation does not exist".
 *
 * Al agregar un archivo de esquema nuevo, agregarlo también acá.
 */
export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL!,
  },
  verbose: true,
  strict: true,
});
