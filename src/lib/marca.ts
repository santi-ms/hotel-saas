/*
 * El nombre del producto, en un solo lugar.
 *
 * Estuvo escrito a mano en diecisiete lugares de diez archivos: el encabezado y
 * el pie de la landing, las cuatro pantallas de autenticación, los títulos de
 * las pestañas, términos, privacidad y —la más cara— el concepto del débito de
 * Mercado Pago. Renombrar el producto era buscar y reemplazar con la esperanza
 * de no saltearse ninguno.
 *
 * Es el mismo criterio que src/lib/precio.ts y src/lib/plan.ts: el dato que se
 * publica y el que rige tienen que salir del mismo lado. Acá adentro no hay
 * imports, así que lo puede leer cualquier cosa —componentes de cliente, rutas
 * de API, metadata— sin arrastrar nada.
 *
 * OJO CON `razon` EN src/app/api/suscripcion/route.ts: eso es lo que el dueño
 * del hotel ve en el resumen de su tarjeta. Si algún día este nombre cambia y
 * alguien no reconoce el cargo, desconoce el débito y se pierde el mes más la
 * comisión de la contracara. No es un string decorativo.
 */

/** El nombre de la marca, tal cual se escribe. */
export const MARCA = "Noctel";

/**
 * Qué es, en pocas palabras. Va al lado de la marca donde hace falta explicar:
 * la marca se lleva la memoria, esto se lleva la explicación.
 */
export const DESCRIPCION_CORTA = "Sistema de gestión hotelera";
