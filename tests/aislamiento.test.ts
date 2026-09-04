import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { db, withTenant } from "@/db";
import { habitaciones, hoteles, usuarios } from "@/db/schema";

/*
 * Tests del aislamiento entre hoteles.
 *
 * Esto es lo único del sistema que no puede fallar en producción sin que el
 * negocio se termine: un hotel viendo las reservas de otro. Por eso se prueba
 * contra Postgres real y no con mocks — el aislamiento vive en RLS, y RLS no
 * se puede mockear.
 *
 * Requiere DATABASE_URL_TEST en .env.local apuntando a una base con el esquema
 * aplicado (db:push + db:rls). Sin esa variable, los tests se saltean con un
 * aviso en vez de fallar, para que `npm test` siga sirviendo en CI sin base.
 */

const hayBase = Boolean(process.env.DATABASE_URL);

/*
 * Drizzle envuelve los errores de Postgres en un DrizzleQueryError cuyo
 * `message` es siempre "Failed query: insert into ...". El error real —con su
 * código SQLSTATE y su texto— queda colgando en `cause`. Aserciones del tipo
 * `.rejects.toThrow(/unique/)` miran el envoltorio y no encuentran nada, así
 * que pasarían igual si la base no hubiera rechazado nada.
 *
 * Esto recorre la cadena de causas y junta códigos y mensajes.
 */
async function capturarError(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
  } catch (e) {
    const partes: string[] = [];
    let actual: unknown = e;
    while (actual instanceof Error) {
      const codigo = (actual as { code?: string }).code;
      if (codigo) partes.push(codigo);
      partes.push(actual.message);
      actual = actual.cause;
    }
    return partes.join(" | ");
  }
  throw new Error("Se esperaba que fallara y no falló");
}

describe.skipIf(!hayBase)("aislamiento entre tenants", () => {
  let hotelA: string;
  let hotelB: string;
  const sufijo = `test-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;

  beforeAll(async () => {
    const [a] = await db
      .insert(hoteles)
      .values({ nombre: `Hotel A ${sufijo}`, slug: `a-${sufijo}` })
      .returning({ id: hoteles.id });
    const [b] = await db
      .insert(hoteles)
      .values({ nombre: `Hotel B ${sufijo}`, slug: `b-${sufijo}` })
      .returning({ id: hoteles.id });
    hotelA = a.id;
    hotelB = b.id;

    await withTenant(hotelA, async (tx) => {
      await tx.insert(habitaciones).values([
        { hotelId: hotelA, numero: 1, tipo: "Estándar" },
        { hotelId: hotelA, numero: 2, tipo: "Estándar" },
      ]);
    });
    await withTenant(hotelB, async (tx) => {
      await tx.insert(habitaciones).values([
        { hotelId: hotelB, numero: 1, tipo: "Confort" },
      ]);
    });
  });

  afterAll(async () => {
    // El cascade de hoteles borra habitaciones y usuarios.
    await db.delete(hoteles).where(inArray(hoteles.id, [hotelA, hotelB]));
  });

  it("cada tenant ve solo sus habitaciones, sin WHERE explícito", async () => {
    const deA = await withTenant(hotelA, (tx) => tx.select().from(habitaciones));
    const deB = await withTenant(hotelB, (tx) => tx.select().from(habitaciones));

    expect(deA).toHaveLength(2);
    expect(deB).toHaveLength(1);
    expect(deA.every((h) => h.hotelId === hotelA)).toBe(true);
    expect(deB.every((h) => h.hotelId === hotelB)).toBe(true);
  });

  it("fuera de withTenant no se ve NADA (falla cerrado)", async () => {
    // `db` es el handle sin tenant. RLS con FORCE debe devolver cero filas,
    // aunque el rol sea el dueño de la tabla.
    const todas = await db.select().from(habitaciones);
    expect(todas).toHaveLength(0);
  });

  it("un tenant no puede insertar filas a nombre de otro (WITH CHECK)", async () => {
    const error = await capturarError(() =>
      withTenant(hotelA, (tx) =>
        tx.insert(habitaciones).values({ hotelId: hotelB, numero: 99, tipo: "X" }),
      ),
    );

    // 42501 = insufficient_privilege, que es como Postgres reporta una
    // violación de WITH CHECK.
    expect(error).toMatch(/42501|row-level security|policy/i);
  });

  it("un tenant no puede leer una fila ajena aunque conozca su id", async () => {
    const [ajena] = await withTenant(hotelB, (tx) =>
      tx.select({ id: habitaciones.id }).from(habitaciones),
    );

    const intento = await withTenant(hotelA, (tx) =>
      tx.select().from(habitaciones).where(eq(habitaciones.id, ajena.id)),
    );

    expect(intento).toHaveLength(0);
  });

  it("un tenant no puede modificar ni borrar filas ajenas", async () => {
    const [ajena] = await withTenant(hotelB, (tx) =>
      tx.select({ id: habitaciones.id }).from(habitaciones),
    );

    const actualizadas = await withTenant(hotelA, (tx) =>
      tx
        .update(habitaciones)
        .set({ tipo: "HACKEADA" })
        .where(eq(habitaciones.id, ajena.id))
        .returning(),
    );
    expect(actualizadas).toHaveLength(0);

    const borradas = await withTenant(hotelA, (tx) =>
      tx.delete(habitaciones).where(eq(habitaciones.id, ajena.id)).returning(),
    );
    expect(borradas).toHaveLength(0);

    // Y la fila sigue intacta para su dueño.
    const [intacta] = await withTenant(hotelB, (tx) =>
      tx.select().from(habitaciones).where(eq(habitaciones.id, ajena.id)),
    );
    expect(intacta.tipo).toBe("Confort");
  });

  it("el tenant no se filtra entre transacciones consecutivas del mismo pool", async () => {
    // Simula el caso serverless: muchos requests de distintos hoteles
    // reutilizando las mismas conexiones físicas. set_config(..., true) tiene
    // que morir con cada transacción.
    for (let i = 0; i < 10; i++) {
      const a = await withTenant(hotelA, (tx) => tx.select().from(habitaciones));
      const b = await withTenant(hotelB, (tx) => tx.select().from(habitaciones));
      expect(a).toHaveLength(2);
      expect(b).toHaveLength(1);
    }
    const sinTenant = await db.select().from(habitaciones);
    expect(sinTenant).toHaveLength(0);
  });

  it("usuarios: el email es único global y el hotel se respeta por código", async () => {
    // usuarios no está bajo RLS; esto documenta el contrato que sí se cumple.
    const [u] = await db
      .insert(usuarios)
      .values({
        hotelId: hotelA,
        email: `dueño-${sufijo}@test.local`,
        passwordHash: "x",
        rol: "dueño",
      })
      .returning();

    const error = await capturarError(() =>
      db.insert(usuarios).values({
        hotelId: hotelB,
        email: u.email, // mismo email, otro hotel
        passwordHash: "x",
        rol: "empleado",
      }),
    );

    // 23505 = unique_violation.
    expect(error).toMatch(/23505|unique|duplicate/i);
  });
});

describe.runIf(!hayBase)("aislamiento entre tenants (sin base)", () => {
  it("se saltea: definí DATABASE_URL_TEST en .env.local para correrlo", () => {
    console.warn(
      "\n⚠️  Tests de aislamiento salteados: falta DATABASE_URL_TEST.\n" +
        "   Apuntala a un branch de Neon con db:push + db:rls aplicados.\n",
    );
  });
});
