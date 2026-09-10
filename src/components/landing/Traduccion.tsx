import { formatearMoneda } from "@/lib/moneda";
import { Marcado } from "./Trazo";
import { Revelar } from "./Revelar";

/*
 * El corazón de la página: cada renglón del cuaderno, al lado de la pantalla
 * que lo reemplaza.
 *
 * POR QUÉ ASÍ Y NO UNA LISTA DE FUNCIONES
 *
 * Una lista de funciones le habla a alguien que ya decidió comprar y está
 * comparando. Acá el que llega todavía no decidió nada: tiene un cuaderno que
 * más o menos funciona y la pregunta real es "¿para qué cambio?". La respuesta
 * no es "nueve herramientas": es "esto que anotás, mirá dónde queda".
 *
 * Por eso los renglones de la izquierda están escritos como se escribe de
 * verdad en un mostrador —abreviado, con signos de admiración, sin mayúsculas—
 * y no como los escribiría alguien haciendo publicidad de un cuaderno.
 *
 * EL COLOR ES INFORMACIÓN
 *
 * Las etiquetas de estado no están para alegrar la página: son las mismas que
 * usa el sistema para que de un vistazo se sepa qué está cobrado, qué falta y
 * qué se está por acabar. Si el color no dijera nada, sería decoración y no
 * iría.
 *
 * Los importes cierran entre pantallas: la seña de 15.000 de la Hab. 12 es la
 * misma que aparece en el total por cobrar, y los consumos de María suman lo
 * que dice su cuenta. Si alguien los revisa, dan.
 */

/* ─────────── Piezas del sistema ─────────── */

type Estado = "ok" | "pendiente" | "falta";

const COLOR_ESTADO: Record<Estado, { fondo: string; tinta: string }> = {
  ok: { fondo: "var(--ok-fondo)", tinta: "var(--ok-tinta)" },
  pendiente: { fondo: "var(--pendiente-fondo)", tinta: "var(--pendiente-tinta)" },
  falta: { fondo: "var(--falta-fondo)", tinta: "var(--falta-tinta)" },
};

function Etiqueta({ estado, children }: { estado: Estado; children: string }) {
  const c = COLOR_ESTADO[estado];
  return (
    <span
      className="text-xs font-semibold px-2.5 py-1 rounded-md whitespace-nowrap"
      style={{ background: c.fondo, color: c.tinta }}
    >
      {children}
    </span>
  );
}

function Pantalla({
  titulo,
  nota,
  children,
}: {
  titulo: string;
  nota?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="alzar rounded-xl overflow-hidden"
      style={{
        background: "var(--sistema)",
        border: "1px solid var(--linea)",
        boxShadow: "0 4px 20px -8px rgb(20 25 40 / 0.16)",
      }}
    >
      <div className="px-5 py-4 flex items-center justify-between gap-3">
        <span className="text-base font-semibold" style={{ color: "var(--tinta)" }}>
          {titulo}
        </span>
        {nota ? (
          <span className="text-xs" style={{ color: "var(--tinta-media)" }}>
            {nota}
          </span>
        ) : null}
      </div>
      {children}
    </div>
  );
}

