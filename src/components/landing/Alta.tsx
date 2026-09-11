/*
 * Los tres pasos del alta.
 *
 * Van numerados porque son una SECUENCIA de verdad: no se puede cargar el hotel
 * antes de tener la cuenta, ni recibir reservas antes de cargar las
 * habitaciones. El número informa el orden, no decora la sección — por eso no
 * hay numeritos arriba de las demás.
 *
 * El punto de la sección es "nadie te llama": el alta es por cuenta propia, sin
 * demo, sin vendedor y sin tarjeta. Para un dueño que ya se comió una visita
 * comercial de un sistema de gestión, eso solo vale la sección.
 */

const PASOS = [
  {
    n: "01",
    titulo: "Creá tu cuenta",
    desc: "Nombre del hotel, tu nombre, tu email y una contraseña. Nada de tarjetas ni de llamados: quedás adentro en el momento.",
  },
  {
    n: "02",
    titulo: "Cargá tu hotel",
    desc: "Vos definís las habitaciones, la tarifa base y hasta dónde puede subir sola cuando el hotel se llena.",
  },
  {
    n: "03",
    titulo: "Empezá a recibir reservas",
    desc: "Por mostrador desde el primer día. Todo entra al mismo calendario, sin planillas paralelas.",
  },
];

export function Alta() {
  return (
    <section
      style={{
        background: "var(--gris)",
        borderTop: "1px solid var(--linea-fuerte)",
      }}
    >
      <div className="max-w-[1180px] mx-auto px-6 sm:px-10 py-14">
        <div className="grid lg:grid-cols-[240px_1fr] gap-8 lg:gap-12">
          <h2 className="text-[26px] leading-[1.15] font-bold tracking-[-0.03em]">
            Cómo se da de alta un hotel
          </h2>

          <ol className="grid sm:grid-cols-3 gap-8">
            {PASOS.map((p) => (
              <li
                key={p.n}
                className="pt-3.5"
                style={{ borderTop: "1px solid var(--tinta)" }}
              >
                <span className="cifra block mb-2">{p.n}</span>
                <p className="text-base font-semibold mb-1.5" style={{ color: "var(--tinta)" }}>
                  {p.titulo}
                </p>
                <p
                  className="text-sm leading-[1.55]"
                  style={{ color: "var(--tinta-media)" }}
                >
                  {p.desc}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

export default Alta;
