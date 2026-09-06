import { eq } from "drizzle-orm";
import { z } from "zod";
import type { TenantDb } from "@/db";
import { hoteles } from "@/db/schema";
import { rutaProtegida, ErrorApi } from "@/lib/api";

/*
 * Configuración del hotel de la sesión.
 *
 * Hasta acá no existía un solo UPDATE sobre `hoteles`. Los parámetros que el
 * port sacó del código justamente para que cada hotel tuviera los suyos —seña,
 * extra por mascota, hora de checkout, zona horaria— se quedaban en el default
 * de la migración, así que todos los clientes corrían con los valores del hotel
 * original. Y los datos de cobro nacían en NULL sin forma de cargarlos: por eso
 * el chatbot siempre caía en la rama "todavía no puedo pasarte los datos para
 * transferir" de mensajeReservaCreada() (src/app/api/bot/maquina-estados.ts).
 *
 * AISLAMIENTO: `hoteles` está FUERA de RLS —se consulta antes de saber quién
 * llama, ver drizzle/siempre/aislamiento.sql—, así que acá no hay red de contención abajo.
 * El WHERE por id contra el hotel de la sesión es obligatorio y explícito, en la
 * lectura y en la escritura. Sin él, un dueño edita el hotel de otro.
 *
 * Lo que NO se puede tocar desde acá, y por eso no está en el esquema de Zod
 * (todo lo que no esté declarado se descarta antes del UPDATE):
 *   - id y hotelId: se imponen desde la sesión, nunca se reciben.
 *   - slug: viaja en las direcciones públicas (el sitio del hotel pide
 *     disponibilidad con ?hotel=<slug>). Cambiarlo rompe integraciones vivas.
 *   - activo: lo mueve la facturación, no el cliente.
 *
 * `hoteles.plan` (trial/basico/pro) NO se expone. Se vendía un plan único y
 * esa columna no gateaba nada; peor todavía, nadie la escribía nunca, así que
 * se quedaba en "trial" para siempre y un hotel que pagaba hacía un año veía
 * "trial" en su pantalla de configuración. El estado que vale es el de la
 * suscripción, que sí mantienen el webhook y el cron.
 *
 * Los datos de cobro son sensibles: no se loguean nunca, ni siquiera cuando la
 * escritura falla (ver el catch del PATCH).
 */

/** Lo que ve y edita el dueño. `slug` va de sólo lectura. */
const columnasConfiguracion = {
  nombre: hoteles.nombre,
  slug: hoteles.slug,
  zonaHoraria: hoteles.zonaHoraria,
  moneda: hoteles.moneda,
  extraMascotaPorNoche: hoteles.extraMascotaPorNoche,
  porcentajeSena: hoteles.porcentajeSena,
  horaCheckout: hoteles.horaCheckout,
  pagoAlias: hoteles.pagoAlias,
  pagoCbuCvu: hoteles.pagoCbuCvu,
  pagoTitular: hoteles.pagoTitular,
  whatsappNumero: hoteles.whatsappNumero,
};

async function leerConfiguracion(tx: TenantDb, hotelId: string) {
  const [hotel] = await tx
    .select(columnasConfiguracion)
    .from(hoteles)
    // Obligatorio: `hoteles` no está bajo RLS.
    .where(eq(hoteles.id, hotelId))
    .limit(1);

  if (!hotel) throw new ErrorApi("Hotel no encontrado", 404);
  return hotel;
}

/* ─────────── VALIDACIÓN ─────────── */

/*
 * Zonas horarias que conoce el runtime. Se cachea el Set porque la lista tiene
 * más de 400 entradas y no cambia durante la vida del proceso.
 *
 * Intl.supportedValuesOf es ES2022: está en Node 18+ y en los navegadores
 * actuales, pero si el runtime no la trae se cae al chequeo directo —construir
 * un DateTimeFormat con una zona inventada tira RangeError—. Sin ese respaldo,
 * un runtime viejo rechazaría cualquier zona y el dueño no podría guardar nada.
 */
let zonasConocidas: Set<string> | null = null;

function esZonaHorariaValida(zona: string): boolean {
  if (zonasConocidas === null) {
    zonasConocidas =
      typeof Intl.supportedValuesOf === "function"
        ? new Set(Intl.supportedValuesOf("timeZone"))
        : new Set<string>();
  }

  if (zonasConocidas.size > 0) return zonasConocidas.has(zona);

  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zona });
    return true;
  } catch {
    return false;
  }
}

/**
 * Texto opcional que se puede vaciar.
 *
 * El "" del formulario se guarda como NULL y no como cadena vacía: el bot
 * decide si tiene datos de transferencia con `!hotel.pagoAlias`, y una cadena
 * vacía haría lo mismo pero dejaría la columna con dos formas de decir "nada".
 */
function textoOpcional(etiqueta: string, largoMaximo: number) {
  return z
    .string()
    .trim()
    .max(largoMaximo, `${etiqueta} no puede tener más de ${largoMaximo} caracteres`)
    .nullable()
    .transform((valor) => valor || null);
}

