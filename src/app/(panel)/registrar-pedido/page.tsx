"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as EventoTeclado,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  BarChart3,
  Clock,
  Coffee,
  CreditCard,
  DollarSign,
  Edit3,
  ExternalLink,
  Home,
  LoaderCircle,
  Minus,
  Plus,
  Printer,
  Save,
  Trash2,
  TrendingUp,
  XCircle,
} from "lucide-react";
import { AccionesTopbar, useTituloPanel } from "@/components/CabeceraPanel";
import ConfirmModal from "@/components/ConfirmModal";
import EstadoVacio from "@/components/EstadoVacio";
import Modal from "@/components/Modal";
import { SkeletonTable } from "@/components/Skeleton";
import TicketTermico, {
  fechaCorta,
  horaCorta,
  numeroCorto,
  type PedidoImprimible,
} from "@/components/TicketTermico";
import { useToast } from "@/components/Toast";
import { useSesion } from "@/hooks/useSesion";
import { api, mensajeDeError } from "@/lib/cliente-api";
import { formatearMoneda } from "@/lib/moneda";

/*
 * Caja del restobar. Port de src/RegistrarPedido.jsx (1162 líneas).
 *
 * Carrito de items con autocompletado contra el stock de bebidas, tres formas
 * de guardar (cobrado / cobrado e imprimir / pendiente), tabla de los pedidos
 * del día con cobro, reimpresión, edición y baja, y las tres tarjetas de
 * resumen que sólo ve el dueño.
 *
 * ────────── LO QUE CAMBIA RESPECTO DEL ORIGINAL ──────────
 *
 * 1. EL DÍA LO RECORTA EL SERVIDOR. El original llamaba a
 *    `/pedidos-dia?fecha=` con la fecha que calculaba el navegador con
 *    America/Argentina/Buenos_Aires fijo en el código. Acá la zona horaria es
 *    de cada hotel, así que se usa GET /api/pedidos/hoy, que arma el rango del
 *    día con `hoteles.zona_horaria`: misma respuesta, pero "hoy" deja de
 *    depender del reloj de la tablet del mostrador y no hay que esperar a que
 *    llegue la sesión para poder pedir la lista.
 *
 * 2. EL ID ES UN UUID, no un entero. En pantalla se muestran los primeros 8
 *    caracteres (numeroCorto), que es lo que ya imprime el ticket y lo que usa
 *    el backend en sus mensajes.
 *
 * 3. SIN CHEQUEO DE TOKEN ANTES DE COBRAR. El original leía localStorage y
 *    redirigía a mano a "/login" (una ruta que en aquel router no existía: el
 *    usuario caía en una pantalla en blanco). La cookie es httpOnly y el 401 lo
 *    maneja cliente-api, que sí manda a /login.
 *
 * 4. SIN LOS setTimeout DE CORTESÍA. El original esperaba 300ms antes de
 *    recargar "para que el backend procese" y 500ms antes de imprimir. Acá cada
 *    request se resuelve dentro de una transacción: cuando responde, ya está
 *    escrito.
 */

/* ─────────── CONTRATOS DE LA API ─────────── */

/** Item tal cual lo devuelve `conItems()` en src/app/api/pedidos/_lib.ts. */
type ItemPedido = { descripcion: string; cantidad: number; precio: number };

/** `PedidoSerializado`: snake_case, `habitacion_id` es el NÚMERO de habitación. */
type PedidoDelDia = {
  id: string;
  items: ItemPedido[];
  monto: number;
  habitacion_id: number | null;
  externo: boolean;
  forma_pago: string | null;
  estado: string;
  pagado_at: string | null;
  fecha: string;
};

/** `StockSerializado` de src/app/api/stock/_lib.ts. */
type ProductoStock = {
  id: string;
  nombre_producto: string;
  cantidad: number;
  cantidad_minima: number;
};

type RespuestaPedidoCreado = {
  mensaje: string;
  id: string;
  estado: string;
  forma_pago: string | null;
  fecha: string;
};

type RespuestaCobro = {
  mensaje: string;
  id: string;
  estado: string;
  forma_pago: string | null;
  pagado_at: string | null;
};

/**
 * Cuerpo de POST/PUT /api/pedidos. `forma_pago` y `estado` son opcionales
 * porque el PUT los conserva cuando no vienen — de eso depende la corrección
 * del bug de "editar un pedido pagado lo despaga" (ver `guardar`).
 */
type CuerpoPedido = {
  items: ItemPedido[];
  habitacion_id: number | null;
  externo: boolean;
  forma_pago?: string | null;
  estado?: "PENDIENTE" | "PAGADO";
};

/* ─────────── ESTADO DEL FORMULARIO ─────────── */

/**
 * Una línea del carrito. `clave` no viaja a la API: es la identidad estable de
 * la fila. El original usaba el índice del array como key de React y como
 * clave de los mapas del autocompletado, así que borrar una línea del medio le
 * dejaba las sugerencias abiertas a la de abajo.
 */
type FilaItem = { clave: string; descripcion: string; cantidad: number; precio: number };

let secuenciaFilas = 0;

function filaVacia(): FilaItem {
  secuenciaFilas += 1;
  return { clave: `fila-${secuenciaFilas}`, descripcion: "", cantidad: 1, precio: 0 };
}

type Formulario = {
  items: FilaItem[];
  habitacion: string;
  externo: boolean;
  formaPago: string;
};

function formularioVacio(): Formulario {
  return { items: [filaVacia()], habitacion: "", externo: false, formaPago: "" };
}

const FORMAS_DE_PAGO = ["efectivo", "tarjeta", "transferencia"] as const;

/** Formas de pago que no se muestran en la tabla aunque estén guardadas. */
const FORMAS_PAGO_INVALIDAS = ["", "pendiente", "null", "undefined"];

const MAXIMO_SUGERENCIAS = 8;

/* ═════════════════ PANTALLA ═════════════════ */

export default function PaginaRegistrarPedido() {
  // useSearchParams obliga a un límite de Suspense: sin esto Next no puede
  // prerenderizar la ruta y el build falla.
  return (
    <Suspense fallback={<EsqueletoPantalla />}>
      <RegistrarPedido />
    </Suspense>
  );
}

