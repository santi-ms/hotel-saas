"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  consultarDisponibilidad,
  crearReserva,
  ErrorPublico,
  hoyISO,
  nochesEntre,
  opcionesPorTipo,
  sumarDias,
  textoDeError,
  traerHotel,
  validarBusqueda,
  validarDatos,
  type Busqueda,
  type Cotizacion,
  type DatosHuesped,
  type DatosPago,
  type HotelPublico,
  type OpcionTipo,
  type ReservaConfirmada,
  type RespuestaDisponibilidad,
} from "./contrato";
import {
  Aviso,
  Cabecera,
  HotelInexistente,
  PasoConfirmacion,
  PasoDatos,
  PasoFechas,
  PasoResultados,
  Progreso,
} from "./pasos";
import { PanelEstadia } from "./PanelEstadia";

/*
 * La página de reservas del hotel, vista por un huésped a las once de la noche
 * desde el celular.
 *
 * Es la única pantalla del sistema cuyo usuario no tiene cuenta, no la va a
 * tener, y no tiene a quién preguntarle: si algo no se entiende, se va y llama
 * por teléfono, que es justo lo que esto viene a evitar. De ahí las decisiones
 * que siguen.
 *
 * UN SOLO CAMINO, EN CUATRO PASOS
 * fechas → habitación → datos → listo. Sin recargar la página y sin ramas.
 *
 * EL PASO VA EN LA URL (?paso=)
 * Para que el botón "atrás" del navegador retroceda un paso en vez de sacar al
 * huésped del sitio. Pero la URL SOLA no manda: el paso que se pinta se deriva
 * de la URL Y del estado que hay en memoria. Alguien que pega ?paso=datos en
 * una pestaña nueva no tiene búsqueda hecha, así que cae en "fechas" en vez de
 * ver un formulario que no puede enviar.
 *
 * NADA SE GUARDA EN localStorage
 * El nombre, el mail y el teléfono viven en el estado de React y desaparecen al
 * cerrar la pestaña. Esta página se abre desde el celular de alguien, pero
 * también desde la computadora del lobby o la de un locutorio: dejar ahí el
 * teléfono del huésped anterior es filtrar datos de un tercero.
 *
 * DOS VECES EL MISMO POST ES UNA RESERVA DUPLICADA
 * El botón se deshabilita mientras se procesa, pero eso no alcanza: entre el
 * click y el re-render hay una ventana. El candado real es un ref, que se
 * cierra de forma sincrónica en el mismo tick del evento.
 */

type Paso = "fechas" | "habitacion" | "datos" | "listo";

const PASOS: readonly Paso[] = ["fechas", "habitacion", "datos", "listo"];

const BUSQUEDA_VACIA: Busqueda = {
  checkin: "",
  checkout: "",
  huespedes: "2",
  mascota: false,
};

const DATOS_VACIOS: DatosHuesped = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  requests: "",
};

