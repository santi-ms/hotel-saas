import { config } from "dotenv";
import { Pool } from "@neondatabase/serverless";

/*
 * Comprueba que el aislamiento entre hoteles está realmente activo.
 *
 * No alcanza con que el código sea correcto: el aislamiento depende de cuatro
 * cosas que viven en la base y en la configuración, y las cuatro se pueden
 * romper sin tocar una línea de TypeScript. Este script las verifica de una.
 *
 *   1. El rol de DATABASE_URL no tiene BYPASSRLS.
 *   2. Las 11 tablas de dominio tienen RLS activo Y forzado.
 *   3. Cada una tiene su policy de aislamiento.
 *   4. Existe la restricción que impide sobrevender una habitación.
 *
 * Correr después de cada deploy y después de cualquier migración:
 *     npm run db:verificar
 *
 * Contra producción, apuntando DATABASE_URL a la de Vercel:
 *     DATABASE_URL="postgresql://..." npm run db:verificar
 *
 * Sale con código 1 si algo falla, así que sirve en CI y en un script de deploy.
 */

config({ path: ".env.local" });

const url = process.env.DATABASE_URL;

if (!url) {
  console.error("Falta DATABASE_URL.");
  process.exit(1);
}

const TABLAS_DOMINIO = [
  "habitaciones",
  "clientes",
  "reservas",
  "pedidos",
  "items_pedido",
  "gastos",
  "actividades",
  "stock",
  "movimientos_stock",
  "chat_sessions",
  // Guarda el nombre del huésped y los montos anteriores de cada reserva. Que
  // sea "solo auditoría" no la hace menos sensible.
  "auditoria_reservas",
];

const pool = new Pool({ connectionString: url });
const fallas: string[] = [];

function bien(texto: string) {
  console.log(`  ok    ${texto}`);
}

function mal(texto: string) {
  console.log(`  FALLA ${texto}`);
  fallas.push(texto);
}

try {
  console.log("\nVerificando aislamiento entre hoteles\n");

  /* ── 1. El rol ── */

  const rol = await pool.query<{ rol: string; saltea: boolean }>(`
    select
      current_user as rol,
      coalesce(
        (select rolbypassrls from pg_roles where rolname = current_user),
        false
      ) as saltea
  `);

  const { rol: nombreRol, saltea } = rol.rows[0];

  if (saltea) {
    mal(
      `el rol "${nombreRol}" tiene BYPASSRLS: ignora todas las policies. ` +
        "Corré `npm run db:rol` y usá la DATABASE_URL que imprime.",
    );
  } else {
    bien(`rol "${nombreRol}" sin BYPASSRLS`);
  }

  /* ── 2 y 3. RLS y policies por tabla ── */

  const estado = await pool.query<{
    tabla: string;
    activo: boolean;
    forzado: boolean;
    policies: number;
  }>(
    `select
       c.relname as tabla,
       c.relrowsecurity as activo,
       c.relforcerowsecurity as forzado,
       (select count(*)::int from pg_policies p
         where p.tablename = c.relname
           and p.policyname = 'aislamiento_tenant') as policies
     from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname = any($1)`,
    [TABLAS_DOMINIO],
  );

  const porTabla = new Map(estado.rows.map((f) => [f.tabla, f]));

  for (const tabla of TABLAS_DOMINIO) {
    const f = porTabla.get(tabla);

    if (!f) {
      mal(`${tabla}: la tabla no existe`);
    } else if (!f.activo || !f.forzado) {
      // Sin FORCE, el dueño de la tabla se saltea las policies — y la app se
      // conecta justamente con un rol que suele ser el dueño.
      mal(
        `${tabla}: RLS activo=${f.activo} forzado=${f.forzado}. ` +
          "Corré `npm run db:rls`.",
      );
    } else if (f.policies === 0) {
      mal(`${tabla}: sin policy de aislamiento. Corré \`npm run db:rls\`.`);
    } else {
      bien(`${tabla}`);
    }
  }

  /* ── 4. La restricción anti-sobreventa ── */

  const restriccion = await pool.query(
    `select 1 from pg_constraint where conname = 'reservas_sin_solapamiento'`,
  );

  if (restriccion.rowCount === 0) {
    mal(
      "falta la restricción reservas_sin_solapamiento: dos personas pueden " +
        "reservar la misma habitación a la vez. Aplicá " +
        "drizzle/siempre/anti-sobreventa.sql",
    );
  } else {
    bien("restricción contra sobreventa");
  }

  /* ── Resultado ── */

  if (fallas.length > 0) {
    console.error(
      `\n${fallas.length} verificación(es) fallaron. ` +
        "El aislamiento NO está garantizado.\n",
    );
    process.exit(1);
  }

  console.log("\nTodo en orden: el aislamiento está activo.\n");
} finally {
  await pool.end();
}
