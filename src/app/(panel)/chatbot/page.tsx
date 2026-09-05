"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import {
  Ban,
  Bot,
  Check,
  CircleAlert,
  CircleCheckBig,
  Copy,
  KeyRound,
  Landmark,
  Link2,
  LoaderCircle,
  Plus,
  Settings,
  Smartphone,
  TriangleAlert,
} from "lucide-react";
import { ConfirmModal } from "@/components/ConfirmModal";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Modal } from "@/components/Modal";
import { SkeletonTable } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";
import { useSesion } from "@/hooks/useSesion";
import { api, mensajeDeError } from "@/lib/cliente-api";

/*
 * Claves de API del chatbot de WhatsApp.
 *
 * Pantalla nueva: en el sistema original no existía nada equivalente porque
 * había un solo hotel y las credenciales del bot estaban escritas en el código.
 * Acá cada hotel emite las suyas, y hasta que esta pantalla existió el chatbot
 * no se podía encender sin que alguien entrara a la base a mano.
 *
 * Quien la lee es un dueño de hotel, no un programador: el texto explica qué
 * hace cada cosa y qué pasa si se equivoca. Los tres endpoints se muestran con
 * la URL completa y botón de copiar porque el paso siguiente —pegarlos en n8n—
 * se hace copiando, no tipeando.
 *
 * Dos cuidados que no se pueden aflojar:
 *   - La clave en claro existe una sola vez, en la respuesta del POST. El modal
 *     que la muestra no se cierra hasta que la persona confirma que la guardó,
 *     porque si se pierde no hay forma de recuperarla: hay que revocar y emitir
 *     otra, y en el medio el bot queda apagado.
 *   - Revocar corta el bot en el acto. El diálogo lo dice con esas palabras.
 */

/* ─────────── tipos ─────────── */

/** Fila de GET /api/claves-api. Nunca trae el hash ni la clave. */
type Clave = {
  id: string;
  nombre: string | null;
  creadaEn: string;
  ultimoUsoEn: string | null;
  revocadaEn: string | null;
};

/** Lo que el bot necesita del hotel, además de la clave, para cerrar reservas. */
type ConfiguracionBot = {
  whatsapp: boolean;
  transferencia: boolean;
};

type RespuestaClaves = {
  claves: Clave[];
  configuracion: ConfiguracionBot;
};

/** Respuesta del POST: la única vez que viaja la clave en claro. */
type ClaveCreada = {
  id: string;
  nombre: string | null;
  clave: string;
};

/* ─────────── constantes ─────────── */

const CLASE_CAMPO =
  "w-full bg-slate-50 border border-slate-300 rounded-xl pl-12 pr-4 py-3 text-slate-700 " +
  "focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent placeholder-slate-400";

const ENDPOINTS: { ruta: string; que: string }[] = [
  {
    ruta: "/api/bot/disponibilidad",
    que: "Fija si hay lugar en las fechas que pide el huésped y con qué precio.",
  },
  {
    ruta: "/api/bot/reservas",
    que: "Crea la reserva cuando el huésped acepta.",
  },
  {
    ruta: "/api/bot/mensaje",
    que: "Lleva la conversación: es el que contesta cada mensaje de WhatsApp.",
  },
];

/* ─────────── helpers ─────────── */

async function copiarAlPortapapeles(texto: string): Promise<boolean> {
  try {
    // En un origen sin HTTPS `navigator.clipboard` no existe: el acceso tira
    // TypeError y cae acá igual que un permiso denegado.
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    return false;
  }
}

