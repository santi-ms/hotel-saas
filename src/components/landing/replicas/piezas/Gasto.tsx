import { formatearMoneda } from "@/lib/moneda";

/*
 * Pieza estática para la landing: la tabla de gastos del día de
 * src/app/(panel)/registrar-gasto/page.tsx, en miniatura, con la cabecera y
 * dos gastos ya cargados (la tarjeta blanca de la línea 566 y la tabla de las
 * líneas 592–688).
 *
 * ES LA TABLA REAL, NO UN DIBUJO DE ELLA. La tarjeta con overflow-hidden, el
 * overflow-x-auto, el thead gris, las filas separadas por divide-y y el monto
 * en rojo semibold con el signo menos adelante están copiados tal cual de la
 * página, y lo único que cambia es que los gastos son constantes en vez de
 * venir de GET /api/gastos/dia. Si la página real cambia de aspecto, esto
 * tiene que cambiar con ella.
 *
 * DOS COLUMNAS DE CINCO. La tabla de la página tiene Habitación, Descripción
 * / Compra, Monto, Fecha y Acciones, y cada celda lleva px-6: sólo el padding
 * de las cinco son 240px, y con el texto pasan los 600. Esta pieza vive en
 * 268px, así que quedan las dos que hacen que un gasto sea un gasto: qué se
 * compró y cuánto salió. Se pierden el "Gasto general" en cursiva, la fecha
 * con la hora abajo y el lápiz y el tacho. Se pierden a propósito: achicarle
 * el padding para que entren más columnas daría una tabla que ya no es la del
 * panel, y dejar las cinco con scroll de costado mostraría un gasto cortado
 * por la mitad.
 *
 * SIN EL TÍTULO "GASTOS DEL DÍA (2)". El bloque de arriba de la tarjeta (p-6,
 * icono y h3) mide 77px, y con él la segunda fila caía debajo de los 218px
 * que muestra el marco: quedaban la cabecera y un gasto y medio. Sin el
 * título entran la cabecera y las dos filas enteras, que es lo que la pieza
 * tiene que mostrar.
 *
 * Es un server component a propósito: sin hooks, sin fetch, sin handlers. La
 * página es "use client" y no se puede importar nada de ella; lo único que se
 * comparte es formatearMoneda, que es el mismo "$ 38.000" que ve el hotel.
 * Quedan afuera el formulario de alta, las tres tarjetas de resumen del
 * dueño, el cartel de error, el skeleton, el estado vacío y el diálogo de
 * confirmación de baja: nada de eso es "un gasto cargado".
 *
 * Sin prefijos responsive que convertir: la tabla no tiene ninguno.
 */

/* ─────────── DATOS DE EJEMPLO ─────────── */

/*
 * Los mismos de toda la landing: el jueves 11 de septiembre de 2026 en el
 * Hotel Los Álamos. Dos gastos generales del día, sin habitación: la
 * lavandería y la garrafa.
 *
 * Un gasto de esta pantalla es descripción, monto, habitación opcional y
 * fecha, y nada más: no tiene forma de pago, ni categoría, ni quién lo cargó.
 * Por eso acá no aparecen "efectivo", "transferencia" ni "Lucía", que sí
 * existen en otras pantallas del sistema. La fecha (11/09/2026) y la
 * habitación (ninguna) son columnas que no entran en los 268px, así que
 * tampoco están en las constantes: serían datos que nadie muestra.
 *
 * Los montos son enteros porque la tabla los imprime con formatearMoneda(),
 * que redondea a cero decimales igual que en el resto del panel.
 */

type GastoEjemplo = {
  id: string;
  descripcion: string;
  monto: number;
};

const GASTOS: GastoEjemplo[] = [
  { id: "lavanderia", descripcion: "Lavandería", monto: 38000 },
  { id: "gas-envasado", descripcion: "Gas envasado", monto: 24500 },
];

const MONEDA = "ARS";

/* ─────────── PIEZA ─────────── */

export function PiezaGasto() {
  return (
    <div className="bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr>
              <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                Descripción / Compra
              </th>
              <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                Monto
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {GASTOS.map((gasto) => (
              <tr
                key={gasto.id}
                className="hover:bg-slate-50 transition-colors duration-200"
              >
                <td className="px-6 py-4">
                  <div className="text-sm text-slate-900 max-w-xs break-words">
                    {gasto.descripcion}
                  </div>
                </td>
                <td className="px-6 py-4 whitespace-nowrap">
                  <span className="text-sm font-semibold text-red-600">
                    -{formatearMoneda(gasto.monto, MONEDA)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
