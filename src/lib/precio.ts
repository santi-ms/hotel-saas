import { z } from "zod";

/*
 * Precio de lista del SaaS: cuánto y en qué moneda.
 *
 * Vive en su propio módulo, y no adentro de mercadopago.ts, por dos razones.
 *
 * La primera es que el importe y la moneda tienen que salir SIEMPRE del mismo
 * lugar. Estaban separados: el número era una constante de mercadopago.ts y la
 * moneda era el `default("ARS")` de la columna `suscripciones.moneda`, que
 * nadie seteaba nunca. Con las dos mitades en archivos distintos la landing
 * llegó a anunciar "USD 30" mientras el servidor cobraba 25.000 en pesos, y
 * nada en el código lo desmentía porque no había un solo lugar donde las dos
 * cosas se miraran juntas. Ahora sí lo hay, y `precioDeLista()` devuelve las
 * dos o ninguna: no se puede obtener el número sin la moneda.
 *
 * La segunda es de dependencias. La landing pública muestra el precio, y
 * mercadopago.ts arrastra el SDK de Mercado Pago y `ErrorApi`, que a su vez
 * trae `src/lib/api.ts` y con él la base entera. Nada de eso tiene que estar en
 * el grafo de imports de una página de marketing. Acá adentro solo hay Zod.
 */

/** Precio de lista si no está MP_PRECIO_MENSUAL. */
const PRECIO_POR_DEFECTO = 25_000;

/**
 * Moneda del cobro. Hoy es una constante y no una variable de entorno a
 * propósito: la cuenta de Mercado Pago con la que se cobra es argentina, y
 * ponerla como variable invitaría a cambiarla sola, sin cambiar la cuenta.
 *
 * OJO CON EL PORQUÉ, que acá decía de más. Se buscó en la referencia de
 * POST /preapproval, en la de preapproval_plan y en la guía de medios de pago
 * por país: la documentación de Mercado Pago NO dice qué monedas acepta una
 * cuenta MLA. `currency_id` figura como "Identificador de moneda", sin enum ni
 * restricción declarada. Que todos los ejemplos del portal .com.ar usen ARS es
 * un indicio fuerte, no una confirmación.
 *
 * O sea: ARS está elegido porque es lo que se cobra y lo único documentado en
 * ejemplos, no porque esté probado que el proveedor rechace lo demás. Si algún
 * día hace falta otra moneda, la forma de saberlo es empírica —crear un
 * preapproval de prueba con el token de sandbox y ver si la API lo acepta—, no
 * confiar en este comentario.
 *
 * No confundir con `hoteles.moneda`, que es la moneda en la que el hotel le
 * cobra a SUS huéspedes. Son independientes: un hotel puede facturarle en
 * reales a la gente y pagarnos a nosotros en pesos.
 */
export const MONEDA_DE_LISTA = "ARS";

export type PrecioDeLista = {
  monto: number;
  moneda: string;
};

/*
 * SOLO DÍGITOS. No es exceso de celo: es la trampa más cara de este archivo.
 *
 * La validación anterior era z.coerce.number().positive(), que por dentro es
 * Number(). Y Number("25.000") no es 25000, es 25 — el punto es separador
 * decimal, no de miles. O sea que escribir el precio EXACTAMENTE como la
 * landing lo muestra ("$ 25.000") pasaba la validación y cobraba veinticinco
 * pesos: mil veces menos, sin un solo error en ningún log. Number() además
 * acepta "2e4" (20000) y "0x10" (16).
 *
 * Con esto, un valor así ya no es un precio raro: es un precio inválido, y de
 * ahí sale un null que corta el cobro y esconde el número de la página pública.
 * Fallar fuerte es infinitamente mejor que debitar el importe equivocado.
 *
 * El lado B es que no se pueden expresar centavos. Es intencional: el precio se
 * cobra en pesos enteros. Si algún día hace falta, hay que cambiar esto A
 * PROPÓSITO y revisar de paso formatearMoneda(), que redondea a entero para
 * mostrar y publicaría un importe distinto del que se debita.
 */
const Monto = z
  .string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.number().positive());

/**
 * El precio vigente, o `null` si MP_PRECIO_MENSUAL está puesta pero es basura.
 *
 * Devolver `null` en vez de caer al valor por defecto es deliberado: cobrar un
 * importe distinto del que quiso quien configuró el sistema es peor que no
 * cobrar hoy, porque el dinero ya salió de la tarjeta de alguien. Cada quien
 * decide qué hacer con el `null` — la ruta de cobro corta, la landing esconde
 * el número—, pero nadie inventa un precio.
 */
export function precioDeLista(): PrecioDeLista | null {
  const crudo = process.env.MP_PRECIO_MENSUAL?.trim();
  if (!crudo) return { monto: PRECIO_POR_DEFECTO, moneda: MONEDA_DE_LISTA };

  const leido = Monto.safeParse(crudo);
  if (!leido.success) return null;

  return { monto: leido.data, moneda: MONEDA_DE_LISTA };
}

/** El texto exacto que se le muestra a alguien cuando el precio es inválido. */
export const PRECIO_INVALIDO =
  "MP_PRECIO_MENSUAL tiene un valor inválido. Tiene que ser un número " +
  'mayor que cero, sin símbolos ni separadores de miles (ej: "25000").';
