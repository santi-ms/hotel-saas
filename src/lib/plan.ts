/*
 * Duraciones del plan: cuánto dura la prueba y cuánta gracia hay tras un
 * cobro rebotado.
 *
 * Vivían en src/lib/suscripcion.ts, que es donde se usan para calcular fechas.
 * Se mudaron acá porque también hay que ANUNCIARLAS: la landing dice cuántos
 * días dura la prueba y la página de términos se compromete a esos mismos días.
 *
 * Y suscripcion.ts importa `@/db`. Que una página de marketing —o peor, el
 * acordeón de preguntas frecuentes, que es un componente de cliente— tuviera
 * que arrastrar drizzle y el driver de Neon para leer el número 30 estaba mal
 * de dos maneras distintas. Acá adentro no hay ni un import.
 *
 * suscripcion.ts las re-exporta, así que el cron, el webhook y los tests
 * siguen pidiéndolas donde siempre.
 *
 * Es el mismo criterio que src/lib/precio.ts: el dato que se promete en público
 * y el que rige en el código tienen que ser el mismo, y para eso el que lo
 * anuncia tiene que poder leerlo sin cargarse media aplicación.
 */

/** Días de prueba para un hotel nuevo. */
export const DIAS_PRUEBA = 30;

/** Días que sigue escribiendo normal después de que rebota un cobro. */
export const DIAS_GRACIA = 7;
