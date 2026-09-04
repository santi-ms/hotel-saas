import { gastosDelDia } from "../_comun";

/*
 * GET /gastos/dia?fecha=YYYY-MM-DD — gastos de un día calendario del hotel.
 *
 * El handler vive en ../_comun.ts porque lo publican dos rutas: esta y el alias
 * /gastos-dia, que es la URL con guion que el frontend viejo tiene escrita a
 * mano (RegistrarGasto.jsx:55). Ver src/app/api/gastos-dia/route.ts.
 */
export const GET = gastosDelDia;
