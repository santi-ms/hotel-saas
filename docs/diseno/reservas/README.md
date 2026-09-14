# Diseño de la página pública de reservas

Fuente del diseño que está portado en `src/app/h/[slug]/reservar/`.
Canvas publicado: https://claude.ai/code/artifact/5ee42d5f-b985-4f6b-9a87-044e06aa66db

Dirección elegida: **Mostrador**. La página es el mostrador del hotel, no un
formulario del sistema. Misma familia visual que la landing (Onest, crema,
tinta, turquesa para la acción, ámbar para la plata; ver `.publico` en
`globals.css`), no la del panel.

- `Main.dc.html` — escritorio, paso 1 (fechas y huéspedes), con el panel
  "Tu estadía" a la izquierda.
- `Habitacion.dc.html` — escritorio, paso 2 (opciones).
- `Confirmacion.dc.html` — escritorio, paso 4.
- `Movil.dc.html` — celular, paso 2.
- `AlternativaFicha.dc.html`, `AlternativaPostal.dc.html` — bocetos de las
  dos direcciones descartadas, con su contra anotada.

Los valores del código (radios, alturas, tamaños, colores) son los de estos
archivos. Si se cambia el diseño, cambiar acá primero y portar después.
