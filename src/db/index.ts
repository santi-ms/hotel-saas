import { Pool } from "@neondatabase/serverless";
import { drizzle, type NeonDatabase } from "drizzle-orm/neon-serverless";
import { sql } from "drizzle-orm";
import * as schema from "./schema";

/*
 * Conexión a Neon.
 *
 * Se usa el driver `neon-serverless` (WebSocket) y no `neon-http` a propósito:
 * el driver HTTP manda cada query como request independiente, así que no
 * soporta transacciones — y sin transacción no hay forma de fijar el tenant de
 * manera segura. Ver `withTenant` más abajo.
 *
 * DATABASE_URL debe apuntar al endpoint POOLED de Neon (el host que incluye
 * `-pooler`). En serverless cada invocación abre su propia conexión; contra el
 * endpoint directo se agota el límite de conexiones apenas hay tráfico real.
 *
 * La inicialización es perezosa. Si validáramos DATABASE_URL al importar el
 * módulo, `next build` fallaría en cualquier entorno donde las variables no
 * estén cargadas todavía — que es justo lo que pasa en CI y en el primer
 * deploy. Así el build pasa y el error aparece, claro, en la primera consulta.
 */

type Conexion = { pool: Pool; db: NeonDatabase<typeof schema> };

let conexion: Conexion | null = null;

function conectar(): Conexion {
  if (conexion) return conexion;

  const url = process.env.DATABASE_URL;

  if (!url) {
    throw new Error(
      "Falta DATABASE_URL. Copiá .env.example a .env.local y poné la " +
        "connection string POOLED de Neon (el host incluye '-pooler').",
    );
  }

  const pool = new Pool({ connectionString: url });
  conexion = { pool, db: drizzle(pool, { schema }) };
  return conexion;
}

export type TenantDb = NeonDatabase<typeof schema>;

/*
 * Verificación de que el aislamiento puede aplicarse.
 *
 * Todo el multi-tenant de este sistema descansa en Row Level Security: las
 * rutas de dominio NO llevan `where hotel_id`, filtra Postgres. Y RLS tiene una
 * excepción que lo apaga entero: un rol con el atributo BYPASSRLS ignora todas
 * las policies, incluso las que tienen FORCE.
 *
 * El rol que Neon entrega por defecto (`neondb_owner`) es miembro de
 * `neon_superuser`, que lo tiene. O sea que el modo de fallar más probable no
 * es un error de programación: es alguien —vos, en seis meses— copiando la
 * connection string del panel de Neon a las variables de Vercel. La aplicación
 * arranca, el login funciona, las pantallas pintan, y un hotel ve los datos de
 * los demás. Sin una sola línea de error.
 *
 * Por eso se verifica en runtime y se falla cerrado. Es una consulta por
 * arranque en frío: barata contra lo que evita.
 */
let aislamientoVerificado: Promise<void> | null = null;

async function verificarAislamiento(
  conn: NeonDatabase<typeof schema>,
): Promise<void> {
  const resultado = await conn.execute(sql`
    select
      current_user as rol,
      coalesce(
        (select rolbypassrls from pg_roles where rolname = current_user),
        false
      ) as saltea
  `);

  const filas = (resultado as unknown as { rows?: unknown[] }).rows ?? resultado;
  const fila = (Array.isArray(filas) ? filas[0] : null) as
    | { rol?: string; saltea?: boolean }
    | null;

  // Si no se puede leer el catálogo, no se bloquea: sería peor dejar el sistema
  // caído por una consulta de diagnóstico. Queda el aviso en el log.
  if (!fila || typeof fila.saltea !== "boolean") {
    console.warn(
      "No se pudo verificar el rol de la base. Confirmá a mano que el rol de " +
        "DATABASE_URL no tenga BYPASSRLS: npm run db:rol",
    );
    return;
  }

  if (fila.saltea) {
    throw new Error(
      `AISLAMIENTO DESACTIVADO: el rol "${fila.rol}" de DATABASE_URL tiene ` +
        "BYPASSRLS, así que Postgres ignora las policies y cada hotel vería " +
        "los datos de los demás.\n\n" +
        "Pasa cuando se usa la connection string que da el panel de Neon, que " +
        "es la del rol dueño. La aplicación tiene que conectarse con el rol " +
        "app_runtime.\n\n" +
        "Para arreglarlo:  npm run db:rol   (imprime la DATABASE_URL correcta)",
    );
  }
}

/**
 * Ejecuta `fn` dentro de una transacción con el tenant fijado.
 *
 * El `true` final de set_config lo hace LOCAL a la transacción: cuando termina,
 * el valor desaparece. Es lo que impide que el hotel de un request se filtre al
 * siguiente cuando el pool reutiliza la misma conexión física — exactamente el
 * bug que convierte un SaaS en una filtración de datos.
 *
 * Las policies de RLS leen `app.current_hotel_id`, así que adentro de este
 * bloque Postgres devuelve solo filas de ese hotel aunque la query se olvide
 * del WHERE.
 */

/**
 * Handle SIN filtrar por tenant.
 *
 * ⚠️ Ve todos los hoteles. Usar únicamente para:
 *   - el lookup de login (buscar usuario por email, antes de saber su hotel)
 *   - gestión de usuarios y altas de hotel
 *
 * Para cualquier consulta de dominio usá `withTenant`. Las policies de RLS
 * bloquean igual las tablas de dominio desde acá, pero no dependas de eso: si
 * ves `db.select(...)` sobre reservas/pedidos/stock en un endpoint, es un bug.
 */
export const db = new Proxy({} as NeonDatabase<typeof schema>, {
  get(_target, prop) {
    const { db } = conectar();
    const valor = Reflect.get(db, prop);
    return typeof valor === "function" ? valor.bind(db) : valor;
  },
});

/**
 * Ejecuta `fn` dentro de una transacción con el tenant fijado.
 *
 * El `true` final de set_config lo hace LOCAL a la transacción: cuando termina,
 * el valor desaparece. Es lo que impide que el hotel de un request se filtre al
 * siguiente cuando el pool reutiliza la misma conexión física — exactamente el
 * bug que convierte un SaaS en una filtración de datos.
 *
 * Las policies de RLS leen `app.current_hotel_id`, así que adentro de este
 * bloque Postgres devuelve solo filas de ese hotel aunque la query se olvide
 * del WHERE.
 */
export async function withTenant<T>(
  hotelId: string,
  fn: (tx: TenantDb) => Promise<T>,
): Promise<T> {
  const { db } = conectar();

  // Una vez por arranque en frío. Se cachea solo el éxito: si la verificación
  // falla por un problema de red, el siguiente request la reintenta en vez de
  // quedar rota para siempre.
  if (!aislamientoVerificado) {
    aislamientoVerificado = verificarAislamiento(db).catch((error) => {
      aislamientoVerificado = null;
      throw error;
    });
  }
  await aislamientoVerificado;

  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.current_hotel_id', ${hotelId}, true)`,
    );
    return fn(tx as unknown as TenantDb);
  });
}

export { schema };