function Fila({
  izq,
  sub,
  der,
  estado,
  etiqueta,
  fuerte,
}: {
  izq: string;
  sub?: string;
  der?: string;
  estado?: Estado;
  etiqueta?: string;
  fuerte?: boolean;
}) {
  return (
    <div
      className="px-5 py-3.5 flex items-center justify-between gap-3"
      style={{ borderTop: "1px solid var(--linea)" }}
    >
      <div className="min-w-0 flex-1">
        <div
          className="text-[15px] truncate"
          style={{ color: "var(--tinta)", fontWeight: fuerte ? 600 : 500 }}
        >
          {izq}
        </div>
        {sub ? (
          <div className="text-[13px] truncate" style={{ color: "var(--tinta-media)" }}>
            {sub}
          </div>
        ) : null}
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        {etiqueta && estado ? (
          <Etiqueta estado={estado}>{etiqueta}</Etiqueta>
        ) : null}
        {der ? (
          <span
            className="text-[15px] tabular-nums"
            style={{ color: "var(--tinta)", fontWeight: fuerte ? 700 : 500 }}
          >
            {der}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/* ─────────── Los pares ─────────── */

type Par = {
  anotado: string[];
  problema: string;
  pantalla: React.ReactNode;
  /** El trazo de la flecha y el acento de ese par. */
  color: string;
};

const PARES: Par[] = [
  {
    anotado: ["hab 4 — llega maría 3pm", "3 noches, paga al salir"],
    problema:
      "Está en un renglón que hay que acordarse de mirar, y solo lo entiende el que lo escribió.",
    color: "var(--lapiz)",
    pantalla: (
      <Pantalla titulo="Hoy" nota="8 de 12 ocupadas">
        <Fila
          izq="Hab. 4 · María Gauna"
          sub="3 noches"
          etiqueta="Llega 15:00"
          estado="pendiente"
        />
        <Fila
          izq="Hab. 9 · Carlos Rivas"
          sub="Salida 10:00"
          etiqueta="Se va"
          estado="falta"
        />
        <Fila izq="Hab. 7 · Nadia Ferreyra" sub="2 noches" etiqueta="En casa" estado="ok" />
      </Pantalla>
    ),
  },
  {
    anotado: ["cobrar seña 12 !!", "y la de nadia"],
    problema:
      "Las señas viven en la memoria de una persona. El día que esa persona no está, no se cobran.",
    color: "var(--ambar)",
    pantalla: (
      <Pantalla titulo="Señas pendientes" nota="3 reservas">
        <Fila
          izq="Hab. 12 · Familia Duarte"
          sub="Entra el viernes"
          der={formatearMoneda(15000)}
          etiqueta="Falta"
          estado="pendiente"
        />
        <Fila
          izq="Hab. 7 · Nadia Ferreyra"
          sub="Entra el sábado"
          der={formatearMoneda(21500)}
          etiqueta="Falta"
          estado="pendiente"
        />
        <Fila
          izq="Hab. 3 · Grupo Pereyra"
          sub="Entra el 12"
          der={formatearMoneda(9800)}
          etiqueta="Falta"
          estado="pendiente"
        />
        <Fila izq="Total por cobrar" der={formatearMoneda(46300)} fuerte />
      </Pantalla>
    ),
  },
  {
    anotado: ["maría: 2 cafés + tostado", "(anotar antes que me olvide)"],
    problema:
      "Lo que el huésped consume se anota en cualquier papel y se pierde justo cuando hay que cobrarlo.",
    color: "var(--turquesa)",
    pantalla: (
      <Pantalla titulo="Cuenta de la Hab. 4" nota="María Gauna">
        <Fila izq="2 cafés" sub="Martes 14:20" der={formatearMoneda(3600)} />
        <Fila izq="Tostado" sub="Martes 14:20" der={formatearMoneda(4800)} />
        <Fila
          izq="3 noches"
          sub="Tarifa de temporada"
          der={formatearMoneda(96000)}
        />
        <Fila
          izq="Total al salir"
          der={formatearMoneda(104400)}
          etiqueta="Sin cobrar"
          estado="pendiente"
          fuerte
        />
      </Pantalla>
    ),
  },
  {
    anotado: ["faltan cafés!!", "y agua chica"],
    problema:
      "Te enterás de que falta algo cuando un huésped lo pide y no lo tenés.",
    color: "var(--coral)",
    pantalla: (
      <Pantalla titulo="Stock" nota="2 bajo mínimo">
        <Fila
          izq="Café en grano"
          sub="Mínimo 4 kg"
          der="1,2 kg"
          etiqueta="Reponer"
          estado="falta"
        />
        <Fila
          izq="Agua sin gas 500 ml"
          sub="Mínimo 24 u."
          der="9 u."
          etiqueta="Reponer"
          estado="falta"
        />
        <Fila
          izq="Cerveza IPA"
          sub="Mínimo 12 u."
          der="31 u."
          etiqueta="Al día"
          estado="ok"
        />
      </Pantalla>
    ),
  },
];

export function Traduccion() {
  return (
    <section id="funciones" className="scroll-mt-16">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-20 lg:pt-28 pb-16">
        <Revelar>
          <h2 className="mano-titular max-w-3xl mb-6">
            Todo esto lo anotás{" "}
            <Marcado variante={2} color="var(--turquesa)">
              en algún lado
            </Marcado>
          </h2>
          <p className="text-lg leading-relaxed max-w-xl">
            Y funciona, hasta el día que no. Abajo está lo mismo, pero donde no
            se pierde.
          </p>
        </Revelar>
      </div>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 pb-24 lg:pb-32 flex flex-col gap-16 lg:gap-24">
        {PARES.map((par, i) => (
          <article
            key={i}
            className="grid lg:grid-cols-12 gap-6 lg:gap-10 items-center"
          >
            {/* La hoja */}
            <Revelar como="revelar-lateral" desde="-1.5rem" className="lg:col-span-5">
              <div
                className="rayado rounded-lg px-6 py-7 sm:px-8 sm:py-9"
                style={{ border: "1px solid var(--papel-renglon)" }}
              >
                {par.anotado.map((linea, j) => (
                  <p
                    key={j}
                    className="mano text-[clamp(1.5rem,3.6vw,2rem)] pb-1 mb-3 last:mb-0"
                  >
                    {linea}
                  </p>
                ))}
              </div>
              <p
                className="text-sm leading-relaxed mt-4"
                style={{ color: "var(--tinta-media)" }}
              >
                {par.problema}
              </p>
            </Revelar>

            {/* La flecha. En mobile apunta para abajo, que es como se lee. */}
            <div
              className="lg:col-span-2 flex justify-center"
              style={{ color: par.color }}
              aria-hidden="true"
            >
              <svg
                viewBox="0 0 60 24"
                className="w-10 h-10 lg:w-full lg:h-6 rotate-90 lg:rotate-0"
                fill="none"
              >
                <path
                  d="M2 12h50M44 5.5c2.6 3.4 5 5.4 8 6.5-3 1.1-5.4 3.1-8 6.5"
                  stroke="currentColor"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>

            {/* El sistema */}
            <Revelar
              como="revelar-lateral"
              desde="1.5rem"
              demora={120}
              className="lg:col-span-5"
            >
              {par.pantalla}
            </Revelar>
          </article>
        ))}
      </div>
    </section>
  );
}

export default Traduccion;
