import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

/*
 * Inter viene por next/font en vez de por un <link> a Google Fonts como en el
 * original: se auto-hospeda en el build, así que no hay request a un tercero ni
 * el parpadeo de texto sin estilo mientras baja la fuente.
 */
const inter = Inter({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700", "800"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Gestión hotelera",
  description: "Reservas, pedidos, stock y finanzas para alojamientos",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es" className={`${inter.variable} h-full`}>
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
      <body className="min-h-full">{children}</body>
    </html>
  );
}
