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

  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.current_hotel_id', ${hotelId}, true)`,
    );
    return fn(tx as unknown as TenantDb);
  });
}

export { schema };
