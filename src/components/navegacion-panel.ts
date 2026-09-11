/*
 * Los datos de la navegación lateral, separados del componente.
 *
 * Están acá y no en Sidebar.tsx por un único motivo: Sidebar es un módulo de
 * cliente ("use client"), y desde un server component no se puede importar un
 * valor plano de un módulo de cliente. La réplica del panel que muestra la
 * landing (src/components/landing/replicas/MarcoPanel.tsx) es un server
 * component y necesita ESTA lista, no una copia: si un día se agrega o se
 * renombra una pantalla, la réplica tiene que reflejarlo sola.
 */

export type RolUsuario = "dueño" | "empleado";

export type ItemNav = {
  etiqueta: string;
  /** Ligadura de Material Symbols Outlined. */
  icono: string;
  ruta: string;
  /**
   * Marca el bloque de administración de la cuenta. El primer item que lo trae
   * dibuja una separación arriba: son pantallas de otra naturaleza que las de
   * operación diaria, y mezclarlas en la misma lista corrida hace que el dueño
   * las tenga que buscar leyendo.
   */
  grupo?: "cuenta";
};

export const ITEMS_EMPLEADO: readonly ItemNav[] = [
  { etiqueta: "Dashboard", icono: "dashboard", ruta: "/empleado" },
  { etiqueta: "Reservas", icono: "calendar_today", ruta: "/reservas-dia" },
  { etiqueta: "Pedidos", icono: "receipt_long", ruta: "/registrar-pedido" },
  { etiqueta: "Ver Reservas", icono: "event_note", ruta: "/ver-reservas" },
  { etiqueta: "Precios", icono: "sell", ruta: "/configuracion-precios" },
  { etiqueta: "Stock", icono: "inventory_2", ruta: "/stock" },
  { etiqueta: "Gastos", icono: "payments", ruta: "/registrar-gasto" },
  { etiqueta: "Actividades", icono: "local_activity", ruta: "/actividades" },
  // Cambiar la propia contraseña. Aplica a los dos roles, así que va en las dos
  // listas: sin esta entrada a /mi-cuenta sólo se llega escribiendo la URL.
  { etiqueta: "Mi cuenta", icono: "account_circle", ruta: "/mi-cuenta", grupo: "cuenta" },
];

/*
 * OJO CON EL ORDEN: el menú del dueño pone Ver Reservas ANTES que Pedidos, al
 * revés que el del empleado. No es un descuido del original: el dueño mira
 * reservas todo el día y el empleado carga consumos. Se respeta tal cual.
 */
export const ITEMS_DUEÑO: readonly ItemNav[] = [
  { etiqueta: "Dashboard", icono: "dashboard", ruta: "/dueno" },
  { etiqueta: "Analytics", icono: "bar_chart", ruta: "/analytics" },
  { etiqueta: "Reservas", icono: "calendar_today", ruta: "/reservas-dia" },
  { etiqueta: "Ver Reservas", icono: "event_note", ruta: "/ver-reservas" },
  { etiqueta: "Pedidos", icono: "receipt_long", ruta: "/registrar-pedido" },
  { etiqueta: "Ver Pedidos", icono: "local_cafe", ruta: "/ver-pedidos" },
  { etiqueta: "Precios", icono: "sell", ruta: "/configuracion-precios" },
  { etiqueta: "Stock", icono: "inventory_2", ruta: "/stock" },
  { etiqueta: "Gastos", icono: "payments", ruta: "/registrar-gasto" },
  { etiqueta: "Actividades", icono: "local_activity", ruta: "/actividades" },
  { etiqueta: "Habitaciones", icono: "bed", ruta: "/agregar-habitacion" },
  { etiqueta: "Clientes", icono: "people", ruta: "/registrar-cliente" },
  // Administración de la cuenta, al final y después de una separación: son las
  // pantallas que el dueño toca una vez al empezar y casi nunca más.
  { etiqueta: "Usuarios", icono: "badge", ruta: "/usuarios", grupo: "cuenta" },
  { etiqueta: "Chatbot", icono: "smart_toy", ruta: "/chatbot", grupo: "cuenta" },
  { etiqueta: "Configuración", icono: "settings", ruta: "/configuracion", grupo: "cuenta" },
  { etiqueta: "Suscripción", icono: "credit_card", ruta: "/suscripcion", grupo: "cuenta" },
  { etiqueta: "Mi cuenta", icono: "account_circle", ruta: "/mi-cuenta", grupo: "cuenta" },
];

export const CLASES_ITEM =
  "w-full flex items-center gap-3 px-4 h-[34px] shrink-0 text-left transition-all duration-150 " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-400";
export const CLASES_ACTIVO = "bg-blue-600 text-white border-r-4 border-blue-400";
export const CLASES_INACTIVO = "text-slate-400 hover:text-white hover:bg-slate-800";

/** "Hotel Santino" → "HS". Reemplaza al "HS" hardcodeado del original. */

/*
 * El título que muestra la barra superior para cada ruta. Lo usa el layout del
 * panel y, por el mismo motivo que las listas de arriba, la réplica de la
 * landing: el marco tiene que decir "Reservas del Día" exactamente como lo
 * dice el panel, y si acá se renombra, que se renombre en los dos.
 */
export const TITULOS: Record<string, string> = {
  "/dueno": "Panel Ejecutivo",
  "/empleado": "Dashboard",
  "/reservas-dia": "Reservas del Día",
  "/ver-reservas": "Ver Reservas",
  "/registrar-pedido": "Registrar Pedido",
  "/ver-pedidos": "Ver Pedidos",
  "/configuracion-precios": "Lista de Precios",
  "/stock": "Control de Stock",
  "/dashboard-stock": "Dashboard de Stock",
  "/registrar-gasto": "Registrar Gasto",
  "/registrar-cliente": "Clientes",
  "/actividades": "Actividades",
  "/agregar-habitacion": "Habitaciones",
  "/analytics": "Analytics",
  "/usuarios": "Usuarios",
  "/chatbot": "Chatbot de WhatsApp",
  "/configuracion": "Configuración del Hotel",
  "/suscripcion": "Suscripción",
};
