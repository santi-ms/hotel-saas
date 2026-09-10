/*
 * El subrayado hecho a mano que va debajo de una palabra del titular.
 *
 * Es un trazo, no un dibujo. La diferencia importa: las ilustraciones "a mano
 * alzada" en SVG —el osito, la casita, la valija— se leen como amateur y son el
 * tell más rápido de una página armada con IA. Una línea irregular debajo de
 * una palabra, en cambio, es tipografía: dice "esto lo marcó alguien".
 *
 * Los paths están dibujados con asimetría a propósito. Una curva perfecta se
 * ve hecha por una computadora; el subrayado de verdad arranca fino, engorda
 * en el medio y se pasa un poco de largo al final.
 *
 * `--largo` es la longitud aproximada del path y la usa la animación de CSS
 * para dibujarlo. Si cambiás un path, ajustá el número o el trazo aparece
 * cortado.
 */

type Props = {
  /** Ancho de la palabra que subraya. El SVG se estira a ese ancho. */
  className?: string;
  /** Cuál de los trazos. Que no sean todos iguales es la mitad del efecto. */
  variante?: 1 | 2 | 3;
  color?: string;
};

const PATHS: Record<1 | 2 | 3, { d: string; largo: number }> = {
  // Recto, con la salida un poco levantada.
  1: {
    d: "M3 11.5C48 6.5 132 4.2 197 6.8c22 0.9 44 2.4 60 5.2",
    largo: 262,
  },
  // Doble pasada, como cuando se remarca.
  2: {
    d: "M4 10.8C52 5.4 140 3.4 205 6.4M12 15.2C60 10.8 138 9 198 11",
    largo: 400,
  },
  // Con la panza abajo, más suelto.
  3: {
    d: "M3 8.4C40 14.6 128 15.4 200 9.2c14-1.2 34-3.4 54-6",
    largo: 268,
  },
};

export function Trazo({ className, variante = 1, color }: Props) {
  const { d, largo } = PATHS[variante];

  return (
    <svg
      className={`trazo ${className ?? ""}`}
      viewBox="0 0 260 20"
      fill="none"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
      style={{ ["--largo" as string]: largo }}
    >
      <path
        d={d}
        stroke={color ?? "var(--ambar)"}
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Una palabra subrayada a mano. El SVG se posiciona debajo sin empujar la
 * línea de texto, así el titular no cambia de alto cuando se agrega o se saca
 * un subrayado.
 */
export function Marcado({
  children,
  variante = 1,
  color,
}: {
  children: React.ReactNode;
  variante?: 1 | 2 | 3;
  color?: string;
}) {
  return (
    <span className="relative inline-block">
      {children}
      <Trazo
        variante={variante}
        color={color}
        className="absolute left-0 right-0 -bottom-[0.14em] h-[0.28em] w-full"
      />
    </span>
  );
}

export default Marcado;
