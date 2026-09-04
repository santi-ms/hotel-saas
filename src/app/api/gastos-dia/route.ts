import { gastosDelDia } from "../gastos/_comun";

/*
 * GET /gastos-dia?fecha=YYYY-MM-DD — alias de compatibilidad de /gastos/dia.
 *
 * La ruta del original es /gastos-dia CON GUION y RegistrarGasto.jsx pega
 * directo a esa URL (`${API_BASE_URL}/gastos-dia?fecha=...`, línea 55) al
 * montar la pantalla y después de cada alta, edición y baja. Es el endpoint más
 * llamado del dominio: si solo existiera anidado bajo /gastos, la pantalla de
 * gastos quedaría en blanco con el frontend que hoy está en producción.
 *
 * Mismo criterio que /pedidos-dia. Cuando el frontend se reescriba y apunte a
 * /gastos/dia, este archivo se borra y no queda nada más que limpiar.
 */
export const GET = gastosDelDia;
