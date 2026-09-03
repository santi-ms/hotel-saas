import {
  pgTable,
  pgEnum,
  uuid,
  text,
  integer,
  boolean,
  timestamp,
  doublePrecision,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

/*
 * Esquema multi-tenant.
 *
 * Regla invariable: TODA tabla de dominio lleva `hotelId` NOT NULL.
 * El aislamiento se aplica en dos capas independientes:
 *   1. Row Level Security en Postgres (ver drizzle/0001_rls.sql)
 *   2. El helper `withTenant()` en src/db/index.ts
 * Si una falla, la otra sigue conteniendo. Nunca dependas de una sola.
 */

export const rolEnum = pgEnum("rol", ["dueño", "empleado"]);
export const planEnum = pgEnum("plan", ["trial", "basico", "pro"]);
export const estadoReservaEnum = pgEnum("estado_reserva", [
  "activa",
  "completada",
  "cancelada",
]);
export const estadoPedidoEnum = pgEnum("estado_pedido", [
  "PENDIENTE",
  "PAGADO",
  "CANCELADO",
]);
export const categoriaStockEnum = pgEnum("categoria_stock", [
  "bebidas",
  "comidas",
]);
export const tipoMovimientoEnum = pgEnum("tipo_movimiento", [
  "entrada",
  "salida",
  "ajuste",
  "venta",
]);
export const estadoActividadEnum = pgEnum("estado_actividad", [
  "pendiente",
  "en_progreso",
  "completada",
]);
export const prioridadEnum = pgEnum("prioridad", ["baja", "media", "alta"]);

/* ─────────── TENANT ─────────── */

export const hoteles = pgTable(
  "hoteles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nombre: text("nombre").notNull(),
    // Identificador de URL: /h/hotelsantino
    slug: text("slug").notNull(),
    plan: planEnum("plan").notNull().default("trial"),
    // Zona horaria por hotel: el original tenía America/Argentina/Buenos_Aires
    // hardcodeado, lo cual no sirve si vendés fuera del país.
    zonaHoraria: text("zona_horaria")
      .notNull()
      .default("America/Argentina/Buenos_Aires"),
    moneda: text("moneda").notNull().default("ARS"),
    activo: boolean("activo").notNull().default(true),
    creadoEn: timestamp("creado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("hoteles_slug_key").on(t.slug)],
);

/* ─────────── USUARIOS ─────────── */

export const usuarios = pgTable(
  "usuarios",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hoteles.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    nombre: text("nombre"),
    rol: rolEnum("rol").notNull(),
    activo: boolean("activo").notNull().default(true),
    creadoEn: timestamp("creado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    // Email único GLOBAL, no por hotel. Permite que el login sea solo
    // email + contraseña, sin pedirle al usuario el slug de su hotel.
    // Contrapartida: una persona pertenece a un solo hotel. Si más adelante
    // hace falta que un dueño administre varios, esto se reemplaza por una
    // tabla `membresias` (usuario ↔ hotel) y el login pasa a elegir hotel.
    uniqueIndex("usuarios_email_key").on(t.email),
    index("usuarios_hotel_idx").on(t.hotelId),
  ],
);

/* ─────────── HABITACIONES ─────────── */

export const habitaciones = pgTable(
  "habitaciones",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hoteles.id, { onDelete: "cascade" }),
    numero: integer("numero").notNull(),
    tipo: text("tipo").notNull(),
    precio: doublePrecision("precio"),
    precioMinimo: doublePrecision("precio_minimo"),
    precioMaximo: doublePrecision("precio_maximo"),
    // En el original era Optional[int] = 2 y después se comparaba con >=,
    // lo que explota si quedó NULL. Acá es NOT NULL con default.
    capacidad: integer("capacidad").notNull().default(2),
    descripcion: text("descripcion"),
  },
  (t) => [
    uniqueIndex("habitaciones_hotel_numero_key").on(t.hotelId, t.numero),
    index("habitaciones_hotel_idx").on(t.hotelId),
  ],
);

/* ─────────── CLIENTES ─────────── */