function BotonCopiar({
  texto,
  etiqueta,
  className = "",
}: {
  texto: string;
  etiqueta: string;
  className?: string;
}) {
  const toast = useToast();
  const [copiado, setCopiado] = useState(false);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (temporizador.current) clearTimeout(temporizador.current);
    },
    [],
  );

  const copiar = async () => {
    if (!(await copiarAlPortapapeles(texto))) {
      toast.error(
        "No pudimos copiar solos. Seleccioná el texto con el mouse y copialo con Ctrl+C.",
      );
      return;
    }
    setCopiado(true);
    if (temporizador.current) clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => setCopiado(false), 2000);
  };

  return (
    <button
      type="button"
      onClick={() => void copiar()}
      aria-label={etiqueta}
      title={etiqueta}
      className={`inline-flex items-center gap-2 shrink-0 px-3 py-2 rounded-lg text-sm font-medium border transition-colors ${
        copiado
          ? "bg-green-50 border-green-200 text-green-700"
          : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
      } ${className}`}
    >
      {copiado ? (
        <Check className="w-4 h-4" aria-hidden="true" />
      ) : (
        <Copy className="w-4 h-4" aria-hidden="true" />
      )}
      {copiado ? "Copiado" : "Copiar"}
    </button>
  );
}

/** Una línea del checklist de arriba: listo o falta, con qué hacer si falta. */
function ItemEstado({
  ok,
  titulo,
  detalle,
  accion,
}: {
  ok: boolean;
  titulo: string;
  detalle: ReactNode;
  accion?: ReactNode;
}) {
  return (
    <li className="flex items-start gap-3">
      {ok ? (
        <CircleCheckBig
          className="w-5 h-5 text-green-600 shrink-0 mt-0.5"
          aria-hidden="true"
        />
      ) : (
        <CircleAlert
          className="w-5 h-5 text-yellow-600 shrink-0 mt-0.5"
          aria-hidden="true"
        />
      )}
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-800">
          {titulo}
          <span className="sr-only">{ok ? " (listo)" : " (falta)"}</span>
        </p>
        <p className="text-sm text-slate-600">{detalle}</p>
        {!ok && accion && <div className="mt-1">{accion}</div>}
      </div>
    </li>
  );
}

function InsigniaEstado({ revocada }: { revocada: boolean }) {
  return revocada ? (
    <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-full border text-xs font-medium bg-slate-100 text-slate-600 border-slate-200">
      <Ban className="w-3.5 h-3.5" aria-hidden="true" />
      Revocada
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-full border text-xs font-medium bg-green-50 text-green-700 border-green-200">
      <CircleCheckBig className="w-3.5 h-3.5" aria-hidden="true" />
      Activa
    </span>
  );
}

/* ─────────── pantalla ─────────── */

