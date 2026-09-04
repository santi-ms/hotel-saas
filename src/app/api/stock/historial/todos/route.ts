/*
 * GET /api/stock/historial/todos — alias de compatibilidad del feed global.
 *
 * El original exponía este feed en /stock/historial/todos. El segmento "todos"
 * no significaba nada: existía solo para esquivar el matcheo por orden de
 * registro de FastAPI, que hacía que /stock/historial cayera en
 * /stock/{stock_id} y contestara 422. En el App Router la ruta estática le gana
 * a [id], así que la implementación vive en /api/stock/historial (ver
 * ../route.ts) y esa es la URL a la que conviene apuntar el frontend nuevo.
 *
 * Pero mientras el frontend siga pidiendo la URL vieja, sacarla no da un error
 * entendible: da un 404 de Next, que responde HTML, así que el fetch del panel
 * revienta al parsear el JSON y la pantalla de historial queda en blanco sin
 * mensaje. Este archivo mantiene viva la URL del contrato original reexportando
 * el MISMO handler: una sola implementación, dos rutas, cero divergencia.
 *
 * Se puede borrar cuando no quede ningún cliente pidiendo /todos.
 */
export { GET } from "../route";