export const clientes = pgTable(
  "clientes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hoteles.id, { onDelete: "cascade" }),
    nombre: text("nombre").notNull(),
    dni: text("dni").notNull(),
    celular: text("celular").notNull(),
    patente: text("patente"),
    creadoEn: timestamp("creado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("clientes_hotel_dni_key").on(t.hotelId, t.dni),
    index("clientes_hotel_idx").on(t.hotelId),
  ],
);

/* ─────────── RESERVAS ─────────── */

export const reservas = pgTable(
  "reservas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hoteles.id, { onDelete: "cascade" }),
    clienteId: uuid("cliente_id")
      .notNull()
      .references(() => clientes.id),
    habitacionId: uuid("habitacion_id")
      .notNull()
      .references(() => habitaciones.id),
    fechaCheckin: timestamp("fecha_checkin", { withTimezone: true }).notNull(),
    fechaCheckout: timestamp("fecha_checkout", { withTimezone: true }).notNull(),
    sena: doublePrecision("sena").notNull().default(0),
    totalEstadia: doublePrecision("total_estadia").notNull(),
    formaPago: text("forma_pago").notNull(),
    nombreHuesped: text("nombre_huesped"),
    origen: text("origen"),
    estado: estadoReservaEnum("estado").notNull().default("activa"),
    creadoEn: timestamp("creado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("reservas_hotel_idx").on(t.hotelId),
    // Índice para la consulta de solapamiento, la más caliente del sistema.
    index("reservas_disponibilidad_idx").on(
      t.hotelId,
      t.habitacionId,
      t.fechaCheckin,
      t.fechaCheckout,
    ),
  ],
);

/* ─────────── PEDIDOS ─────────── */

export const pedidos = pgTable(
  "pedidos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hoteles.id, { onDelete: "cascade" }),
    // El original guardaba los items como JSON dentro de un text. Se mantiene
    // el campo por compatibilidad de port, pero los items van en items_pedido.
    detalle: text("detalle"),
    monto: doublePrecision("monto").notNull(),
    habitacionId: uuid("habitacion_id").references(() => habitaciones.id),
    externo: boolean("externo").notNull().default(false),
    formaPago: text("forma_pago"),
    estado: estadoPedidoEnum("estado").notNull().default("PENDIENTE"),
    pagadoEn: timestamp("pagado_en", { withTimezone: true }),
    fecha: timestamp("fecha", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("pedidos_hotel_idx").on(t.hotelId),
    index("pedidos_hotel_fecha_idx").on(t.hotelId, t.fecha),
  ],
);

/* ─────────── STOCK ─────────── */

export const stock = pgTable(
  "stock",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hoteles.id, { onDelete: "cascade" }),
    nombreProducto: text("nombre_producto").notNull(),
    categoria: categoriaStockEnum("categoria").notNull(),
    cantidad: integer("cantidad").notNull().default(0),
    cantidadMinima: integer("cantidad_minima").notNull().default(0),
    precioVenta: doublePrecision("precio_venta"),
    fechaActualizacion: timestamp("fecha_actualizacion", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("stock_hotel_producto_key").on(t.hotelId, t.nombreProducto),
    index("stock_hotel_idx").on(t.hotelId),
  ],
);

// Tabla nueva: en el original los items vivían como JSON serializado dentro
// de pedidos.detalle, lo que impide consultar o agregar por producto.
export const itemsPedido = pgTable(
  "items_pedido",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hoteles.id, { onDelete: "cascade" }),
    pedidoId: uuid("pedido_id")
      .notNull()
      .references(() => pedidos.id, { onDelete: "cascade" }),
    stockId: uuid("stock_id").references(() => stock.id),
    descripcion: text("descripcion").notNull(),
    cantidad: integer("cantidad").notNull().default(1),
    precioUnitario: doublePrecision("precio_unitario").notNull(),
  },
  (t) => [index("items_pedido_pedido_idx").on(t.pedidoId)],
);

/* ─────────── GASTOS ─────────── */

