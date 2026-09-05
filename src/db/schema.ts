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
 *   1. Row Level Security en Postgres (ver drizzle/siempre/aislamiento.sql)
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

/*
 * Estado de la suscripción del hotel. Es lo que decide si puede escribir.
 *
 *   prueba      → todavía no pagó nunca, tiene fecha de vencimiento
 *   activa      → al día
 *   pago_fallido→ un cobro rebotó; sigue trabajando normal durante la gracia
 *   suspendida  → se venció la gracia: SOLO LECTURA, no se le corta el acceso
 *   cancelada   → se dio de baja
 *
 * Por qué "suspendida" no es un corte: del otro lado hay una recepción que a
 * las 8 de la mañana necesita saber quién hace check-in ese día, con huéspedes
 * parados en el mostrador. Dejar leer no cuesta nada y evita que el hotel odie
 * al proveedor justo cuando hay que cobrarle. Además la mayoría de los impagos
 * son tarjetas vencidas, no gente que se quiere ir.
 */
export const estadoSuscripcionEnum = pgEnum("estado_suscripcion", [
  "prueba",
  "activa",
  "pago_fallido",
  "suspendida",
  "cancelada",
]);

// Canal por el que entró el cliente. En el original no existía: los clientes
// creados por la web y por WhatsApp se distinguían solo por un DNI inventado
// ("WEB-12345678", "WA-12345678") que además colisionaba entre teléfonos
// terminados igual. Con esta columna el DNI sintético deja de hacer falta.
export const origenClienteEnum = pgEnum("origen_cliente", [
  "manual",
  "web",
  "whatsapp",
]);

/*
 * Qué se le hizo a una reserva. Sirve para contestar "perdí una reserva", que
 * es el llamado número uno de un hotel chico y que hoy no tiene respuesta:
 * la cancelación no deja quién ni cuándo, y la edición pisa fechas, precio y
 * estado sin dejar rastro.
 */
export const accionReservaEnum = pgEnum("accion_reserva", [
  "creada",
  "editada",
  "cancelada",
  "checkout",
  "pago",
]);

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

    /* ── Parámetros de negocio que en el original eran constantes ── */

    // Recargo por mascota. En el original: 7000 hardcodeado en hotel.py:2995
    // y repetido en availability_service.py. Ojo con la semántica: el endpoint
    // web lo cobraba por estadía y el bot por noche. Acá es POR NOCHE, que es
    // lo que hace el bot y lo que espera el huésped.
    extraMascotaPorNoche: doublePrecision("extra_mascota_por_noche")
      .notNull()
      .default(7000),
    // Fracción del total que se pide como seña. Original: 0.5 hardcodeado.
    porcentajeSena: doublePrecision("porcentaje_sena").notNull().default(0.5),
    // Hora local de corte del checkout automático. Original: 10 hardcodeado.
    horaCheckout: integer("hora_checkout").notNull().default(10),

    /* ── Datos de cobro ──
     * BLOQUEANTE COMERCIAL del port: en el original el alias, el CVU y el
     * titular estaban escritos dentro de bot_service.py y se le mandaban al
     * huésped por WhatsApp. Portado literal, el hotel B le pediría a sus
     * huéspedes que transfieran a la cuenta del hotel A. Son por hotel o el
     * chatbot no se puede habilitar.
     */
    pagoAlias: text("pago_alias"),
    pagoCbuCvu: text("pago_cbu_cvu"),
    pagoTitular: text("pago_titular"),

    // Número de WhatsApp del hotel. Sirve para resolver el tenant desde el
    // payload del webhook y para verificar de forma cruzada la clave de API.
    whatsappNumero: text("whatsapp_numero"),

    creadoEn: timestamp("creado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("hoteles_slug_key").on(t.slug),
    uniqueIndex("hoteles_whatsapp_key").on(t.whatsappNumero),
  ],
);

/* ─────────── CLAVES DE API ─────────── */

/*
 * Autenticación de los endpoints del chatbot, que no tienen sesión de usuario:
 * los llama n8n / Evolution API. En el original no existía nada equivalente
 * porque había un solo hotel; en multi-tenant son tres endpoints públicos que
 * ESCRIBEN en clientes y reservas, así que necesitan decir de qué hotel hablan.
 *
 * Igual que `limites_intentos`, es tabla de plataforma y queda FUERA de RLS:
 * se consulta justamente para averiguar el tenant, antes de poder fijarlo.
 *
 * Se guarda solo el hash SHA-256. La clave en claro se muestra una única vez,
 * cuando se crea.
 */
