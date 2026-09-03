import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { hoteles, usuarios } from "@/db/schema";
import { hashearPassword, guardarSesion } from "@/lib/auth";
import { rutaPublica, ErrorApi } from "@/lib/api";
import { limitar } from "@/lib/rate-limit";

/*
 * Alta de un hotel nuevo en la plataforma.
 *
 * Esto reemplaza el POST /registro del sistema original, que era el agujero más
 * grave que tenía: aceptaba `rol` en el body, así que cualquiera podía mandar
 * {"rol": "dueño"} y quedar con acceso total. Acá el rol no se recibe, se
 * impone: quien crea el hotel es su dueño, y punto.
 *
 * Los empleados NO se crean por acá. Se crean desde POST /api/usuarios, que
 * exige sesión de dueño y los ata al hotel de esa sesión.
 */

const Registro = z.object({
  hotel: z.string().trim().min(2, "El nombre del hotel es muy corto").max(80),
  nombre: z.string().trim().min(2, "Tu nombre es muy corto").max(80),
  email: z.string().trim().toLowerCase().email("Email inválido"),
  password: z
    .string()
    .min(10, "La contraseña necesita al menos 10 caracteres")
    .max(200),
});

function generarSlug(nombre: string): string {
  return nombre
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "") // saca acentos
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export const POST = rutaPublica(async (req) => {
  const datos = Registro.parse(await req.json());

  // 5 altas de hotel por hora por IP. Frena el spam de tenants basura, que
  // además de ensuciar la base consume el plan gratuito de Neon.
  await limitar(req, "registro");

  const [existente] = await db
    .select({ id: usuarios.id })
    .from(usuarios)
    .where(eq(usuarios.email, datos.email))
    .limit(1);

  if (existente) {
    throw new ErrorApi("Ya existe una cuenta con ese email", 409);
  }

  const passwordHash = await hashearPassword(datos.password);

  // Hotel y dueño en una sola transacción: un hotel sin dueño quedaría
  // inaccesible para siempre, sin forma de entrar a administrarlo.
  const sesion = await db.transaction(async (tx) => {
    const slugBase = generarSlug(datos.hotel) || "hotel";
    let slug = slugBase;

    // El slug es único global. Si está tomado, se le agrega sufijo.
    for (let intento = 2; intento < 100; intento++) {
      const [tomado] = await tx
        .select({ id: hoteles.id })
        .from(hoteles)
        .where(eq(hoteles.slug, slug))
        .limit(1);

      if (!tomado) break;
      slug = `${slugBase}-${intento}`;
    }

    const [hotel] = await tx
      .insert(hoteles)
      .values({ nombre: datos.hotel, slug })
      .returning();

    const [dueño] = await tx
      .insert(usuarios)
      .values({
        hotelId: hotel.id,
        email: datos.email,
        passwordHash,
        nombre: datos.nombre,
        rol: "dueño", // impuesto, no recibido
      })
      .returning();

    return {
      usuarioId: dueño.id,
      hotelId: hotel.id,
      rol: "dueño" as const,
      email: dueño.email,
    };
  });

  await guardarSesion(sesion);

  return {
    ok: true,
    hotelId: sesion.hotelId,
    rol: sesion.rol,
  };
});