export const gastos = pgTable(
  "gastos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hoteles.id, { onDelete: "cascade" }),
    habitacionId: uuid("habitacion_id").references(() => habitaciones.id),
    descripcion: text("descripcion").notNull(),
    monto: doublePrecision("monto").notNull(),
    fecha: timestamp("fecha", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("gastos_hotel_idx").on(t.hotelId),
    index("gastos_hotel_fecha_idx").on(t.hotelId, t.fecha),
  ],
);

/* ─────────── ACTIVIDADES ─────────── */

export const actividades = pgTable(
  "actividades",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hoteles.id, { onDelete: "cascade" }),
    titulo: text("titulo").notNull(),
    descripcion: text("descripcion"),
    estado: estadoActividadEnum("estado").notNull().default("pendiente"),
    prioridad: prioridadEnum("prioridad").notNull().default("media"),
    fechaCreacion: timestamp("fecha_creacion", { withTimezone: true })
      .notNull()
      .defaultNow(),
    fechaVencimiento: timestamp("fecha_vencimiento", { withTimezone: true }),
    creadoPor: uuid("creado_por")
      .notNull()
      .references(() => usuarios.id),
    asignadoA: uuid("asignado_a").references(() => usuarios.id),
  },
  (t) => [index("actividades_hotel_idx").on(t.hotelId)],
);

/* ─────────── MOVIMIENTOS DE STOCK ─────────── */

export const movimientosStock = pgTable(
  "movimientos_stock",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hoteles.id, { onDelete: "cascade" }),
    stockId: uuid("stock_id")
      .notNull()
      .references(() => stock.id, { onDelete: "cascade" }),
    tipo: tipoMovimientoEnum("tipo").notNull(),
    cantidadAnterior: integer("cantidad_anterior").notNull(),
    cantidadNueva: integer("cantidad_nueva").notNull(),
    diferencia: integer("diferencia").notNull(),
    motivo: text("motivo"),
    usuarioId: uuid("usuario_id").references(() => usuarios.id),
    fecha: timestamp("fecha", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("movimientos_stock_hotel_idx").on(t.hotelId),
    index("movimientos_stock_stock_idx").on(t.stockId),
  ],
);

/* ─────────── CHATBOT WHATSAPP ─────────── */

export const chatSessions = pgTable(
  "chat_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hoteles.id, { onDelete: "cascade" }),
    phone: text("phone").notNull(),
    estado: text("estado").notNull().default("INICIO"),
    checkin: text("checkin"),
    checkout: text("checkout"),
    personas: integer("personas"),
    mascota: boolean("mascota"),
    reservaId: uuid("reserva_id").references(() => reservas.id),
    botPausado: boolean("bot_pausado").notNull().default(false),
    actualizadoEn: timestamp("actualizado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    // En el original phone era unique GLOBAL. En multi-tenant eso significa
    // que un huésped que escribe a dos hoteles rompe la sesión del segundo.
    uniqueIndex("chat_sessions_hotel_phone_key").on(t.hotelId, t.phone),
  ],
);

/* ─────────── RATE LIMITING ─────────── */

// Tabla de plataforma, sin hotel_id y fuera de RLS: se consulta ANTES de saber
// quién es el que llama. Ver src/lib/rate-limit.ts.
export const limitesIntentos = pgTable("limites_intentos", {
  // "login:ip:1.2.3.4" o "login:email:x@y.com"
  clave: text("clave").primaryKey(),
  intentos: integer("intentos").notNull().default(0),
  ventanaDesde: timestamp("ventana_desde", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/* ─────────── TIPOS ─────────── */

export type Hotel = typeof hoteles.$inferSelect;
export type Usuario = typeof usuarios.$inferSelect;
export type Habitacion = typeof habitaciones.$inferSelect;
export type Cliente = typeof clientes.$inferSelect;
export type Reserva = typeof reservas.$inferSelect;
export type Pedido = typeof pedidos.$inferSelect;
export type ItemPedido = typeof itemsPedido.$inferSelect;
export type Gasto = typeof gastos.$inferSelect;
export type Actividad = typeof actividades.$inferSelect;
export type Stock = typeof stock.$inferSelect;
export type MovimientoStock = typeof movimientosStock.$inferSelect;
export type ChatSession = typeof chatSessions.$inferSelect;