export function Reservar({ slug }: { slug: string }) {
  const router = useRouter();
  const parametros = useSearchParams();

  const [hotel, setHotel] = useState<HotelPublico | null>(null);
  const [hotelInexistente, setHotelInexistente] = useState(false);
  // Si la consulta del hotel ya terminó (con nombre o sin él). Sin esto, un 429
  // o un corte de red dejan el esqueleto de la cabecera latiendo para siempre,
  // que se lee como "la página está rota" cuando en realidad se puede reservar.
  const [hotelResuelto, setHotelResuelto] = useState(false);

  const [busqueda, setBusqueda] = useState<Busqueda>(BUSQUEDA_VACIA);

  /*
   * HOY SEGÚN EL RELOJ DEL HUÉSPED, Y POR ESO NO SE CALCULA DURANTE EL RENDER.
   *
   * Esta pantalla es de cliente pero igual se renderiza en el servidor, donde
   * `new Date()` es la hora de Vercel (UTC). A las once de la noche en
   * Argentina el servidor ya está en el día siguiente: el HTML saldría con una
   * fecha y el navegador hidrataría con otra —las dos fechas precargadas, los
   * `min` de los inputs y el texto de las noches— y React tira la hidratación
   * del árbol entero. Justo a esa hora es cuando esta página se usa.
   *
   * Así que el primer render, en las dos puntas, es el mismo: sin fechas. Se
   * completan al montar, que es cuando existe el único reloj que importa.
   */
  const [hoy, setHoy] = useState("");

  const [disponibilidad, setDisponibilidad] = useState<RespuestaDisponibilidad | null>(null);
  // Las fechas EXACTAS que produjeron `disponibilidad`. Si el huésped vuelve
  // atrás y toca el formulario, los precios de la pantalla anterior ya no
  // corresponden a lo que tiene en pantalla.
  const [buscadas, setBuscadas] = useState<Busqueda | null>(null);
  const [tipoElegido, setTipoElegido] = useState<string | null>(null);

  const [datos, setDatos] = useState<DatosHuesped>(DATOS_VACIOS);
  const [reserva, setReserva] = useState<ReservaConfirmada | null>(null);
  // Lo que decía la tarjeta cuando apretó "Confirmar". Se congela acá para
  // poder contrastarlo con lo que devolvió el servidor.
  const [cotizacion, setCotizacion] = useState<Cotizacion | null>(null);
  const [pago, setPago] = useState<DatosPago | null>(null);

  const [buscando, setBuscando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [errorBusqueda, setErrorBusqueda] = useState<string | null>(null);
  const [errorReserva, setErrorReserva] = useState<string | null>(null);

  const enviandoRef = useRef(false);
  const buscandoRef = useRef(false);

  /* ── la fecha de hoy, recién cuando hay un navegador que la sepa ── */

  useEffect(() => {
    const hoyDelHuesped = hoyISO();
    setHoy(hoyDelHuesped);
    setBusqueda((previa) =>
      previa.checkin
        ? previa
        : {
            ...previa,
            // La noche de hoy: es la reserva más común a esta hora y deja el
            // formulario listo para apretar "buscar" sin tocar nada.
            checkin: hoyDelHuesped,
            checkout: sumarDias(hoyDelHuesped, 1),
          },
    );
  }, []);

  /* ── nombre del hotel y, después de reservar, sus datos de cobro ── */

  useEffect(() => {
    let vigente = true;

    traerHotel(slug)
      .then((datosHotel) => {
        if (vigente) setHotel(datosHotel);
      })
      .catch((error: unknown) => {
        if (!vigente) return;
        // Un slug que no existe (o un hotel dado de baja) es lo único que
        // justifica no mostrar el formulario: reservar ahí no va a funcionar
        // nunca. Cualquier otra falla —429, corte de red— deja la página
        // andando sin el nombre, que es un detalle al lado de poder reservar.
        if (error instanceof ErrorPublico && error.status === 404) {
          setHotelInexistente(true);
        }
      })
      .finally(() => {
        if (vigente) setHotelResuelto(true);
      });

    return () => {
      vigente = false;
    };
  }, [slug]);

  // El <title> se arma acá y no en generateMetadata porque el nombre solo se
  // conoce después del fetch. Es lo que se ve en la pestaña y en el historial.
  useEffect(() => {
    if (hotel) document.title = `Reservar en ${hotel.nombre}`;
  }, [hotel]);

  /* ── paso actual: la URL propone, el estado dispone ── */

  /*
   * EL PASO PEDIDO MANDA MIENTRAS LA URL LO ALCANZA.
   *
   * Esta página es force-dynamic, así que router.push("?paso=…") NO actualiza
   * useSearchParams() en el acto: primero va y vuelve el payload del server.
   * Si el paso se derivara solo de la URL, entre el click y esa vuelta —medio
   * segundo largo en una conexión de celular— el huésped ve otra vez la
   * pantalla que acaba de dejar, con el botón ya sin spinner. Y toca de nuevo:
   * una consulta más gastada del límite por IP, o dos entradas de historial
   * para el mismo paso.
   *
   * Así que el destino se guarda apenas se pide y gobierna hasta que la URL
   * llega. Cualquier cambio de la URL lo descarta —incluido un "atrás" del
   * navegador en el medio—, así que el historial sigue mandando.
   */
  const [pasoPedido, setPasoPedido] = useState<Paso | null>(null);
  const pasoDeLaUrl = leerPaso(parametros.get("paso"));
  const pasoUrl = pasoPedido ?? pasoDeLaUrl;

  const [pasoUrlPrevio, setPasoUrlPrevio] = useState(pasoDeLaUrl);
  if (pasoDeLaUrl !== pasoUrlPrevio) {
    setPasoUrlPrevio(pasoDeLaUrl);
    setPasoPedido(null);
  }

  const paso: Paso = useMemo(() => {
    if (reserva) return "listo";
    if (!disponibilidad) return "fechas";
    if (pasoUrl === "datos") return tipoElegido ? "datos" : "habitacion";
    if (pasoUrl === "habitacion") return "habitacion";
    // "listo" sin reserva en memoria (recarga, link pegado) no tiene nada que
    // mostrar; se arranca de cero.
    return "fechas";
  }, [reserva, disponibilidad, pasoUrl, tipoElegido]);

  useEffect(() => {
    if (pasoUrl !== paso) {
      // replace y no push: corregir un paso imposible no es una navegación que
      // el huésped hizo, y no tiene que quedar en el historial.
      router.replace(`?paso=${paso}`, { scroll: false });
    }
  }, [paso, pasoUrl, router]);

  // Cambiar de paso sin volver arriba deja al huésped mirando el medio de la
  // pantalla siguiente.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [paso]);

  const irA = useCallback(
    (destino: Paso) => {
      // Primero el estado, después la URL: la pantalla cambia en el mismo
      // tick del toque y no cuando vuelve el server. Ver `pasoPedido`.
      setPasoPedido(destino);
      router.push(`?paso=${destino}`, { scroll: false });
    },
    [router],
  );

  /* ── derivados ── */

  // null y no "ARS": si no sabemos la moneda, es mejor un número sin símbolo que
  // un número con el símbolo de otro país. Ver monto() en pasos.tsx.
  const moneda = hotel?.moneda ?? null;

  const opciones = useMemo(() => {
    if (!disponibilidad || !buscadas) return [];
    return opcionesPorTipo(
      disponibilidad,
      Number(buscadas.huespedes) || 1,
      nochesEntre(buscadas.checkin, buscadas.checkout),
    );
  }, [disponibilidad, buscadas]);

  const opcionElegida = useMemo(
    () => opciones.find((o) => o.tipo === tipoElegido) ?? null,
    [opciones, tipoElegido],
  );

  /* ── acciones ── */

  const cambiarBusqueda = (cambio: Partial<Busqueda>) => {
    setBusqueda((previa) => ({ ...previa, ...cambio }));
    setErrorBusqueda(null);
  };

  const buscar = async () => {
    // Mismo candado sincrónico que el de confirmar, por el mismo motivo: entre
    // el toque y el re-render que deshabilita el botón caben varios toques en
    // una pantalla táctil. Acá no duplica ninguna reserva, pero cada toque de
    // más gasta una consulta del límite por IP de ESTE endpoint (60 cada 10
    // minutos; el del nombre del hotel lleva su propio contador), y quedarse
    // sin cupo por tocar dos veces deja al huésped mirando "estás consultando
    // muy seguido" sin haber hecho nada.
    if (buscandoRef.current) return;

    const problema = validarBusqueda(busqueda);
    if (problema) {
      setErrorBusqueda(problema);
      return;
    }

    buscandoRef.current = true;
    setBuscando(true);
    setErrorBusqueda(null);

    try {
      const respuesta = await consultarDisponibilidad(slug, busqueda);

      /*
       * Este endpoint contesta 200 con `error` adentro cuando la consulta no le
       * cerró (fechas al revés, categoría rara). Eso no es "no hay lugar": es un
       * problema del formulario, así que se muestra ACÁ y no en la pantalla de
       * resultados, donde no habría nada que corregir.
       */
      if (respuesta.error) {
        setErrorBusqueda(respuesta.error);
        return;
      }

      setDisponibilidad(respuesta);
      setBuscadas(busqueda);
      setTipoElegido(null);
      irA("habitacion");
    } catch (error) {
      setErrorBusqueda(
        textoDeError(error, "No pudimos consultar la disponibilidad."),
      );
    } finally {
      buscandoRef.current = false;
      setBuscando(false);
    }
  };

  const elegir = (opcion: OpcionTipo) => {
    setTipoElegido(opcion.tipo);
    setErrorReserva(null);
    irA("datos");
  };

  const volverAFechas = () => {
    // La disponibilidad vieja no se borra: si el huésped vuelve sin cambiar
    // nada, "atrás" lo devuelve a los mismos resultados sin otra consulta.
    irA("fechas");
  };

  const confirmar = async () => {
    // El candado sincrónico. Entre el primer click y el re-render que
    // deshabilita el botón caben varios toques en una pantalla táctil, y cada
    // uno sería una reserva más.
    if (enviandoRef.current) return;

    const opcion = opcionElegida;
    if (!opcion || !buscadas) {
      setErrorReserva("Se perdió la habitación elegida. Volvé a buscar.");
      return;
    }

    const problema = validarDatos(datos);
    if (problema) {
      setErrorReserva(problema);
      return;
    }

    enviandoRef.current = true;
    setEnviando(true);
    setErrorReserva(null);

    try {
      const respuesta = await crearReserva(slug, {
        busqueda: buscadas,
        tipo: opcion.tipo,
        datos,
      });

      if (!respuesta.success) {
        // Se le fue la habitación entre que buscó y confirmó. Los dos textos
        // los escribe el servidor: `error` dice qué pasó con las fechas
        // concretas y `alternativas` dice qué hacer ahora.
        setErrorReserva(
          [respuesta.error ?? "Ya no hay disponibilidad para esas fechas.", respuesta.alternativas]
            .filter(Boolean)
            .join(" "),
        );
        return;
      }

      setReserva(respuesta);
      setCotizacion({
        tipo: opcion.tipo,
        precioPorNoche: opcion.precioPorNoche,
      });
      irA("listo");

      /*
       * Los datos de transferencia se piden recién ahora y presentando el
       * código: el endpoint no los entrega por slug pelado. Si falla, la
       * confirmación igual se muestra completa y cae en "el hotel se va a
       * comunicar" — no vale la pena romper la pantalla más importante del
       * flujo por un dato de apoyo.
       */
      void traerHotel(slug, respuesta.confirmacion)
        .then((conPago) => {
          setHotel(conPago);
          setPago(conPago.pago);
        })
        .catch(() => {
          /* queda el texto alternativo */
        });
    } catch (error) {
      // El formulario NO se limpia: lo que el huésped escribió sigue ahí para
      // que reintente sin volver a tipear nada.
      setErrorReserva(textoDeError(error, "No pudimos confirmar la reserva."));
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
    }
  };

  const otraReserva = () => {
    setReserva(null);
    setCotizacion(null);
    setPago(null);
    setDisponibilidad(null);
    setBuscadas(null);
    setTipoElegido(null);
    setDatos(DATOS_VACIOS);
    setErrorReserva(null);
    irA("fechas");
  };

  /* ── pintura ── */

  /*
   * DOS COLUMNAS EN ESCRITORIO, UNA EN CELULAR. A la izquierda, "Tu estadía":
   * lo que el huésped va eligiendo, siempre a la vista, con un "Cambiar" en
   * cada cosa. A la derecha, el paso. En celular ese panel no entra y lo
   * reemplaza el Resumen compacto de cada paso (ver pasos.tsx).
   *
   * En el paso 1 el panel muestra el formulario en vivo (lo que está eligiendo
   * ahora); de ahí en adelante muestra `buscadas`, que es lo que produjo los
   * precios en pantalla, para que nunca diga una fecha y cotice otra.
   */
  const busquedaParaElPanel = paso === "fechas" ? busqueda : (buscadas ?? busqueda);

  return (
    <div className="publico min-h-screen flex flex-col" style={{ background: "var(--crema)" }}>
      <Cabecera nombre={hotel?.nombre ?? null} cargando={!hotelResuelto} />

      <main className="flex-1 w-full max-w-[1120px] mx-auto px-5 sm:px-8 py-5 lg:py-10 lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:gap-16 lg:items-start">
        {!hotelInexistente ? (
          <PanelEstadia
            paso={paso}
            busqueda={busquedaParaElPanel}
            opcion={opcionElegida}
            reserva={reserva}
            moneda={moneda}
            onCambiarFechas={volverAFechas}
            onCambiarHabitacion={() => irA("habitacion")}
          />
        ) : (
          <div className="hidden lg:block" aria-hidden="true" />
        )}

        <div className="max-w-[600px] space-y-6 lg:space-y-7">
          {!hotelInexistente && paso !== "listo" ? <Progreso paso={paso} /> : null}

          {hotelInexistente ? (
            <HotelInexistente />
          ) : paso === "fechas" ? (
            <PasoFechas
              busqueda={busqueda}
              hoy={hoy}
              aceptaMascotas={hotel?.aceptaMascotas ?? false}
              onCambio={cambiarBusqueda}
              onBuscar={buscar}
              buscando={buscando}
              error={errorBusqueda}
            />
          ) : paso === "habitacion" && disponibilidad && buscadas ? (
            <PasoResultados
              busqueda={buscadas}
              disponibilidad={disponibilidad}
              opciones={opciones}
              moneda={moneda}
              onCambiarFechas={volverAFechas}
              onElegir={elegir}
            />
          ) : paso === "datos" && opcionElegida && buscadas ? (
            <PasoDatos
              busqueda={buscadas}
              opcion={opcionElegida}
              moneda={moneda}
              datos={datos}
              onCambio={(cambio) => {
                setDatos((previos) => ({ ...previos, ...cambio }));
                setErrorReserva(null);
              }}
              onConfirmar={confirmar}
              onVolver={() => irA("habitacion")}
              enviando={enviando}
              error={errorReserva}
            />
          ) : paso === "listo" && reserva ? (
            <PasoConfirmacion
              reserva={reserva}
              cotizacion={cotizacion}
              pago={pago}
              contacto={hotel?.contacto ?? null}
              nombreHotel={hotel?.nombre ?? null}
              moneda={moneda}
              onOtraReserva={otraReserva}
            />
          ) : (
            // Solo se llega acá en el parpadeo entre que cambia el paso y el
            // efecto corrige la URL.
            <Aviso>Volvé a empezar la búsqueda.</Aviso>
          )}
        </div>
      </main>

      <footer className="bg-white border-t border-[var(--linea)]">
        <div
          className="max-w-[1120px] mx-auto px-5 sm:px-8 py-4 flex flex-col sm:flex-row sm:justify-between gap-1 sm:gap-6 text-xs"
          style={{ color: "var(--tinta-suave)" }}
        >
          <p>
            Reservas en línea de {hotel?.nombre ?? "este alojamiento"}. Las
            consultas por fuera de la reserva las responde el hotel.
          </p>
          <p className="shrink-0">Página de reservas por Noctel</p>
        </div>
      </footer>
    </div>
  );
}

function leerPaso(valor: string | null): Paso {
  return PASOS.includes(valor as Paso) ? (valor as Paso) : "fechas";
}