function EsqueletoPantalla() {
  return (
    <div className="space-y-8 max-w-7xl mx-auto">
      <div className="bg-white rounded-2xl shadow-lg border border-slate-200 p-6">
        <SkeletonTable filas={5} columnas={7} />
      </div>
    </div>
  );
}

function RegistrarPedido() {
  const router = useRouter();
  const parametros = useSearchParams();
  const toast = useToast();
  const { hotel, esDueño } = useSesion();

  const [form, setForm] = useState<Formulario>(formularioVacio);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  /**
   * El pedido tal como estaba cuando se cargó para editar. Se guarda entero (y
   * no sólo el id) porque puede venir de otro día vía `?editar=`, y entonces no
   * está en la lista del día para consultarle el estado ni la fecha.
   */
  const [pedidoEnEdicion, setPedidoEnEdicion] = useState<PedidoDelDia | null>(null);
  const [mostrarFormulario, setMostrarFormulario] = useState(true);

  const [pedidos, setPedidos] = useState<PedidoDelDia[]>([]);
  const [cargandoPedidos, setCargandoPedidos] = useState(true);
  const [errorPedidos, setErrorPedidos] = useState<string | null>(null);
  const [primeraCargaHecha, setPrimeraCargaHecha] = useState(false);

  // El original tenía un único `cargando` para la lista y para el guardado, así
  // que registrar un pedido reemplazaba la tabla por el spinner de carga.
  const [guardando, setGuardando] = useState(false);

  const [pedidoAEliminar, setPedidoAEliminar] = useState<PedidoDelDia | null>(null);
  const [pedidoACobrar, setPedidoACobrar] = useState<PedidoDelDia | null>(null);
  const [formaPagoCobro, setFormaPagoCobro] = useState<string>("efectivo");
  const [cobrando, setCobrando] = useState(false);

  const [pedidoAImprimir, setPedidoAImprimir] = useState<PedidoImprimible | null>(null);
  const [pedidoPendienteImpresion, setPedidoPendienteImpresion] =
    useState<PedidoImprimible | null>(null);

  const [productosStock, setProductosStock] = useState<ProductoStock[]>([]);
  const [errorStock, setErrorStock] = useState<string | null>(null);
  const [sugerenciasAbiertas, setSugerenciasAbiertas] = useState<Record<string, boolean>>({});
  const [sugerencias, setSugerencias] = useState<Record<string, ProductoStock[]>>({});
  const [indiceSeleccionado, setIndiceSeleccionado] = useState<Record<string, number>>({});

  useTituloPanel(editandoId ? "Editar Pedido" : "Registrar Pedido");

  const moneda = hotel?.moneda ?? "ARS";
  const zona = hotel?.zonaHoraria ?? "America/Argentina/Buenos_Aires";
  const dinero = useCallback(
    (valor: number | string | null | undefined) => formatearMoneda(valor, moneda),
    [moneda],
  );

  /* ─────────── CARGA ─────────── */

  const cargarPedidos = useCallback(async () => {
    setCargandoPedidos(true);
    try {
      const datos = await api.get<PedidoDelDia[]>("/api/pedidos/hoy");
      setPedidos(datos);
      setErrorPedidos(null);
    } catch (e: unknown) {
      // El original tapaba esto con un toast genérico ("Error al cargar pedidos
      // del día") y dejaba la tabla vacía como si no hubiera consumos.
      setErrorPedidos(mensajeDeError(e, "No se pudieron cargar los pedidos del día"));
    } finally {
      setCargandoPedidos(false);
      setPrimeraCargaHecha(true);
    }
  }, []);

  useEffect(() => {
    void cargarPedidos();
  }, [cargarPedidos]);

  useEffect(() => {
    let vivo = true;
    api
      .get<ProductoStock[]>("/api/stock", { categoria: "bebidas" })
      .then((datos) => {
        if (!vivo) return;
        setProductosStock(datos);
        setErrorStock(null);
      })
      .catch((e: unknown) => {
        if (!vivo) return;
        // No bloquea la caja: sin catálogo se escribe la descripción a mano. Pero
        // el original se lo comía con un console.error y nadie entendía por qué
        // el autocompletado había dejado de funcionar.
        setErrorStock(mensajeDeError(e, "No se pudo cargar el catálogo de bebidas"));
      });
    return () => {
      vivo = false;
    };
  }, []);

  /* ─────────── EDICIÓN LLEGANDO DESDE /ver-pedidos ─────────── */

  const cargarParaEditar = useCallback((pedido: PedidoDelDia) => {
    setForm({
      items:
        pedido.items.length > 0
          ? pedido.items.map((item) => ({ ...filaVacia(), ...item }))
          : [filaVacia()],
      habitacion: pedido.habitacion_id != null ? String(pedido.habitacion_id) : "",
      externo: pedido.externo,
      formaPago: pedido.forma_pago ?? "",
    });
    setEditandoId(pedido.id);
    setPedidoEnEdicion(pedido);
    setMostrarFormulario(true);
    setSugerenciasAbiertas({});
    setSugerencias({});
  }, []);

  const idAEditar = parametros.get("editar");
  const edicionResuelta = useRef<string | null>(null);

  // El efecto de abajo no puede depender de `pedidos`: cada recarga de la lista
  // lo volvería a disparar y su cleanup abortaría la búsqueda en curso.
  const pedidosRef = useRef<PedidoDelDia[]>([]);
  useEffect(() => {
    pedidosRef.current = pedidos;
  }, [pedidos]);

  /*
   * El original recibía el pedido entero por `location.state` de react-router y
   * después limpiaba el history con replaceState. En App Router no hay state de
   * navegación, así que /ver-pedidos manda sólo el id por query param y acá se
   * busca: primero entre los del día (lo habitual) y, si es de otra fecha, en
   * el histórico completo.
   */
  useEffect(() => {
    if (!idAEditar || !primeraCargaHecha) return;
    if (edicionResuelta.current === idAEditar) return;
    edicionResuelta.current = idAEditar;

    let vivo = true;
    (async () => {
      try {
        const delDia = pedidosRef.current.find((p) => p.id === idAEditar);
        const pedido =
          delDia ??
          (await api.get<PedidoDelDia[]>("/api/pedidos")).find((p) => p.id === idAEditar);

        if (!vivo) return;
        if (!pedido) {
          toast.error("No encontramos el pedido que querés editar");
          return;
        }
        cargarParaEditar(pedido);
      } catch (e: unknown) {
        if (vivo) toast.error(mensajeDeError(e, "No se pudo abrir el pedido para editar"));
      } finally {
        // Que el pedido no se recargue si la persona vuelve con el botón atrás.
        if (vivo) router.replace("/registrar-pedido", { scroll: false });
      }
    })();

    return () => {
      vivo = false;
    };
  }, [idAEditar, primeraCargaHecha, cargarParaEditar, router, toast]);

  /* ─────────── CARRITO ─────────── */

  const total = form.items.reduce((suma, item) => suma + item.cantidad * item.precio, 0);

  const cambiarItem = (clave: string, campo: keyof ItemPedido, valor: string) => {
    setForm((previo) => ({
      ...previo,
      items: previo.items.map((item) => {
        if (item.clave !== clave) return item;
        if (campo === "descripcion") return { ...item, descripcion: valor };
        const numero = Number(valor);
        if (campo === "cantidad") {
          // La API exige un entero positivo. El original usaba parseFloat y
          // dejaba mandar "2,5 hamburguesas", que hoy vuelve como un 422.
          return { ...item, cantidad: Number.isFinite(numero) ? Math.trunc(numero) : 0 };
        }
        return { ...item, precio: Number.isFinite(numero) ? numero : 0 };
      }),
    }));

    if (campo === "descripcion") filtrarSugerencias(clave, valor);
  };

  const agregarItem = () => {
    setForm((previo) => ({ ...previo, items: [...previo.items, filaVacia()] }));
  };

  const eliminarItem = (clave: string) => {
    setForm((previo) =>
      previo.items.length > 1
        ? { ...previo, items: previo.items.filter((item) => item.clave !== clave) }
        : previo,
    );
    setSugerenciasAbiertas((previo) => ({ ...previo, [clave]: false }));
  };

  /* ─────────── AUTOCOMPLETADO DE BEBIDAS ─────────── */

  // Un timer por cierre pendiente (no uno global): dos filas que pierden el foco
  // seguidas tienen que cerrarse las dos.
  const temporizadoresBlur = useRef<number[]>([]);
  useEffect(
    () => () => {
      for (const id of temporizadoresBlur.current) window.clearTimeout(id);
      temporizadoresBlur.current = [];
    },
    [],
  );

  function filtrarSugerencias(clave: string, texto: string) {
    const buscado = texto.trim().toLowerCase();
    if (!buscado) {
      setSugerencias((previo) => ({ ...previo, [clave]: [] }));
      setSugerenciasAbiertas((previo) => ({ ...previo, [clave]: false }));
      return;
    }

    const encontrados = productosStock
      .filter((producto) => producto.nombre_producto.toLowerCase().includes(buscado))
      .slice(0, MAXIMO_SUGERENCIAS);

    setSugerencias((previo) => ({ ...previo, [clave]: encontrados }));
    setSugerenciasAbiertas((previo) => ({ ...previo, [clave]: encontrados.length > 0 }));
    setIndiceSeleccionado((previo) => ({ ...previo, [clave]: -1 }));
  }

  /** Sólo completa la descripción: ni trae el precio ni valida stock, igual que el original. */
  const elegirProducto = (clave: string, producto: ProductoStock) => {
    setForm((previo) => ({
      ...previo,
      items: previo.items.map((item) =>
        item.clave === clave ? { ...item, descripcion: producto.nombre_producto } : item,
      ),
    }));
    setSugerenciasAbiertas((previo) => ({ ...previo, [clave]: false }));
    setSugerencias((previo) => ({ ...previo, [clave]: [] }));
  };

  const teclearEnDescripcion = (evento: EventoTeclado<HTMLInputElement>, clave: string) => {
    const lista = sugerencias[clave] ?? [];
    // `?? -1` y no `|| -1`: con el original, el índice 0 se leía como -1, así que
    // la primera sugerencia no se podía elegir con Enter ni se podía bajar de ahí.
    const actual = indiceSeleccionado[clave] ?? -1;

    if (evento.key === "ArrowDown") {
      evento.preventDefault();
      setIndiceSeleccionado((previo) => ({
        ...previo,
        [clave]: actual < lista.length - 1 ? actual + 1 : actual,
      }));
    } else if (evento.key === "ArrowUp") {
      evento.preventDefault();
      setIndiceSeleccionado((previo) => ({ ...previo, [clave]: actual > 0 ? actual - 1 : -1 }));
    } else if (evento.key === "Enter" && actual >= 0 && lista[actual]) {
      evento.preventDefault();
      elegirProducto(clave, lista[actual]);
    } else if (evento.key === "Escape") {
      setSugerenciasAbiertas((previo) => ({ ...previo, [clave]: false }));
    }
  };

  /* ─────────── GUARDAR ─────────── */

  const limpiarFormulario = () => {
    setForm(formularioVacio());
    setEditandoId(null);
    setPedidoEnEdicion(null);
    setSugerenciasAbiertas({});
    setSugerencias({});
  };

  const cancelarEdicion = () => {
    limpiarFormulario();
    setMostrarFormulario(false);
  };

  const guardar = async (imprimirDespues: boolean, guardarPendiente: boolean) => {
    const items = form.items.map((item) => ({
      descripcion: item.descripcion.trim(),
      cantidad: item.cantidad,
      precio: item.precio,
    }));

    if (items.some((item) => item.descripcion === "")) {
      toast.error("Todos los items deben tener una descripción");
      return;
    }
    if (items.some((item) => !Number.isInteger(item.cantidad) || item.cantidad < 1)) {
      toast.error("La cantidad de cada item tiene que ser un número entero mayor a cero");
      return;
    }
    if (items.some((item) => item.precio < 0)) {
      toast.error("El precio no puede ser negativo");
      return;
    }
    if (total <= 0) {
      toast.error("El total debe ser mayor a cero");
      return;
    }

    const habitacion = form.habitacion.trim();
    const numeroHabitacion = habitacion === "" ? null : Number(habitacion);
    if (numeroHabitacion !== null && (!Number.isInteger(numeroHabitacion) || numeroHabitacion <= 0)) {
      toast.error("El número de habitación tiene que ser un entero positivo");
      return;
    }

    const formaPago = form.formaPago.toLowerCase().trim();
    const esPendiente = guardarPendiente || formaPago === "pendiente" || formaPago === "";

    if (!esPendiente && !form.formaPago) {
      toast.error("Debes seleccionar una forma de pago");
      return;
    }

    const cuerpo: CuerpoPedido = {
      items,
      habitacion_id: numeroHabitacion,
      externo: form.externo,
    };

    /*
     * Al editar, "sin forma de pago elegida" NO significa "despagalo".
     *
     * El original recalculaba el estado desde el formulario en cada edición, así
     * que tocar un item de un pedido ya cobrado lo devolvía a PENDIENTE en el
     * backend y la plata desaparecía del cierre del día. El PUT del destino
     * conserva estado y forma de pago cuando no vienen en el body, así que sólo
     * se mandan cuando la persona los eligió de verdad.
     */
    const conservarCobro =
      editandoId !== null &&
      pedidoEnEdicion?.estado.toUpperCase() === "PAGADO" &&
      esPendiente &&
      !guardarPendiente &&
      formaPago === "";

    if (!conservarCobro) {
      cuerpo.forma_pago = esPendiente ? null : form.formaPago;
      cuerpo.estado = esPendiente ? "PENDIENTE" : "PAGADO";
    }

    setGuardando(true);
    try {
      let paraImprimir: PedidoImprimible;

      if (editandoId) {
        await api.put<{ mensaje: string }>(`/api/pedidos/${editandoId}`, cuerpo);
        toast.success("Pedido actualizado correctamente");

        paraImprimir = {
          id: editandoId,
          items,
          monto: total,
          habitacion_id: numeroHabitacion,
          externo: form.externo,
          forma_pago: conservarCobro
            ? (pedidoEnEdicion?.forma_pago ?? null)
            : (cuerpo.forma_pago ?? null),
          // La fecha del pedido no la cambia el PUT: se conserva la original.
          fecha: pedidoEnEdicion?.fecha ?? new Date().toISOString(),
        };
      } else {
        const creado = await api.post<RespuestaPedidoCreado>("/api/pedidos", cuerpo);
        toast.success(
          guardarPendiente ? "Pedido guardado como pendiente" : "Pedido registrado correctamente",
        );

        paraImprimir = {
          id: creado.id,
          items,
          monto: total,
          habitacion_id: numeroHabitacion,
          externo: form.externo,
          forma_pago: creado.forma_pago,
          fecha: creado.fecha,
        };
      }

      limpiarFormulario();
      setMostrarFormulario(false);
      await cargarPedidos();

      if (imprimirDespues) abrirImpresion(paraImprimir);
    } catch (e: unknown) {
      toast.error(mensajeDeError(e, "No se pudo guardar el pedido"));
    } finally {
      setGuardando(false);
    }
  };

  /* ─────────── COBRO ─────────── */

  const abrirCobro = (pedido: PedidoDelDia) => {
    setPedidoACobrar(pedido);
    setFormaPagoCobro("efectivo");
  };

  const confirmarCobro = async () => {
    if (!pedidoACobrar) return;

    setCobrando(true);
    try {
      const respuesta = await api.patch<RespuestaCobro>(
        `/api/pedidos/${pedidoACobrar.id}/pagar`,
        { forma_pago: formaPagoCobro },
      );
      toast.success(`Pedido #${numeroCorto(pedidoACobrar.id)} cobrado (${formaPagoCobro})`);

      // Actualización optimista: la fila queda en PAGADO aunque la recarga falle.
      setPedidos((previo) =>
        previo.map((p) =>
          p.id === pedidoACobrar.id
            ? {
                ...p,
                estado: respuesta.estado,
                forma_pago: respuesta.forma_pago,
                pagado_at: respuesta.pagado_at ?? p.pagado_at,
              }
            : p,
        ),
      );

      setPedidoACobrar(null);
      await cargarPedidos();
    } catch (e: unknown) {
      toast.error(mensajeDeError(e, "No se pudo cobrar el pedido"));
    } finally {
      setCobrando(false);
    }
  };

  /* ─────────── BAJA ─────────── */

  const borrarPedido = async () => {
    if (!pedidoAEliminar) return;
    // El error se propaga a propósito: ConfirmModal espera la promesa, deja el
    // diálogo abierto y muestra el mensaje real de la API.
    await api.delete<{ mensaje: string }>(`/api/pedidos/${pedidoAEliminar.id}`);
    toast.success("Pedido eliminado correctamente");
    // Editar un pedido que ya no existe terminaría en un 404 al guardar.
    if (editandoId === pedidoAEliminar.id) limpiarFormulario();
    await cargarPedidos();
    // El cierre lo hace ConfirmModal cuando esta promesa resuelve.
  };

  /* ─────────── IMPRESIÓN ─────────── */

  const abrirImpresion = (pedido: PedidoImprimible) => {
    setPedidoPendienteImpresion(pedido);
  };

  const confirmarImpresion = () => {
    setPedidoAImprimir(pedidoPendienteImpresion);
    setPedidoPendienteImpresion(null);
  };

  /** Vista previa del carrito sin tocar la API. */
  const imprimirDesdeFormulario = () => {
    const items = form.items
      .filter((item) => item.descripcion.trim() !== "")
      .map((item) => ({
        descripcion: item.descripcion.trim(),
        cantidad: item.cantidad,
        precio: item.precio,
      }));

    if (items.length === 0) {
      toast.error("Debes agregar al menos un item para imprimir");
      return;
    }
    if (total <= 0) {
      toast.error("El total debe ser mayor a cero para imprimir");
      return;
    }

    abrirImpresion({
      id: editandoId ?? "TEMP",
      items,
      monto: total,
      habitacion_id: form.habitacion.trim() === "" ? null : Number(form.habitacion),
      externo: form.externo,
      forma_pago: form.formaPago || "PENDIENTE",
      fecha: new Date().toISOString(),
    });
  };

  /* ─────────── MÉTRICAS DEL DÍA (SÓLO DUEÑO) ─────────── */

  const ingresosDelDia = pedidos.reduce((suma, pedido) => suma + pedido.monto, 0);
  const pedidosExternos = pedidos.filter((pedido) => pedido.externo).length;

  /* ═════════════════ RENDER ═════════════════ */

  return (
    <div className="space-y-8 max-w-7xl mx-auto">
      <AccionesTopbar>
        <button
          type="button"
          onClick={() => setMostrarFormulario((visible) => !visible)}
          className="flex items-center gap-2 px-3 py-2 bg-primary-container hover:bg-primary text-white rounded-xl font-semibold text-sm transition-colors"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            {mostrarFormulario ? "close" : "add"}
          </span>
          {mostrarFormulario ? "Cancelar" : "Nuevo Pedido"}
        </button>
      </AccionesTopbar>

      {/* ─── Formulario ─── */}
      {mostrarFormulario && (
        <div className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
          {editandoId && (
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 mb-6">
              <div className="flex items-center gap-2 text-blue-700">
                <Edit3 className="w-5 h-5" aria-hidden="true" />
                <span className="font-medium">Editando pedido #{numeroCorto(editandoId)}</span>
              </div>
            </div>
          )}

          <div className="mb-8">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-800">Items del Pedido</h3>
              <button
                type="button"
                onClick={agregarItem}
                className="flex items-center gap-2 px-4 py-2 bg-green-500 hover:bg-green-600 text-white rounded-lg transition-colors duration-200"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Agregar Item
              </button>
            </div>

            <div className="space-y-4">
              {form.items.map((item) => {
                const lista = sugerencias[item.clave] ?? [];
                const abierto = Boolean(sugerenciasAbiertas[item.clave]) && lista.length > 0;
                const resaltado = indiceSeleccionado[item.clave] ?? -1;

                return (
                  <div
                    key={item.clave}
                    className="bg-slate-50 rounded-xl p-4 border border-slate-200"
                  >
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                      <div className="md:col-span-5 relative">
                        <label
                          htmlFor={`descripcion-${item.clave}`}
                          className="block text-sm font-medium text-slate-700 mb-1"
                        >
                          Descripción *
                          {productosStock.length > 0 && (
                            <span className="text-xs text-slate-500 ml-2 font-normal">
                              (autocompletado desde stock)
                            </span>
                          )}
                        </label>
                        <div className="relative">
                          <input
                            id={`descripcion-${item.clave}`}
                            type="text"
                            placeholder="Ej: Hamburguesa completa o buscar bebida..."
                            value={item.descripcion}
                            onChange={(e) => cambiarItem(item.clave, "descripcion", e.target.value)}
                            onKeyDown={(e) => teclearEnDescripcion(e, item.clave)}
                            onFocus={() => {
                              if (item.descripcion) filtrarSugerencias(item.clave, item.descripcion);
                            }}
                            onBlur={() => {
                              // Demora para que el click en una sugerencia llegue
                              // antes de que el dropdown se desmonte.
                              const id = window.setTimeout(() => {
                                setSugerenciasAbiertas((previo) => ({
                                  ...previo,
                                  [item.clave]: false,
                                }));
                                temporizadoresBlur.current =
                                  temporizadoresBlur.current.filter((t) => t !== id);
                              }, 200);
                              temporizadoresBlur.current.push(id);
                            }}
                            role="combobox"
                            aria-expanded={abierto}
                            aria-autocomplete="list"
                            // Sólo cuando la lista existe: apuntar a un id que no
                            // está en el DOM confunde a los lectores de pantalla.
                            aria-controls={abierto ? `sugerencias-${item.clave}` : undefined}
                            className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent placeholder-slate-400"
                          />

                          {abierto && (
                            <div
                              id={`sugerencias-${item.clave}`}
                              role="listbox"
                              className="absolute z-50 w-full mt-1 bg-white border border-slate-300 rounded-lg shadow-lg max-h-60 overflow-auto"
                            >
                              {lista.map((producto, posicion) => (
                                <div
                                  key={producto.id}
                                  role="option"
                                  aria-selected={resaltado === posicion}
                                  onMouseDown={() => elegirProducto(item.clave, producto)}
                                  className={`px-4 py-2 cursor-pointer hover:bg-purple-50 transition-colors ${
                                    resaltado === posicion ? "bg-purple-100" : ""
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-medium text-slate-800">
                                      {producto.nombre_producto}
                                    </span>
                                    <span
                                      className={`text-xs px-2 py-1 rounded-full whitespace-nowrap ${
                                        producto.cantidad > 10
                                          ? "bg-green-100 text-green-700"
                                          : producto.cantidad > 0
                                            ? "bg-yellow-100 text-yellow-700"
                                            : "bg-red-100 text-red-700"
                                      }`}
                                    >
                                      Stock: {producto.cantidad}
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="md:col-span-2">
                        <label
                          htmlFor={`cantidad-${item.clave}`}
                          className="block text-sm font-medium text-slate-700 mb-1"
                        >
                          Cantidad
                        </label>
                        <input
                          id={`cantidad-${item.clave}`}
                          type="number"
                          min="1"
                          step="1"
                          value={item.cantidad}
                          onChange={(e) => cambiarItem(item.clave, "cantidad", e.target.value)}
                          className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent"
                        />
                      </div>

                      <div className="md:col-span-2">
                        <label
                          htmlFor={`precio-${item.clave}`}
                          className="block text-sm font-medium text-slate-700 mb-1"
                        >
                          Precio c/u
                        </label>
                        <input
                          id={`precio-${item.clave}`}
                          type="number"
                          min="0"
                          step="0.01"
                          value={item.precio}
                          onChange={(e) => cambiarItem(item.clave, "precio", e.target.value)}
                          className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent"
                        />
                      </div>

                      <div className="md:col-span-2">
                        <span className="block text-sm font-medium text-slate-700 mb-1">
                          Subtotal
                        </span>
                        <div className="bg-green-50 border border-green-200 rounded-lg px-3 py-2 text-green-700 font-semibold">
                          {dinero(item.cantidad * item.precio)}
                        </div>
                      </div>

                      <div className="md:col-span-1 flex justify-center">
                        {form.items.length > 1 && (
                          <button
                            type="button"
                            onClick={() => eliminarItem(item.clave)}
                            className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors duration-200"
                            title="Eliminar item"
                            aria-label="Eliminar item"
                          >
                            <Minus className="w-4 h-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {errorStock && (
              <p className="mt-3 text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                Autocompletado no disponible: {errorStock}. Podés escribir la descripción a mano.
              </p>
            )}

            <div className="mt-6 bg-purple-50 border border-purple-200 rounded-xl p-4">
              <div className="flex justify-between items-center gap-4">
                <span className="text-lg font-semibold text-purple-800">Total del Pedido:</span>
                <span className="text-2xl font-bold text-purple-700">{dinero(total)}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
            <div>
              <label htmlFor="habitacion" className="block text-sm font-medium text-slate-700 mb-2">
                Habitación (opcional)
              </label>
              <div className="relative">
                <Home
                  className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="habitacion"
                  type="number"
                  min="1"
                  step="1"
                  placeholder="Número de habitación"
                  value={form.habitacion}
                  onChange={(e) => setForm({ ...form, habitacion: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-12 pr-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent placeholder-slate-400"
                />
              </div>
            </div>

            <div>
              <label htmlFor="forma-pago" className="block text-sm font-medium text-slate-700 mb-2">
                Forma de pago
              </label>
              <select
                id="forma-pago"
                value={form.formaPago}
                onChange={(e) => setForm({ ...form, formaPago: e.target.value })}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent"
              >
                <option value="">Seleccionar forma de pago</option>
                {FORMAS_DE_PAGO.map((forma) => (
                  <option key={forma} value={forma}>
                    {forma.charAt(0).toUpperCase() + forma.slice(1)}
                  </option>
                ))}
                <option value="pendiente">Pendiente</option>
              </select>
            </div>

            <div className="flex items-center">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.externo}
                  onChange={(e) => setForm({ ...form, externo: e.target.checked })}
                  className="w-5 h-5 text-purple-600 bg-slate-50 border-slate-300 rounded focus:ring-purple-500 focus:ring-2"
                />
                <span className="flex items-center gap-2">
                  <ExternalLink className="w-5 h-5 text-slate-600" aria-hidden="true" />
                  <span className="text-sm font-medium text-slate-700">Pedido Externo</span>
                </span>
              </label>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void guardar(false, false)}
              disabled={guardando || total <= 0}
              className="flex items-center justify-center gap-2 bg-purple-600 hover:bg-purple-700 text-white px-6 py-3 rounded-xl font-medium transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl"
            >
              {guardando ? (
                <LoaderCircle className="w-5 h-5 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="w-5 h-5" aria-hidden="true" />
              )}
              {editandoId ? "Actualizar Pedido" : "Registrar Pedido"}
            </button>

            {!editandoId && (
              <>
                <button
                  type="button"
                  onClick={() => void guardar(true, false)}
                  disabled={guardando || total <= 0}
                  className="flex items-center justify-center gap-2 bg-green-600 hover:bg-green-700 text-white px-6 py-3 rounded-xl font-medium transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl"
                >
                  {guardando ? (
                    <LoaderCircle className="w-5 h-5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Printer className="w-5 h-5" aria-hidden="true" />
                  )}
                  Registrar e Imprimir
                </button>

                <button
                  type="button"
                  onClick={() => void guardar(false, true)}
                  disabled={guardando || total <= 0}
                  className="flex items-center justify-center gap-2 bg-amber-600 hover:bg-amber-700 text-white px-6 py-3 rounded-xl font-medium transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl"
                  title="Guarda el pedido sin cobrar (queda pendiente)"
                >
                  <Clock className="w-5 h-5" aria-hidden="true" />
                  Guardar Pendiente
                </button>
              </>
            )}

            <button
              type="button"
              onClick={imprimirDesdeFormulario}
              disabled={guardando || total <= 0}
              className="flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-xl font-medium transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl"
              title="Imprimir ticket sin registrar (vista previa)"
            >
              <Printer className="w-5 h-5" aria-hidden="true" />
              Vista Previa / Imprimir
            </button>

            <button
              type="button"
              onClick={cancelarEdicion}
              className="flex items-center justify-center gap-2 bg-slate-200 hover:bg-slate-300 text-slate-700 px-6 py-3 rounded-xl font-medium transition-all duration-200"
            >
              <XCircle className="w-5 h-5" aria-hidden="true" />
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* ─── Resumen del día (sólo dueño) ─── */}
      {esDueño && (
        <div className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-gradient-to-r from-purple-50 to-purple-100 p-4 rounded-xl">
              <div className="flex items-center gap-3">
                <Coffee className="w-8 h-8 text-purple-600" aria-hidden="true" />
                <div>
                  <p className="text-sm text-purple-600 font-medium">Total Pedidos</p>
                  <p className="text-2xl font-bold text-purple-700">{pedidos.length}</p>
                </div>
              </div>
            </div>

            <div className="bg-gradient-to-r from-green-50 to-green-100 p-4 rounded-xl">
              <div className="flex items-center gap-3">
                <TrendingUp className="w-8 h-8 text-green-600" aria-hidden="true" />
                <div>
                  <p className="text-sm text-green-600 font-medium">Total Ingresos</p>
                  <p className="text-2xl font-bold text-green-700">{dinero(ingresosDelDia)}</p>
                </div>
              </div>
            </div>

            <div className="bg-gradient-to-r from-blue-50 to-blue-100 p-4 rounded-xl">
              <div className="flex items-center gap-3">
                <BarChart3 className="w-8 h-8 text-blue-600" aria-hidden="true" />
                <div>
                  <p className="text-sm text-blue-600 font-medium">Pedidos Externos</p>
                  <p className="text-2xl font-bold text-blue-700">{pedidosExternos}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ─── Pedidos del día ─── */}
      <div className="bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden">
        <div className="p-6 border-b border-slate-200">
          <h3 className="text-xl font-semibold text-slate-800 flex items-center gap-2">
            <Coffee className="w-6 h-6 text-purple-600" aria-hidden="true" />
            {esDueño ? "Pedidos del Día" : "Pedidos Registrados Hoy"} ({pedidos.length})
          </h3>
          {!esDueño && hotel && (
            <p className="text-sm text-slate-600 mt-1">
              Pedidos registrados el {fechaCorta(new Date(), hotel.zonaHoraria)}
            </p>
          )}
        </div>

        {cargandoPedidos && pedidos.length === 0 ? (
          <div className="p-6">
            <SkeletonTable filas={5} columnas={8} />
          </div>
        ) : errorPedidos && pedidos.length === 0 ? (
          <div className="p-8 text-center">
            <AlertCircle className="w-10 h-10 text-red-500 mx-auto mb-3" aria-hidden="true" />
            <p className="text-red-700 font-medium">{errorPedidos}</p>
            <button
              type="button"
              onClick={() => void cargarPedidos()}
              className="mt-4 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-medium transition-colors"
            >
              Reintentar
            </button>
          </div>
        ) : pedidos.length === 0 ? (
          <EstadoVacio
            icono={Coffee}
            titulo="No hay pedidos registrados hoy"
            descripcion="Cargá el primer consumo del restobar con el botón Nuevo Pedido."
            accion={
              mostrarFormulario
                ? undefined
                : { etiqueta: "Nuevo Pedido", alHacerClick: () => setMostrarFormulario(true) }
            }
          />
        ) : (
          <>
            {errorPedidos && (
              <p className="m-6 mb-0 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {errorPedidos}
              </p>
            )}
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">Items</th>
                    <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">Total</th>
                    <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                      Habitación
                    </th>
                    <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                      Forma de Pago
                    </th>
                    <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                      Estado
                    </th>
                    <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">Tipo</th>
                    <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                      {esDueño ? "Fecha" : "Hora"}
                    </th>
                    <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                      Acciones
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {pedidos.map((pedido) => {
                    const estado = pedido.estado.toUpperCase();
                    const formaPago = (pedido.forma_pago ?? "").trim().toLowerCase();
                    const muestraFormaPago =
                      estado === "PAGADO" && formaPago !== "" &&
                      !FORMAS_PAGO_INVALIDAS.includes(formaPago);

                    return (
                      <tr
                        key={pedido.id}
                        className="hover:bg-slate-50 transition-colors duration-200"
                      >
                        <td className="px-6 py-4">
                          <div className="space-y-1">
                            {pedido.items.map((item, indice) => (
                              <div key={`${pedido.id}-${indice}`} className="text-sm">
                                <span className="font-medium text-slate-900">
                                  {item.cantidad}x {item.descripcion}
                                </span>
                                <span className="text-slate-500 ml-2">
                                  ({dinero(item.precio)} c/u)
                                </span>
                              </div>
                            ))}
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <span className="text-lg font-bold text-green-600">
                            {dinero(pedido.monto)}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          {pedido.habitacion_id ? (
                            <div className="flex items-center gap-1 text-sm text-slate-600">
                              <Home className="w-4 h-4" aria-hidden="true" />
                              {pedido.habitacion_id}
                            </div>
                          ) : (
                            <span className="text-sm text-slate-400">-</span>
                          )}
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-2">
                            {muestraFormaPago ? (
                              <>
                                <IconoFormaPago formaPago={formaPago} />
                                <span className="text-sm text-slate-700 capitalize">
                                  {pedido.forma_pago}
                                </span>
                              </>
                            ) : (
                              <span className="text-sm text-slate-400 italic">-</span>
                            )}
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <BadgeEstado estado={estado} />
                        </td>
                        <td className="px-6 py-4">
                          {pedido.externo ? (
                            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-blue-100 text-blue-700">
                              <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              Externo
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-purple-100 text-purple-700">
                              <Home className="w-3 h-3" aria-hidden="true" />
                              Interno
                            </span>
                          )}
                        </td>
                        <td className="px-6 py-4">
                          {esDueño ? (
                            <div>
                              <span className="text-sm text-slate-700">
                                {fechaCorta(pedido.fecha, zona)}
                              </span>
                              <div className="text-xs text-slate-500 mt-1">
                                {horaCorta(pedido.fecha, zona)}
                              </div>
                            </div>
                          ) : (
                            <span className="text-sm text-slate-600">
                              {horaCorta(pedido.fecha, zona)}
                            </span>
                          )}
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-2">
                            {estado !== "PAGADO" && estado !== "CANCELADO" && (
                              <button
                                type="button"
                                onClick={() => abrirCobro(pedido)}
                                className="p-2 text-amber-700 hover:bg-amber-50 rounded-lg transition-colors duration-200"
                                title="Cobrar pedido"
                                aria-label="Cobrar pedido"
                              >
                                <DollarSign className="w-4 h-4" aria-hidden="true" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => abrirImpresion(pedido)}
                              className="p-2 text-green-600 hover:bg-green-50 rounded-lg transition-colors duration-200"
                              title="Imprimir ticket"
                              aria-label="Imprimir ticket"
                            >
                              <Printer className="w-4 h-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                cargarParaEditar(pedido);
                                // El formulario está arriba de la tabla: sin esto,
                                // tocar Editar con la página scrolleada no muestra
                                // ningún cambio.
                                window.scrollTo({ top: 0, behavior: "smooth" });
                              }}
                              className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors duration-200"
                              title="Editar pedido"
                              aria-label="Editar pedido"
                            >
                              <Edit3 className="w-4 h-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setPedidoAEliminar(pedido)}
                              className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors duration-200"
                              title="Eliminar pedido"
                              aria-label="Eliminar pedido"
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* ─── Confirmación de baja ─── */}
      <ConfirmModal
        abierto={pedidoAEliminar !== null}
        alCerrar={() => setPedidoAEliminar(null)}
        alConfirmar={borrarPedido}
        titulo="Eliminar Pedido"
        mensaje="¿Estás seguro de que deseas eliminar este pedido? Esta acción no se puede deshacer. El stock descontado vuelve al inventario."
        textoConfirmar="Eliminar"
        textoCancelar="Cancelar"
        tipo="peligro"
      />

      {/* ─── Cobro ─── */}
      <Modal
        abierto={pedidoACobrar !== null}
        alCerrar={() => {
          if (!cobrando) setPedidoACobrar(null);
        }}
        titulo={pedidoACobrar ? `Cobrar pedido #${numeroCorto(pedidoACobrar.id)}` : "Cobrar pedido"}
        tamaño="sm"
      >
        <p className="text-slate-600 mb-4">
          Total:{" "}
          <span className="font-semibold text-green-700">{dinero(pedidoACobrar?.monto ?? 0)}</span>
        </p>
        <label htmlFor="forma-pago-cobro" className="block text-sm font-medium text-slate-700 mb-2">
          Forma de pago
        </label>
        <select
          id="forma-pago-cobro"
          value={formaPagoCobro}
          onChange={(e) => setFormaPagoCobro(e.target.value)}
          className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent mb-5"
        >
          {FORMAS_DE_PAGO.map((forma) => (
            <option key={forma} value={forma}>
              {forma.charAt(0).toUpperCase() + forma.slice(1)}
            </option>
          ))}
        </select>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => void confirmarCobro()}
            disabled={cobrando}
            className="flex-1 flex items-center justify-center gap-2 bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg font-medium transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {cobrando && <LoaderCircle className="w-4 h-4 animate-spin" aria-hidden="true" />}
            Confirmar cobro
          </button>
          <button
            type="button"
            onClick={() => setPedidoACobrar(null)}
            disabled={cobrando}
            className="flex-1 bg-slate-200 hover:bg-slate-300 text-slate-700 px-4 py-2 rounded-lg font-medium transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
          >
            Cancelar
          </button>
        </div>
      </Modal>

      {/*
        Instrucciones de impresión. Se conserva del original porque la recepción
        está entrenada con estos pasos y el diálogo del navegador sigue
        ofreciendo "Guardar como PDF" por defecto. Lo único que cambia es la
        presentación: los emoji de cartel del original pasan a ser iconos de
        lucide y color, que es lo que usa el resto de la aplicación.
      */}
      <Modal
        abierto={pedidoPendienteImpresion !== null}
        alCerrar={() => setPedidoPendienteImpresion(null)}
        titulo="Instrucciones de Impresión"
        tamaño="sm"
      >
        <div className="space-y-3 text-slate-700 mb-6">
          <p className="font-semibold text-red-600 text-lg flex items-center gap-2">
            <AlertCircle className="w-5 h-5" aria-hidden="true" />
            PASOS IMPORTANTES
          </p>
          <div className="bg-yellow-50 border-2 border-yellow-400 rounded-lg p-4">
            <p className="font-bold text-yellow-800 mb-2">
              ATENCIÓN: el diálogo va a mostrar &quot;Guardar como PDF&quot; por defecto
            </p>
            <p className="text-yellow-700">Cambialo antes de tocar cualquier botón.</p>
          </div>
          <ol className="list-decimal list-inside space-y-3 ml-2 text-base">
            <li className="font-semibold">
              Buscá el desplegable <span className="bg-blue-100 px-2 py-1 rounded">Impresora</span>{" "}
              arriba a la izquierda del diálogo
            </li>
            <li className="font-semibold">
              Abrilo y elegí tu{" "}
              <span className="bg-green-100 px-2 py-1 rounded">
                impresora térmica (GADNIC TP-450S)
              </span>
            </li>
            <li className="font-semibold text-red-600">
              NO dejes seleccionado &quot;Guardar como PDF&quot;
            </li>
            <li className="font-semibold">
              Con la impresora ya elegida, tocá{" "}
              <span className="bg-purple-100 px-2 py-1 rounded">Imprimir</span> (no
              &quot;Guardar&quot;)
            </li>
          </ol>
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
            <p className="text-sm text-blue-700">
              <strong>Tip:</strong> si no ves tu impresora en la lista, fijate que esté encendida,
              conectada por USB y configurada en Windows.
            </p>
          </div>
          <div className="bg-green-50 border border-green-200 rounded-lg p-3">
            <p className="text-sm text-green-700">
              <strong>Solución rápida:</strong> dejá la térmica como impresora predeterminada de
              Windows y se elige sola.
            </p>
          </div>
        </div>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={confirmarImpresion}
            className="flex-1 bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg font-medium transition-colors"
          >
            Entendido, Imprimir
          </button>
          <button
            type="button"
            onClick={() => setPedidoPendienteImpresion(null)}
            className="flex-1 bg-slate-200 hover:bg-slate-300 text-slate-700 px-4 py-2 rounded-lg font-medium transition-colors"
          >
            Cancelar
          </button>
        </div>
      </Modal>

      {/* ─── Ticket térmico ─── */}
      {pedidoAImprimir && (
        <TicketTermico
          pedido={pedidoAImprimir}
          hotel={hotel}
          onClose={() => setPedidoAImprimir(null)}
        />
      )}
    </div>
  );
}

/* ─────────── PIEZAS DE LA TABLA ─────────── */

function IconoFormaPago({ formaPago }: { formaPago: string }) {
  if (formaPago.includes("efectivo")) return <DollarSign className="w-4 h-4" aria-hidden="true" />;
  if (formaPago.includes("tarjeta")) return <CreditCard className="w-4 h-4" aria-hidden="true" />;
  return <Clock className="w-4 h-4" aria-hidden="true" />;
}

/**
 * El original sólo conocía Pagado y Pendiente. El backend del destino tiene
 * además CANCELADO (se llega por PUT desde otra pantalla), y sin esta rama un
 * pedido cancelado se vería como pendiente y con el botón de cobrar habilitado,
 * que responde 409.
 */
function BadgeEstado({ estado }: { estado: string }) {
  if (estado === "PAGADO") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-green-100 text-green-700">
        Pagado
      </span>
    );
  }
  if (estado === "CANCELADO") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-600">
        Cancelado
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-amber-100 text-amber-700">
      Pendiente
    </span>
  );
}
