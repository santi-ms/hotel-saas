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