export const clavesApi = pgTable(
  "claves_api",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hoteles.id, { onDelete: "cascade" }),
    hash: text("hash").notNull(),
    nombre: text("nombre"),
    creadaEn: timestamp("creada_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
    ultimoUsoEn: timestamp("ultimo_uso_en", { withTimezone: true }),
    revocadaEn: timestamp("revocada_en", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("claves_api_hash_key").on(t.hash),
    index("claves_api_hotel_idx").on(t.hotelId),
  ],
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
    // Nullable a propósito. El original lo exigía NOT NULL y por eso los
    // canales automáticos inventaban DNIs ("WEB-", "WA-" + últimos 8 del
    // teléfono), que colisionan entre teléfonos terminados igual. Con esto
    // la web y el bot guardan dni = null y se identifican por celular.
    dni: text("dni"),
    celular: text("celular").notNull(),
    patente: text("patente"),
    // La reserva web pide el email como obligatorio y el original lo tiraba.
    email: text("email"),
    origen: origenClienteEnum("origen").notNull().default("manual"),
    creadoEn: timestamp("creado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    // La clave incluye el celular, no solo el DNI. Suena raro, pero reproduce
    // una decisión deliberada del original (hotel.py:2181-2199): mismo DNI con
    // otro celular se trata como OTRA persona, porque en la práctica el DNI se
    // tipea mal seguido. Un unique solo por DNI rechazaría altas que hoy
    // funcionan.
    uniqueIndex("clientes_hotel_dni_celular_key").on(t.hotelId, t.dni, t.celular),
    index("clientes_hotel_idx").on(t.hotelId),
    // Búsqueda por teléfono: es como el bot y la web encuentran al cliente.
    index("clientes_hotel_celular_idx").on(t.hotelId, t.celular),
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
    // Nullable: el original guardaba cliente_id = 0 para las reservas de
    // mostrador, que con una FK real no existe. Sin esto, POST /reservas no
    // se puede portar.
    clienteId: uuid("cliente_id").references(() => clientes.id),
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

    /* ── Datos que el original recibía y descartaba ── */

    // Tres endpoints piden estos campos y ninguno los guardaba. El caso de la
    // mascota es el más caro: al día siguiente nadie sabe que hay un perro en
    // la habitación. El bot llegaba a embutirlo dentro de nombreHuesped.
    observaciones: text("observaciones"),
    mascota: boolean("mascota").notNull().default(false),
    cantidadPersonas: integer("cantidad_personas"),

    // El original devolvía "CS00000012", derivado del id entero. Con UUID no
    // se puede derivar, y es el código que el huésped tiene en pantalla: hay
    // que persistirlo.
    codigoConfirmacion: text("codigo_confirmacion"),

    /* ── Checkout automático ── */

    // El original marcaba el barrido escribiendo "Checkout Automático" DENTRO
    // de formaPago, destruyendo el medio de pago real que usan los reportes de
    // caja. Van en columnas propias.
    checkoutAutomatico: boolean("checkout_automatico").notNull().default(false),
    checkoutRealizadoEn: timestamp("checkout_realizado_en", {
      withTimezone: true,
    }),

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
    // Analytics filtra por rango de fechaCheckin sin fijar habitación, y el
    // índice de disponibilidad no sirve para eso.
    index("reservas_hotel_checkin_idx").on(t.hotelId, t.fechaCheckin),
    // El cron de checkout filtra por estado + rango de fechaCheckout.
    index("reservas_hotel_estado_checkout_idx").on(
      t.hotelId,
      t.estado,
      t.fechaCheckout,
    ),
    uniqueIndex("reservas_hotel_codigo_key").on(t.hotelId, t.codigoConfirmacion),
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
    // Quién lo cargó. El original no lo registraba, así que ante una
    // diferencia de caja no había forma de saber quién había cobrado.
    usuarioId: uuid("usuario_id").references(() => usuarios.id),
    fecha: timestamp("fecha", { withTimezone: true }).notNull().defaultNow(),
    actualizadoEn: timestamp("actualizado_en", { withTimezone: true }),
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
    // Baja lógica. Con borrado físico y el cascade de movimientos_stock, borrar
    // un producto se llevaba puesto todo su historial de ventas y falseaba las
    // estadísticas hacia atrás. Acá DELETE marca la fecha y los listados
    // filtran por eliminadoEn IS NULL.
    eliminadoEn: timestamp("eliminado_en", { withTimezone: true }),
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
    // set null: en el original los gastos quedaban huérfanos al borrar la
    // habitación. Sin onDelete explícito la FK bloquearía el borrado, que es
    // un cambio de comportamiento; así el gasto sobrevive como general.
    habitacionId: uuid("habitacion_id").references(() => habitaciones.id, {
      onDelete: "set null",
    }),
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
    // Sin cascade: el historial sobrevive a la baja del producto (que ahora
    // es lógica de todos modos).
    stockId: uuid("stock_id")
      .notNull()
      .references(() => stock.id),
    tipo: tipoMovimientoEnum("tipo").notNull(),
    cantidadAnterior: integer("cantidad_anterior").notNull(),
    cantidadNueva: integer("cantidad_nueva").notNull(),
    diferencia: integer("diferencia").notNull(),
    // Unidades que se pidieron, que no siempre son las que salieron: si hay 2
    // en stock y se venden 5, `diferencia` es -2 y las otras 3 desaparecían
    // del registro, subestimando el ranking de más vendidos.
    cantidadSolicitada: integer("cantidad_solicitada"),
    motivo: text("motivo"),
    // El vínculo con el pedido existía solo como texto libre dentro de
    // `motivo` ("Venta desde pedido #12"), que el frontend parseaba con una
    // expresión regular. Sin columna real es imposible reponer el stock al
    // cancelar un pedido, que es el bug más caro del dominio.
    pedidoId: uuid("pedido_id").references(() => pedidos.id, {
      onDelete: "set null",
    }),
    usuarioId: uuid("usuario_id").references(() => usuarios.id),
    fecha: timestamp("fecha", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("movimientos_stock_hotel_idx").on(t.hotelId),
    index("movimientos_stock_stock_idx").on(t.stockId),
    index("movimientos_stock_pedido_idx").on(t.pedidoId),
    // El historial global ordena por fecha desc sobre todo el hotel.
    index("movimientos_stock_hotel_fecha_idx").on(t.hotelId, t.fecha),
    // Las estadísticas filtran tipo='venta' + rango de fecha.
    index("movimientos_stock_hotel_tipo_fecha_idx").on(
      t.hotelId,
      t.tipo,
      t.fecha,
    ),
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
    // La habitación que se le cotizó al huésped. El original tenía un `pass`
    // en su lugar, así que al confirmar volvía a consultar disponibilidad y
    // podía reservarle una habitación distinta de la que le mostró.
    habitacionId: uuid("habitacion_id").references(() => habitaciones.id),
    // Datos que el huésped dicta por chat. Sin esto el bot inventaba
    // "Cliente WhatsApp 4567" con un DNI sintético.
    nombreHuesped: text("nombre_huesped"),
    dni: text("dni"),
    // Idempotencia: un reintento del webhook reprocesaba el mismo mensaje y
    // podía crear una segunda reserva.
    ultimoMensajeId: text("ultimo_mensaje_id"),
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
    index("chat_sessions_mensaje_idx").on(t.ultimoMensajeId),
  ],
);

/* ─────────── AUDITORÍA DE RESERVAS ─────────── */

/*
 * Quién tocó cada reserva y qué cambió.
 *
 * Es tabla de dominio: lleva hotelId y va bajo RLS como el resto.
 *
 * Se audita SOLO reservas y no todo el sistema, a propósito. Auditar todo suena
 * más completo y en la práctica es peor: multiplica la escritura de cada
 * request y llena la base de filas que nadie mira. Las reservas son donde está
 * la plata, donde entran los datos del huésped y de donde salen los reclamos.
 * Pedidos y stock ya guardan usuarioId, que alcanza para lo suyo.
 *
 * `cambios` es JSON serializado con los campos que cambiaron y su valor
 * anterior. Se guarda el ANTES y no el después: el después está en la fila de
 * la reserva, y duplicarlo solo hace la tabla más pesada.
 */
export const auditoriaReservas = pgTable(
  "auditoria_reservas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hoteles.id, { onDelete: "cascade" }),
    // Sin FK a reservas: si algún día una reserva se borra de verdad, el
    // registro de quién la borró es justo lo que no se puede ir con ella.
    reservaId: uuid("reserva_id").notNull(),
    accion: accionReservaEnum("accion").notNull(),
    // Nullable: el chatbot y la reserva web crean sin usuario del panel.
    usuarioId: uuid("usuario_id").references(() => usuarios.id),
    // "panel" | "web" | "whatsapp" | "cron". Para el caso en que usuarioId es
    // null y hay que saber igual de dónde vino.
    origen: text("origen").notNull().default("panel"),
    cambios: text("cambios"),
    fecha: timestamp("fecha", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("auditoria_reservas_hotel_idx").on(t.hotelId),
    // La consulta real es "qué pasó con ESTA reserva", en orden.
    index("auditoria_reservas_reserva_idx").on(t.reservaId, t.fecha),
  ],
);

/* ─────────── SUSCRIPCIÓN ─────────── */

/*
 * La suscripción del hotel. Una fila por hotel.
 *
 * Fuera de RLS, igual que `hoteles`: se consulta en cada request para decidir
 * si el hotel puede escribir, y esa consulta corre antes de fijar el tenant.
 * El WHERE por hotelId es obligatorio y explícito.
 *
 * El estado es la única fuente de verdad sobre si se puede escribir. NO se
 * deriva de las fechas en el momento de leer: lo mueve el cron diario y lo
 * mueven los webhooks del proveedor de pago. Derivarlo al vuelo significaría
 * que dos partes del sistema pueden calcular cosas distintas el mismo día.
 */
export const suscripciones = pgTable(
  "suscripciones",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hoteles.id, { onDelete: "cascade" }),

    estado: estadoSuscripcionEnum("estado").notNull().default("prueba"),

    // Cuándo se termina la prueba. Sin esto, todo hotel que se registra queda
    // probando para siempre y no hay a quién cobrarle.
    pruebaHasta: timestamp("prueba_hasta", { withTimezone: true }),

    // Período pago vigente. `finPeriodo` es hasta cuándo está cubierto.
    inicioPeriodo: timestamp("inicio_periodo", { withTimezone: true }),
    finPeriodo: timestamp("fin_periodo", { withTimezone: true }),

    // Hasta cuándo se lo deja escribir después de un cobro fallido. Cuando
    // pasa esta fecha el cron lo mueve a "suspendida" (solo lectura).
    graciaHasta: timestamp("gracia_hasta", { withTimezone: true }),

    // Identificador de la suscripción en Mercado Pago (preapproval_id). Es lo
    // que permite conciliar: ante un reclamo, se compara esta fila contra lo
    // que dice el proveedor.
    proveedorId: text("proveedor_id"),
    // Importe y moneda acordados, congelados al momento de suscribirse: si
    // mañana cambia el precio de lista, lo que este hotel paga no cambia solo.
    montoMensual: doublePrecision("monto_mensual"),
    moneda: text("moneda").notNull().default("ARS"),

    canceladaEn: timestamp("cancelada_en", { withTimezone: true }),
    creadoEn: timestamp("creado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
    actualizadoEn: timestamp("actualizado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("suscripciones_hotel_key").on(t.hotelId),
    uniqueIndex("suscripciones_proveedor_key").on(t.proveedorId),
    // El cron diario busca las que vencen: prueba terminada o gracia agotada.
    index("suscripciones_estado_idx").on(t.estado),
  ],
);

/*
 * Eventos recibidos del proveedor de pago.
 *
 * Existe por una sola razón: IDEMPOTENCIA. Mercado Pago reintenta los webhooks
 * y manda el mismo evento varias veces. Sin esta tabla, un reintento le suma
 * otro mes gratis a alguien, o le corta el acceso a quien acaba de pagar.
 *
 * También es el registro para conciliar: cuando un hotel diga "yo pagué", acá
 * está qué llegó, cuándo, y qué se hizo con eso.
 *
 * Fuera de RLS: el webhook llega sin sesión y sin tenant conocido.
 */
export const eventosPago = pgTable(
  "eventos_pago",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // El id del evento en el proveedor. Es la clave de la idempotencia.
    proveedorEventoId: text("proveedor_evento_id").notNull(),
    tipo: text("tipo").notNull(),
    // El cuerpo crudo, tal cual llegó. Ante una discusión, esto es la prueba.
    cuerpo: text("cuerpo"),
    suscripcionId: uuid("suscripcion_id").references(() => suscripciones.id, {
      onDelete: "set null",
    }),
    resultado: text("resultado"),
    recibidoEn: timestamp("recibido_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("eventos_pago_proveedor_key").on(t.proveedorEventoId),
    index("eventos_pago_suscripcion_idx").on(t.suscripcionId),
  ],
);

/* ─────────── RECUPERACIÓN DE CONTRASEÑA ─────────── */

/*
 * Tokens de un solo uso para restablecer la contraseña.
 *
 * Se guarda únicamente el hash SHA-256, igual que `claves_api`: el token en
 * claro existe solo en el enlace del mail. Si esta tabla se filtra, no alcanza
 * para entrar a ninguna cuenta.
 *
 * Sin `hotelId` y fuera de RLS, por la misma razón que `usuarios`: se consulta
 * para validar un enlace que llegó por correo, antes de que exista ninguna
 * noción de tenant. El filtro va siempre explícito en el WHERE.
 *
 * `usadoEn` en vez de borrar la fila: deja rastro de que el flujo se completó,
 * que es lo que se mira ante un "yo no cambié nada".
 */
export const tokensPassword = pgTable(
  "tokens_password",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    usuarioId: uuid("usuario_id")
      .notNull()
      .references(() => usuarios.id, { onDelete: "cascade" }),
    hash: text("hash").notNull(),
    expiraEn: timestamp("expira_en", { withTimezone: true }).notNull(),
    usadoEn: timestamp("usado_en", { withTimezone: true }),
    creadoEn: timestamp("creado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("tokens_password_hash_key").on(t.hash),
    index("tokens_password_usuario_idx").on(t.usuarioId),
  ],
);

/* ─────────── CORRIDAS DE LOS CRONS ─────────── */

export const corridasCron = pgTable(
  "corridas_cron",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    // "checkout" | "suscripciones" | "purgar-intentos". Es text y no un enum
    // para que agregar un cron cuarto no necesite una migración de tipo; la
    // lista cerrada de verdad vive en TAREAS, en src/lib/registro-cron.ts.
    tarea: text("tarea").notNull(),

    iniciadoEn: timestamp("iniciado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),

    /*
     * Se llena cuando la corrida termina, bien o mal.
     *
     * NULL con `ok` también en NULL es información, no un hueco: significa que
     * la corrida arrancó y nunca cerró. Es la firma exacta de una función que
     * Vercel mató por exceder maxDuration, o de un proceso que se murió en el
     * medio. Es el único caso que ningún catch puede registrar por sí mismo,
     * así que la fila abierta es la evidencia.
     */
    terminadoEn: timestamp("terminado_en", { withTimezone: true }),
    ok: boolean("ok"),

    // El informe completo del cron, serializado en JSON. Es `text` y no `jsonb`
    // porque nunca se consulta por adentro: se lee entero, por una persona,
    // cuando algo pasó. jsonb solo agregaría un casteo en cada escritura.
    resumen: text("resumen"),

    // Mensaje y stack recortado de lo que tumbó la corrida. Solo cuando ok=false.
    error: text("error"),
  },
  (t) => [
    // La única consulta que se hace: las últimas N de una tarea. El orden
    // descendente lo resuelve Postgres recorriendo el índice al revés.
    index("corridas_cron_tarea_idx").on(t.tarea, t.iniciadoEn),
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
export type ClaveApi = typeof clavesApi.$inferSelect;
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
export type TokenPassword = typeof tokensPassword.$inferSelect;
export type Suscripcion = typeof suscripciones.$inferSelect;
export type AuditoriaReserva = typeof auditoriaReservas.$inferSelect;
export type CorridaCron = typeof corridasCron.$inferSelect;
export type EventoPago = typeof eventosPago.$inferSelect;