/*
 * CBU/CVU. Se guardan solo los caracteres, sin espacios ni guiones de la copia
 * y pega, porque es el texto que el bot le manda al huésped para que lo pegue
 * en el homebanking.
 *
 * El chequeo de 22 dígitos no es cosmético: si el dueño se come un dígito, el
 * bot le pasa ese número a cada huésped que reserva y la plata cae en la nada.
 * Si el número trae letras se lo trata como IBAN u otra cuenta del exterior y
 * solo se controla el largo: el sistema se vende fuera de Argentina.
 */
const cbuCvuOpcional = z
  .string()
  .trim()
  /*
   * OJO: este tope corre ANTES de sacar los separadores, así que tiene que
   * dejar entrar el número CON los espacios del copiar y pegar. Un IBAN de 34
   * caracteres escrito en grupos de cuatro son 42, y con un tope de 40 el
   * navegador cortaba la pegada por la mitad: quedaban 32 caracteres, que
   * pasan el largo de abajo sin chistar y se guardan como si estuvieran bien.
   * El largo real se controla después de limpiar, en el refine.
   */
  .max(60, "El CBU/CVU es más largo de lo que puede ser un número de cuenta")
  .nullable()
  .transform((valor) => (valor ? valor.replace(/[\s.-]/g, "") : null))
  .refine(
    (valor) => {
      if (valor === null) return true;
      if (/^\d+$/.test(valor)) return valor.length === 22;
      return /^[A-Za-z0-9]{15,34}$/.test(valor);
    },
    {
      message:
        "El CBU/CVU tiene 22 dígitos. Contá los que cargaste: si falta o sobra " +
        "uno, la transferencia del huésped no llega. (Si tu cuenta es del " +
        "exterior, se aceptan entre 15 y 34 caracteres.)",
    },
  );

/*
 * Número de WhatsApp. Se guardan solo los dígitos —con código de país, sin +,
 * sin espacios y sin el 0 ni el 15— porque así es como llega el número en el
 * payload del webhook de Evolution, y es contra eso que se lo compara para
 * resolver de qué hotel es el mensaje.
 */
const whatsappOpcional = z
  .string()
  .trim()
  .max(30, "El número de WhatsApp es demasiado largo")
  .nullable()
  .transform((valor) => (valor ?? "").replace(/\D/g, "") || null)
  .refine((valor) => valor === null || /^\d{8,15}$/.test(valor), {
    message:
      "El número de WhatsApp tiene que tener entre 8 y 15 dígitos, con código " +
      "de país y sin el 0 ni el 15. Ejemplo: 5493764123456.",
  });

const ConfiguracionEditada = z.object({
  nombre: z
    .string()
    .trim()
    .min(2, "El nombre del hotel es muy corto")
    .max(80, "El nombre del hotel no puede tener más de 80 caracteres")
    .optional(),

  zonaHoraria: z
    .string()
    .trim()
    .refine(esZonaHorariaValida, {
      message: "No reconocemos esa zona horaria",
    })
    .optional(),

  moneda: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "La moneda se escribe con su código de 3 letras: ARS, USD, BRL…")
    .optional(),

  extraMascotaPorNoche: z
    .number()
    .min(0, "El extra por mascota no puede ser negativo")
    .max(10_000_000, "Ese extra por mascota es demasiado alto: revisá el monto")
    .optional(),

  // Fracción, no porcentaje: la pantalla muestra 50 y manda 0.5, igual que lo
  // que espera el bot (`Math.round(hotel.porcentajeSena * 100)`).
  porcentajeSena: z
    .number()
    .min(0, "La seña no puede ser negativa")
    .max(1, "La seña no puede ser más del 100% del total")
    .optional(),

  horaCheckout: z
    .number()
    .int("La hora de checkout es una hora en punto, de 0 a 23")
    .min(0, "La hora de checkout va de 0 a 23")
    .max(23, "La hora de checkout va de 0 a 23")
    .optional(),

  pagoAlias: textoOpcional("El alias", 60).optional(),
  pagoCbuCvu: cbuCvuOpcional.optional(),
  pagoTitular: textoOpcional("El titular de la cuenta", 80).optional(),
  whatsappNumero: whatsappOpcional.optional(),
});

/* ─────────── ERRORES DE POSTGRES ─────────── */

type ErrorPostgres = { code?: string; constraint?: string };

/*
 * Drizzle envuelve el error de Postgres y cuelga el original de `cause`, así
 * que hay que bajar por la cadena para leerle el código. src/lib/api.ts hace lo
 * mismo para traducir, pero acá hacen falta dos cosas que esa traducción no da:
 * un mensaje propio para el número de WhatsApp repetido (el genérico es "Ese
 * registro ya existe", que no dice ni qué campo mirar) y poder loguear el
 * código sin arrastrar la sentencia, que en este UPDATE lleva el alias y el CBU
 * entre sus parámetros.
 */
