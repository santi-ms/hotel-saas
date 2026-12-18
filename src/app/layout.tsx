import type { Metadata } from "next";
import localFont from "next/font/local";
import { ProveedorToast } from "@/components/Toast";
import { MARCA } from "@/lib/marca";
import "./globals.css";
/*
 * Las tipografías viven en el repo (src/app/fonts, versiones variables con
 * subset latino, licencia OFL al lado) y se cargan con next/font/local: no hay
 * request a un tercero ni el parpadeo de texto sin estilo mientras baja la
 * fuente, y el build no depende de poder descargar nada de Google Fonts.
 */
const inter = localFont({
  src: "./fonts/inter-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-inter",
  display: "swap",
});

/*
 * Las dos de abajo son SOLO de la landing, y no tocan el panel.
 *
 * El panel sigue en Inter porque cambiarle la tipografía a alguien que mira esa
 * pantalla ocho horas por día no es un rediseño, es una molestia.
 *
 * En la landing el contraste no lo hace una tipografía rara: lo hace la mezcla.
 * Onest lleva títulos y cuerpo, tranquila y legible, y Caveat entra SOLO en dos
 * o tres palabras por título, escritas a mano sobre la frase impresa. Es lo que
 * separa una página que parece salida de una plantilla de una que parece
 * escrita por alguien: no hace falta que la tipografía grite, hace falta que
 * alguien la haya tocado.
 *
 * Caveat es de uso en la landing y nada más. Nunca en párrafos: manuscrita en
 * texto corrido es ilegible.
 */
const caveat = localFont({
  src: "./fonts/caveat-latin-wght-normal.woff2",
  weight: "400 700",
  variable: "--font-mano",
  display: "swap",
});

const onest = localFont({
  src: "./fonts/onest-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-cuerpo",
  display: "swap",
});

export const metadata: Metadata = {
  title: MARCA,
  description: "Reservas, pedidos, stock y finanzas para alojamientos",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="es"
      className={`${inter.variable} ${caveat.variable} ${onest.variable} h-full`}
    >
      <head>
        {/*
         * Material Symbols para los iconos de la navegación. next/font no
         * sirve acá porque son ligaduras y necesitan el eje de variación
         * completo. `display=block` evita que se vean los nombres de los
         * iconos en texto plano mientras carga la fuente.
         */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=block"
        />
      </head>
      {/*
       * ProveedorToast va acá, en el layout raíz y por fuera del grupo (panel),
       * porque el login también tiene que poder mostrar mensajes: es el mismo
       * lugar que ocupaba <ToastProvider> alrededor de <App/> en el main.jsx
       * del original. Sin él, useToast() lanza "useToast debe usarse dentro de
       * ProveedorToast" y las doce pantallas que lo llaman no llegan a pintar.
       *
       * Es un componente de cliente, pero envolver a `children` desde un layout
       * de servidor no los convierte en cliente: viajan ya renderizados y se
       * insertan como hijos.
       */}
      <body className="min-h-full">
        <ProveedorToast>{children}</ProveedorToast>
      </body>
    </html>
  );
}
