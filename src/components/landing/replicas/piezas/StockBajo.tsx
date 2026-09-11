/*
 * Pieza estática para la landing: dos productos bajo el mínimo, tal como los
 * lista la tarjeta "Bajo el mínimo (alerta)" de
 * src/app/(panel)/dashboard-stock/page.tsx.
 *
 * ES LA FILA REAL, NO UN DIBUJO DE ELLA. El `<ul>` y cada `<li>` están copiados
 * tal cual de la página —mismos wrappers, mismas clases, mismo texto del
 * badge— y lo único que cambia es que los productos son constantes en vez de
 * venir de GET /api/stock/estadisticas. Si la página real cambia de aspecto,
 * esto tiene que cambiar con ella.
 *
 * POR QUÉ ESTA PIEZA Y NO UNA FILA DE LA TABLA DE STOCK. La pantalla de
 * Control de Stock muestra los productos en una tabla de siete columnas; a los
 * 268px que tiene esta pieza para vivir, esa tabla desborda de costado y
 * recortarle columnas ya sería otra tabla. El dashboard de stock, en cambio,
 * tiene una fila por producto que se entiende sola: nombre, categoría, el
 * badge amarillo de "Stock bajo" y la cantidad actual contra la mínima.
 *
 * Es un server component a propósito: sin hooks, sin fetch, sin handlers. La
 * fila real tampoco tiene ninguno, así que no hay nada inerte que fingir.
 * Quedan afuera el `<section>` con el título y el icono, el skeleton y el
 * estado vacío: la pieza es la fila, y el marco donde va puesta ya pone la
 * caja.
 *
 * Sin prefijos responsive que convertir: la fila se ve igual a cualquier
 * ancho.
 */

/* ─────────── DATOS DE EJEMPLO ─────────── */

/*
 * Sólo productos que están bajo el mínimo, porque eso es lo único que trae
 * `productos_bajo_minimo` y lo único que esta lista muestra. Un producto con
 * stock normal no aparece acá ni en la página real.
 *
 * La categoría va en minúscula, como la guarda la base y como la devuelve la
 * API: es la clase `capitalize` de la fila la que la muestra con mayúscula.
 * Las cantidades son enteros sin unidad, porque el stock del sistema cuenta
 * unidades y nada más.
 */

type ProductoBajoMinimoEjemplo = {
  id: string;
  nombre_producto: string;
  categoria: string;
  cantidad: number;
  cantidad_minima: number;
};

const PRODUCTOS_BAJO_MINIMO: ProductoBajoMinimoEjemplo[] = [
  {
    id: "agua-500",
    nombre_producto: "Agua 500",
    categoria: "bebidas",
    cantidad: 4,
    cantidad_minima: 12,
  },
  {
    id: "cafe-molido",
    nombre_producto: "Café molido",
    categoria: "comidas",
    cantidad: 1,
    cantidad_minima: 2,
  },
];

/* ─────────── PIEZA ─────────── */

export function PiezaStockBajo() {
  return (
    <ul className="space-y-2">
      {PRODUCTOS_BAJO_MINIMO.map((producto) => (
        <li
          key={producto.id}
          className="p-3 bg-yellow-50 border border-yellow-200 rounded-lg"
        >
          <div className="flex items-start justify-between gap-3 mb-1">
            <div className="min-w-0">
              <p className="font-medium text-slate-800 truncate">
                {producto.nombre_producto}
              </p>
              <p className="text-sm text-slate-600 capitalize">
                {producto.categoria}
              </p>
            </div>
            <span className="px-2 py-1 bg-yellow-100 text-yellow-700 rounded-full text-xs font-medium shrink-0">
              Stock bajo
            </span>
          </div>
          <div className="flex items-center gap-4 text-sm text-slate-600">
            <span>
              Actual: <strong className="font-semibold">{producto.cantidad}</strong>
            </span>
            <span>
              Mínimo:{" "}
              <strong className="font-semibold">
                {producto.cantidad_minima}
              </strong>
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