function errorPostgresDe(error: unknown): ErrorPostgres | null {
  let actual: unknown = error;

  for (let salto = 0; actual != null && salto < 10; salto++) {
    const candidato = actual as ErrorPostgres;
    if (typeof candidato.code === "string") return candidato;
    actual = (actual as { cause?: unknown }).cause;
  }

  return null;
}

/* ─────────── RUTAS ─────────── */

export const GET = rutaProtegida(
  async ({ sesion, tx }) => leerConfiguracion(tx, sesion.hotelId),
  { soloDueño: true },
);

export const PATCH = rutaProtegida(
  async ({ req, sesion, tx }) => {
    let crudo: unknown;
    try {
      crudo = await req.json();
    } catch {
      throw new ErrorApi("Body JSON inválido", 422);
    }

    const datos = ConfiguracionEditada.parse(crudo);

    /*
     * Solo los campos que vinieron. Un campo ausente no se toca; uno en null se
     * borra (es lo que hace el formulario al vaciar un dato de transferencia).
     * Se copia campo por campo a propósito: es la lista blanca de lo que este
     * endpoint puede escribir.
     */
    const cambios: Partial<typeof hoteles.$inferInsert> = {};
    if (datos.nombre !== undefined) cambios.nombre = datos.nombre;
    if (datos.zonaHoraria !== undefined) cambios.zonaHoraria = datos.zonaHoraria;
    if (datos.moneda !== undefined) cambios.moneda = datos.moneda;
    if (datos.extraMascotaPorNoche !== undefined) {
      cambios.extraMascotaPorNoche = datos.extraMascotaPorNoche;
    }
    if (datos.porcentajeSena !== undefined) {
      cambios.porcentajeSena = datos.porcentajeSena;
    }
    if (datos.horaCheckout !== undefined) cambios.horaCheckout = datos.horaCheckout;
    if (datos.pagoAlias !== undefined) cambios.pagoAlias = datos.pagoAlias;
    if (datos.pagoCbuCvu !== undefined) cambios.pagoCbuCvu = datos.pagoCbuCvu;
    if (datos.pagoTitular !== undefined) cambios.pagoTitular = datos.pagoTitular;
    if (datos.whatsappNumero !== undefined) {
      cambios.whatsappNumero = datos.whatsappNumero;
    }

    // Drizzle rechaza un set() sin columnas, y un body sin cambios no es un
    // error del usuario: se devuelve lo que hay.
    if (Object.keys(cambios).length === 0) {
      return leerConfiguracion(tx, sesion.hotelId);
    }

    try {
      const [actualizado] = await tx
        .update(hoteles)
        .set(cambios)
        // Obligatorio y explícito: `hoteles` no está bajo RLS. Sin este WHERE
        // el UPDATE alcanzaría a los hoteles de todos los demás clientes.
        .where(eq(hoteles.id, sesion.hotelId))
        .returning(columnasConfiguracion);

      if (!actualizado) throw new ErrorApi("Hotel no encontrado", 404);
      return actualizado;
    } catch (error) {
      if (error instanceof ErrorApi) throw error;

      const postgres = errorPostgresDe(error);

      // whatsapp_numero es único GLOBAL: si el número ya lo tiene otro hotel,
      // Postgres corta acá. El mensaje genérico ("Ese registro ya existe") no
      // le dice al dueño ni qué campo mirar.
      //
      // Se mira el NOMBRE de la restricción, no solo el código: hoy es la única
      // única que este UPDATE puede violar, pero el día que `hoteles` gane otro
      // índice único, dar por sentado que todo 23505 es el WhatsApp mandaría al
      // dueño a liberar un número que no tiene nada que ver.
      if (postgres?.code === "23505") {
        throw new ErrorApi(
          postgres.constraint === "hoteles_whatsapp_key"
            ? "Ese número de WhatsApp ya está conectado a otro hotel de la " +
              "plataforma. Revisá que sea el tuyo; si lo estás mudando de " +
              "cuenta, primero hay que liberarlo del hotel anterior."
            : "Alguno de los datos que cargaste ya está en uso en otro hotel " +
              "de la plataforma.",
          409,
        );
      }

      /*
       * El error de Drizzle arrastra la sentencia CON sus parámetros, o sea el
       * alias y el CBU del hotel. Si se deja subir, el manejador de errores lo
       * escribe entero en el log del servidor. Se registra solo el código de
       * Postgres, que es lo que sirve para diagnosticar.
       */
      console.error(
        "Falló el UPDATE de configuración del hotel. Código de Postgres:",
        postgres?.code ?? "desconocido",
        "· restricción:",
        postgres?.constraint ?? "ninguna",
      );
      throw new ErrorApi(
        "No pudimos guardar la configuración. Probá de nuevo en un momento.",
        500,
      );
    }
  },
  { soloDueño: true },
);