export default function PaginaChatbot() {
  const toast = useToast();
  const { hotel } = useSesion();

  const [claves, setClaves] = useState<Clave[]>([]);
  const [configuracion, setConfiguracion] = useState<ConfiguracionBot>({
    whatsapp: false,
    transferencia: false,
  });
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalNueva, setModalNueva] = useState(false);
  const [nombreNueva, setNombreNueva] = useState("");
  const [generando, setGenerando] = useState(false);

  const [claveCreada, setClaveCreada] = useState<ClaveCreada | null>(null);
  const [guardada, setGuardada] = useState(false);
  const [avisoCierre, setAvisoCierre] = useState(false);

  const [claveARevocar, setClaveARevocar] = useState<Clave | null>(null);

  const montado = useRef(true);

  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  /* ── fechas ── */

  // La zona del hotel; hasta que responde la sesión, la del dispositivo.
  const zona =
    hotel?.zonaHoraria ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

  const formatoFecha = useMemo(
    () =>
      new Intl.DateTimeFormat("es-AR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        timeZone: zona,
      }),
    [zona],
  );

  const formatearFecha = useCallback(
    (iso: string | null): string | null => {
      if (!iso) return null;
      const fecha = new Date(iso);
      return Number.isNaN(fecha.getTime()) ? null : formatoFecha.format(fecha);
    },
    [formatoFecha],
  );

  /* ── URLs ── */

  /*
   * El origen se lee después de montar. En el servidor no existe `window`, y
   * escribirlo directo en el JSX dejaría el HTML del servidor distinto del
   * primer render del navegador (error de hidratación).
   */
  const [origen, setOrigen] = useState("");

  useEffect(() => {
    setOrigen(window.location.origin);
  }, []);

  const urlDe = useCallback((ruta: string) => `${origen}${ruta}`, [origen]);

  /* ── datos ── */

  const cargar = useCallback(async (silencioso = false) => {
    if (!silencioso) setCargando(true);
    setError(null);
    try {
      const datos = await api.get<RespuestaClaves>("/api/claves-api");
      if (!montado.current) return;
      setClaves(datos.claves);
      setConfiguracion(datos.configuracion);
    } catch (e) {
      if (!montado.current) return;
      setClaves([]);
      setError(mensajeDeError(e, "No se pudieron cargar las claves"));
    } finally {
      if (montado.current) setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const activas = useMemo(
    () => claves.filter((c) => c.revocadaEn === null),
    [claves],
  );

  const listoParaEncender =
    activas.length > 0 && configuracion.whatsapp && configuracion.transferencia;

  /* ── alta ── */

  const abrirModalNueva = () => {
    setNombreNueva("");
    setModalNueva(true);
  };

  const cerrarModalNueva = () => {
    if (generando) return;
    setModalNueva(false);
  };

  const generar = async (evento: React.FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (generando) return;

    const nombre = nombreNueva.trim();
    if (nombre.length < 2) {
      toast.error("Poné un nombre para reconocer la clave");
      return;
    }

    setGenerando(true);
    try {
      const creada = await api.post<ClaveCreada>("/api/claves-api", { nombre });
      if (!montado.current) return;
      setModalNueva(false);
      setGuardada(false);
      setAvisoCierre(false);
      setClaveCreada(creada);
      await cargar(true);
    } catch (e) {
      toast.error(mensajeDeError(e, "No se pudo generar la clave"));
    } finally {
      if (montado.current) setGenerando(false);
    }
  };

  /*
   * El modal de la clave nueva no se cierra por accidente: un click afuera y la
   * clave no se ve nunca más. Escape y el fondo pasan por acá igual que el
   * botón, así que el único camino de salida es marcar la casilla.
   */
  const intentarCerrarRevelada = () => {
    if (!guardada) {
      setAvisoCierre(true);
      return;
    }
    setClaveCreada(null);
    setAvisoCierre(false);
  };

  /* ── revocación ── */

  const revocar = async () => {
    if (!claveARevocar) return;

    // Sin try/catch a propósito: ConfirmModal espera esta promesa y deja el
    // diálogo abierto con el mensaje del servidor si algo falla.
    await api.delete(`/api/claves-api/${claveARevocar.id}`);
    toast.success("Clave revocada. El chatbot ya no la acepta.");
    await cargar(true);
  };

  /* ── render ── */

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Estado: las tres cosas que el bot necesita para funcionar */}
      <section className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
        <div className="flex items-center gap-3 mb-4">
          <div className="bg-green-100 p-2.5 rounded-xl">
            <Bot className="w-5 h-5 text-green-600" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-lg font-semibold text-slate-800">
              Estado del chatbot
            </h3>
            <p className="text-sm text-slate-500">
              El bot atiende WhatsApp solo: consulta si hay lugar, cotiza y deja
              la reserva cargada. Para eso necesita estas tres cosas.
            </p>
          </div>
        </div>

        {cargando ? (
          <div className="space-y-3">
            <SkeletonTable filas={2} columnas={2} />
          </div>
        ) : (
          <>
            <ul className="space-y-4">
              <ItemEstado
                ok={activas.length > 0}
                titulo="Una clave de API activa"
                detalle={
                  activas.length > 0
                    ? `Tenés ${activas.length} ${activas.length === 1 ? "clave activa" : "claves activas"}. Es la contraseña con la que n8n le habla al sistema.`
                    : "Es la contraseña con la que n8n le habla al sistema. Sin ella, el bot no puede consultar ni reservar nada."
                }
                accion={
                  <button
                    type="button"
                    onClick={abrirModalNueva}
                    className="text-sm font-semibold text-green-700 hover:text-green-800 underline underline-offset-2"
                  >
                    Crear la primera clave
                  </button>
                }
              />

              <ItemEstado
                ok={configuracion.whatsapp}
                titulo="El número de WhatsApp del hotel"
                detalle={
                  configuracion.whatsapp
                    ? "Cargado. Es lo que permite saber que un mensaje entrante es para tu hotel."
                    : "Sin el número cargado, el sistema no puede saber que un mensaje que entra es para tu hotel."
                }
                accion={
                  <Link
                    href="/configuracion"
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-green-700 hover:text-green-800 underline underline-offset-2"
                  >
                    <Smartphone className="w-4 h-4" aria-hidden="true" />
                    Cargarlo en Configuración
                  </Link>
                }
              />

              <ItemEstado
                ok={configuracion.transferencia}
                titulo="Los datos para transferir la seña (alias o CBU)"
                detalle={
                  configuracion.transferencia
                    ? "Cargados. El bot se los pasa al huésped apenas queda hecha la reserva."
                    : "El bot cierra la reserva igual, pero no puede pasarle al huésped a dónde transferir: le avisa que después lo llama alguien del hotel."
                }
                accion={
                  <Link
                    href="/configuracion"
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-green-700 hover:text-green-800 underline underline-offset-2"
                  >
                    <Landmark className="w-4 h-4" aria-hidden="true" />
                    Cargarlos en Configuración
                  </Link>
                }
              />
            </ul>

            {listoParaEncender && (
              <p className="mt-5 flex items-start gap-2 text-sm text-green-700 bg-green-50 border border-green-200 rounded-xl px-4 py-3">
                <CircleCheckBig
                  className="w-5 h-5 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  Está todo listo de este lado. Lo que falta es pegar la clave en
                  n8n, como se explica más abajo.
                </span>
              </p>
            )}
          </>
        )}
      </section>

      {/* Listado de claves */}
      <section className="bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden">
        <div className="p-6 border-b border-slate-200">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h3 className="text-xl font-semibold text-slate-800 flex items-center gap-2">
                <KeyRound
                  className="w-6 h-6 text-green-600"
                  aria-hidden="true"
                />
                Claves de API ({claves.length})
              </h3>
              <p className="text-sm text-slate-500 mt-1">
                Cada clave es un acceso completo al chatbot de tu hotel. Si
                sospechás que una se filtró, revocala: deja de funcionar en el
                acto.
              </p>
            </div>

            <button
              type="button"
              onClick={abrirModalNueva}
              className="flex items-center justify-center gap-2 shrink-0 bg-green-600 hover:bg-green-700 text-white px-6 py-3 rounded-xl font-medium transition-all duration-200 shadow-lg hover:shadow-xl"
            >
              <Plus className="w-5 h-5" aria-hidden="true" />
              Nueva clave
            </button>
          </div>
        </div>

        {cargando ? (
          <div className="p-8">
            <SkeletonTable filas={3} columnas={5} />
          </div>
        ) : error ? (
          <div
            role="alert"
            className="m-6 flex flex-col sm:flex-row sm:items-center gap-3 bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3"
          >
            <CircleAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="text-sm font-medium flex-1">{error}</span>
            <button
              type="button"
              onClick={() => void cargar()}
              className="self-start sm:self-auto bg-white hover:bg-red-100 text-red-700 font-semibold text-xs px-3 py-1.5 rounded-lg border border-red-200 transition-colors"
            >
              Reintentar
            </button>
          </div>
        ) : claves.length === 0 ? (
          <EstadoVacio
            icono={KeyRound}
            titulo="Todavía no generaste ninguna clave"
            descripcion="Hasta que exista una, el chatbot de WhatsApp no puede consultar disponibilidad ni cargar reservas. Se genera en un segundo y se ve una sola vez."
            accion={{
              etiqueta: "Generar la primera clave",
              alHacerClick: abrirModalNueva,
            }}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                    Nombre
                  </th>
                  <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                    Creada
                  </th>
                  <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                    Último uso
                  </th>
                  <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                    Estado
                  </th>
                  <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                    Acciones
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {claves.map((clave) => {
                  const revocada = clave.revocadaEn !== null;
                  const ultimoUso = formatearFecha(clave.ultimoUsoEn);

                  return (
                    <tr
                      key={clave.id}
                      className="hover:bg-slate-50 transition-colors duration-200"
                    >
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          <div
                            className={`p-2 rounded-full shrink-0 ${revocada ? "bg-slate-100" : "bg-green-100"}`}
                          >
                            <KeyRound
                              className={`w-4 h-4 ${revocada ? "text-slate-400" : "text-green-600"}`}
                              aria-hidden="true"
                            />
                          </div>
                          <p className="text-sm font-medium text-slate-900">
                            {clave.nombre ?? "Sin nombre"}
                          </p>
                        </div>
                      </td>

                      <td className="px-6 py-4">
                        <span className="text-sm text-slate-700 whitespace-nowrap">
                          {formatearFecha(clave.creadaEn) ?? "-"}
                        </span>
                      </td>

                      {/*
                       * Que nunca se haya usado es un dato, no un hueco: quiere
                       * decir que n8n todavía no la está usando de verdad.
                       */}
                      <td className="px-6 py-4">
                        {ultimoUso ? (
                          <span className="text-sm text-slate-700 whitespace-nowrap">
                            {ultimoUso}
                          </span>
                        ) : (
                          <span className="text-sm text-slate-400 italic">
                            Nunca se usó
                          </span>
                        )}
                      </td>

                      <td className="px-6 py-4">
                        <InsigniaEstado revocada={revocada} />
                        {revocada && (
                          <p className="text-xs text-slate-400 mt-1 whitespace-nowrap">
                            {formatearFecha(clave.revocadaEn)}
                          </p>
                        )}
                      </td>

                      <td className="px-6 py-4">
                        {revocada ? (
                          <span className="text-sm text-slate-400">-</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setClaveARevocar(clave)}
                            className="inline-flex items-center gap-2 px-3 py-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors duration-200 text-sm font-medium"
                            title={`Revocar ${clave.nombre ?? "la clave"}`}
                          >
                            <Ban className="w-4 h-4" aria-hidden="true" />
                            Revocar
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Instrucciones */}
      <section
        id="como-se-usa"
        className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200"
      >
        <div className="flex items-center gap-3 mb-5">
          <div className="bg-blue-100 p-2.5 rounded-xl">
            <Link2 className="w-5 h-5 text-blue-600" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-lg font-semibold text-slate-800">
              Cómo se conecta el chatbot
            </h3>
            <p className="text-sm text-slate-500">
              Esto se hace una sola vez. Si el bot te lo configura otra persona,
              pasale esta pantalla.
            </p>
          </div>
        </div>

        <ol className="space-y-6">
          <li className="flex gap-4">
            <span className="shrink-0 w-7 h-7 rounded-full bg-slate-100 text-slate-700 font-semibold text-sm flex items-center justify-center">
              1
            </span>
            <div className="min-w-0">
              <p className="font-medium text-slate-800">
                Generá una clave y copiala
              </p>
              <p className="text-sm text-slate-600 mt-1">
                Con el botón{" "}
                <span className="font-medium text-slate-700">Nueva clave</span>{" "}
                de acá arriba. Se muestra una sola vez: guardala donde guardás
                las contraseñas del hotel.
              </p>
            </div>
          </li>

          <li className="flex gap-4">
            <span className="shrink-0 w-7 h-7 rounded-full bg-slate-100 text-slate-700 font-semibold text-sm flex items-center justify-center">
              2
            </span>
            <div className="min-w-0 w-full">
              <p className="font-medium text-slate-800">
                Pegala en n8n como encabezado
              </p>
              <p className="text-sm text-slate-600 mt-1">
                En n8n, cada uno de los tres nodos que le pegan al sistema tiene
                una sección de headers. Ahí va un encabezado con este nombre:
              </p>

              <div className="mt-3 flex flex-col sm:flex-row sm:items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
                <code className="font-mono text-sm text-slate-800 flex-1 break-all">
                  X-Clave-Api
                </code>
                <BotonCopiar
                  texto="X-Clave-Api"
                  etiqueta="Copiar el nombre del encabezado"
                />
              </div>

              <p className="text-sm text-slate-600 mt-3">
                y como valor, la clave que copiaste (la que empieza con{" "}
                <code className="font-mono text-slate-800">hs_</code>). Si la
                herramienta que usás solo te deja poner un token de tipo Bearer,
                también sirve:{" "}
                <code className="font-mono text-slate-800">
                  Authorization: Bearer hs_...
                </code>
                .
              </p>
            </div>
          </li>

          <li className="flex gap-4">
            <span className="shrink-0 w-7 h-7 rounded-full bg-slate-100 text-slate-700 font-semibold text-sm flex items-center justify-center">
              3
            </span>
            <div className="min-w-0 w-full">
              <p className="font-medium text-slate-800">
                Apuntá los tres nodos a estas direcciones
              </p>
              <p className="text-sm text-slate-600 mt-1">
                Son las tres puertas que usa el bot. Las tres piden la misma
                clave.
              </p>

              <ul className="mt-3 space-y-3">
                {ENDPOINTS.map((endpoint) => (
                  <li
                    key={endpoint.ruta}
                    className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                      <code className="font-mono text-sm text-slate-800 flex-1 break-all">
                        {urlDe(endpoint.ruta)}
                      </code>
                      <BotonCopiar
                        texto={urlDe(endpoint.ruta)}
                        etiqueta={`Copiar la dirección de ${endpoint.ruta}`}
                      />
                    </div>
                    <p className="text-sm text-slate-500 mt-1.5">
                      {endpoint.que}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          </li>

          <li className="flex gap-4">
            <span className="shrink-0 w-7 h-7 rounded-full bg-slate-100 text-slate-700 font-semibold text-sm flex items-center justify-center">
              4
            </span>
            <div className="min-w-0">
              <p className="font-medium text-slate-800">
                Cargá el WhatsApp y los datos de transferencia
              </p>
              <p className="text-sm text-slate-600 mt-1">
                En{" "}
                <Link
                  href="/configuracion"
                  className="inline-flex items-center gap-1 font-semibold text-green-700 hover:text-green-800 underline underline-offset-2"
                >
                  <Settings className="w-4 h-4" aria-hidden="true" />
                  Configuración
                </Link>{" "}
                van el número de WhatsApp del hotel y el alias o CBU donde
                querés que te transfieran la seña. Sin el número, el sistema no
                puede saber que un mensaje es para tu hotel. Sin el alias o el
                CBU, el bot toma la reserva pero no puede decirle al huésped a
                dónde pagar la seña, y esa reserva te la termina cerrando una
                persona a mano.
              </p>
            </div>
          </li>
        </ol>

        <p className="mt-6 flex items-start gap-2 text-sm text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
          <TriangleAlert
            className="w-5 h-5 text-yellow-600 shrink-0"
            aria-hidden="true"
          />
          <span>
            La clave es como la llave del hotel: quien la tenga puede consultar
            tu disponibilidad y cargar reservas a tu nombre. No la mandes por
            WhatsApp ni por mail. Si alguna vez dudás, revocala y generá otra:
            son dos clicks y no se pierde ningún dato.
          </span>
        </p>
      </section>

      {/* Alta */}
      <Modal
        abierto={modalNueva}
        alCerrar={cerrarModalNueva}
        titulo="Nueva clave de API"
        tamaño="md"
      >
        <form onSubmit={generar} noValidate className="space-y-5">
          <p className="text-sm text-slate-600">
            Ponele un nombre que te sirva a vos para reconocerla después. No lo
            ve nadie más.
          </p>

          <div>
            <label
              htmlFor="clave-nombre"
              className="block text-sm font-medium text-slate-700 mb-2"
            >
              Nombre de la clave
            </label>
            <div className="relative">
              <KeyRound
                className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="clave-nombre"
                type="text"
                autoComplete="off"
                maxLength={60}
                placeholder="Bot de WhatsApp"
                value={nombreNueva}
                onChange={(e) => setNombreNueva(e.target.value)}
                className={CLASE_CAMPO}
              />
            </div>
            <p className="text-xs text-slate-500 mt-2">
              Por ejemplo: Bot de WhatsApp, o Pruebas de Martín. Si algún día hay
              que dar de baja una sola, el nombre es lo que te dice cuál.
            </p>
          </div>

          <div className="flex gap-3 justify-end pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={cerrarModalNueva}
              disabled={generando}
              className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={generando || nombreNueva.trim().length < 2}
              className="px-4 py-2 rounded-lg bg-green-600 hover:bg-green-700 text-white font-medium transition-colors inline-flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {generando && (
                <LoaderCircle
                  className="w-4 h-4 animate-spin"
                  aria-hidden="true"
                />
              )}
              Generar clave
            </button>
          </div>
        </form>
      </Modal>

      {/*
       * La clave recién creada. Sin `titulo` a propósito: así el Modal no pinta
       * su propia X, que cerraría de un click lo único que no se puede volver a
       * ver.
       */}
      <Modal
        abierto={claveCreada !== null}
        alCerrar={intentarCerrarRevelada}
        tamaño="lg"
      >
        <div className="space-y-5">
          <div className="flex items-center gap-3">
            <div className="bg-green-100 p-2.5 rounded-xl">
              <KeyRound
                className="w-5 h-5 text-green-600"
                aria-hidden="true"
              />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-800">
                Copiá tu clave ahora
              </h2>
              <p className="text-sm text-slate-500">
                {claveCreada?.nombre ?? "Clave nueva"}
              </p>
            </div>
          </div>

          <div
            role="alert"
            className="flex items-start gap-3 bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3"
          >
            <TriangleAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
            <p className="text-sm">
              Esta es la única vez que se muestra completa. No la guardamos en
              ningún lado: si la perdés, no hay forma de recuperarla y hay que
              revocarla y generar otra.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3 bg-slate-50 border border-slate-300 rounded-xl px-4 py-3">
            <code className="font-mono text-sm text-slate-800 flex-1 break-all select-all">
              {claveCreada?.clave}
            </code>
            {claveCreada && (
              <BotonCopiar
                texto={claveCreada.clave}
                etiqueta="Copiar la clave"
              />
            )}
          </div>

          <p className="text-sm text-slate-600">
            Guardala donde guardás las contraseñas del hotel y pegala en n8n como
            valor del encabezado{" "}
            <code className="font-mono text-slate-800">X-Clave-Api</code>, en los
            tres nodos. El paso a paso quedó abajo, en esta misma pantalla.
          </p>

          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={guardada}
              onChange={(e) => {
                setGuardada(e.target.checked);
                if (e.target.checked) setAvisoCierre(false);
              }}
              className="mt-0.5 w-4 h-4 accent-green-600"
            />
            <span className="text-sm font-medium text-slate-700">
              Ya la copié y la guardé en un lugar seguro
            </span>
          </label>

          {avisoCierre && (
            <p
              role="alert"
              className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2"
            >
              Marcá la casilla antes de cerrar. Si cerrás sin guardarla, la clave
              se pierde y hay que generar otra.
            </p>
          )}

          <div className="flex justify-end pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={intentarCerrarRevelada}
              disabled={!guardada}
              className="px-4 py-2 rounded-lg bg-green-600 hover:bg-green-700 text-white font-medium transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            >
              Listo, ya la guardé
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        abierto={claveARevocar !== null}
        alCerrar={() => setClaveARevocar(null)}
        alConfirmar={revocar}
        titulo="Revocar clave"
        mensaje={
          claveARevocar ? (
            <>
              Vas a revocar{" "}
              <span className="font-semibold">
                {claveARevocar.nombre ?? "esta clave"}
              </span>
              . Desde ese momento el chatbot que la esté usando deja de
              funcionar: no va a poder consultar disponibilidad ni cargar
              reservas hasta que alguien cargue una clave nueva en n8n. Las
              reservas que ya tomó no se tocan.
            </>
          ) : (
            ""
          )
        }
        textoConfirmar="Revocar"
        textoCancelar="Cancelar"
        tipo="peligro"
      />
    </div>
  );
}
