import { randomBytes } from "node:crypto";
import { config } from "dotenv";
import { Pool } from "@neondatabase/serverless";

/*
 * Crea el rol con el que la aplicación se conecta en runtime.
 *
 * POR QUÉ HACE FALTA
 *
 * El rol que Neon te da por defecto (`neondb_owner`) es miembro de
 * `neon_superuser`, y ese rol tiene el atributo BYPASSRLS. Un rol con
 * BYPASSRLS ignora TODAS las policies de Row Level Security — incluso las que
 * tienen FORCE. O sea que conectándose con `neondb_owner`, todo el aislamiento
 * de drizzle/siempre/aislamiento.sql es decorativo: las policies existen, están activas,
 * y Postgres no las aplica nunca.
 *
 * Eso importa mucho acá porque las rutas NO llevan `where hotel_id = ...`: el
 * filtrado lo hace RLS y nada más. Con BYPASSRLS, cada hotel vería los datos de
 * todos los demás. Se detectó con los tests de tests/aislamiento.test.ts, que
 * fallaban los 7 devolviendo filas ajenas.
 *
 * QUÉ HACE ESTE SCRIPT
 *
 * Crea `app_runtime`: un rol común, sin BYPASSRLS, sin ser dueño de ninguna
 * tabla, con permisos de lectura/escritura sobre las tablas y nada más. La app
 * se conecta con ese rol y las policies pasan a aplicarse de verdad.
 *
 * Las migraciones siguen corriendo con `neondb_owner` (DATABASE_URL_UNPOOLED),
 * que sí puede hacer DDL.
 *
 * USO
 *     npx tsx scripts/crear-rol-app.mts
 *
 * Imprime la connection string para poner en DATABASE_URL. Es idempotente:
 * si el rol ya existe le cambia la contraseña y vuelve a aplicar los permisos.
 */

config({ path: ".env.local" });

const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;

if (!url) {
  console.error("Falta DATABASE_URL_UNPOOLED en .env.local");
  process.exit(1);
}

const ROL = "app_runtime";
const password = process.env.APP_DB_PASSWORD ?? randomBytes(24).toString("base64url");

const pool = new Pool({ connectionString: url });

// Escapa una contraseña para meterla en un literal de SQL.
const lit = (s: string) => "'" + s.replace(/'/g, "''") + "'";

const sentencias = [
  // NOBYPASSRLS y NOSUPERUSER son el punto de todo el ejercicio.
  // format(%L) pone las comillas y escapa la contraseña. Concatenar con || no
  // sirve: deja el password sin comillas y Postgres tira error de sintaxis.
  `do $$
   begin
     if not exists (select 1 from pg_roles where rolname = '${ROL}') then
       execute format('create role ${ROL} login password %L', ${lit(password)});
     else
       execute format('alter role ${ROL} with login password %L', ${lit(password)});
     end if;
   end $$`,
  // Sin NOSUPERUSER: cambiar ese atributo requiere ser superusuario, y
  // neondb_owner no lo es. Igual un rol recién creado nace sin él; esto está
  // por si el rol ya existía de antes con otros atributos.
  `alter role ${ROL} nocreatedb nocreaterole nobypassrls`,

  `grant usage on schema public to ${ROL}`,
  `grant select, insert, update, delete on all tables in schema public to ${ROL}`,
  `grant usage, select on all sequences in schema public to ${ROL}`,

  // Para las tablas que se creen después de este script (migraciones futuras).
  `alter default privileges in schema public
     grant select, insert, update, delete on tables to ${ROL}`,
  `alter default privileges in schema public
     grant usage, select on sequences to ${ROL}`,

  // Sin esto no puede leer los enums (rol, estado_reserva, etc.).
  `grant usage on schema public to ${ROL}`,
];

try {
  for (const sql of sentencias) {
    await pool.query(sql);
  }

  const { rows } = await pool.query(
    `select rolname, rolsuper, rolbypassrls
       from pg_roles where rolname = $1`,
    [ROL],
  );

  const rol = rows[0];

  if (!rol) {
    console.error(`No se creó el rol ${ROL}.`);
    process.exit(1);
  }

  if (rol.rolbypassrls || rol.rolsuper) {
    console.error(
      `\n❌ ${ROL} quedó con bypassrls=${rol.rolbypassrls} super=${rol.rolsuper}.\n` +
        `   Así RLS sigue sin aplicarse. Revisá si Neon le está agregando\n` +
        `   neon_superuser automáticamente.\n`,
    );
    process.exit(1);
  }

  // La connection string se arma a partir de la del owner, cambiando usuario y
  // contraseña. Se devuelve la variante POOLED, que es la que usa la app.
  const base = new URL(url);
  base.username = ROL;
  base.password = password;
  base.hostname = base.hostname.includes("-pooler")
    ? base.hostname
    : base.hostname.replace(/^(ep-[^.]+)\./, "$1-pooler.");

  console.log(`\n✅ Rol ${ROL} listo — sin BYPASSRLS, sin ser dueño de tablas.`);
  console.log(`\n   Poné esto en .env.local como DATABASE_URL:\n`);
  console.log(`DATABASE_URL="${base.toString()}"`);
  console.log(
    `\n   DATABASE_URL_UNPOOLED queda como está (neondb_owner): las\n` +
      `   migraciones necesitan permisos de DDL que este rol no tiene.\n`,
  );
} finally {
  await pool.end();
}
