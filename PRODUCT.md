# Product

## Register

brand — para la landing pública (`/`). El panel interno (`/dueno`, `/reservas-dia`, etc.)
es registro **product** y se rige por otras reglas: densidad, velocidad y no cambiarle
la pantalla a quien la mira ocho horas por día.

## Users

Dueños de alojamientos chicos y medianos en Argentina: hoteles, hosterías, posadas y
cabañas de 10 a 30 habitaciones. No son técnicos. Hoy llevan las reservas en un cuaderno
o en un Excel que armaron ellos mismos, y el que sabe cómo funciona es una sola persona.

El contexto de uso de la landing no es una oficina: es el mostrador a las ocho de la
mañana con gente esperando el check-in, o la mesa de la cocina a las once de la noche
cuando ya se durmieron todos y hay que ver cómo cerró el día.

El trabajo que quieren resolver: dejar de tener el hotel en la cabeza.

## Product Purpose

Noctel reemplaza el cuaderno. Reservas y calendario del día, señas, restobar con ticket
térmico, stock, gastos, precios por temporada, analítica, chatbot de WhatsApp y una
página pública para que el huésped reserve solo.

Suscripción mensual, plan único, 25.000 ARS, 30 días de prueba sin tarjeta.

Éxito para la landing: que un dueño de posada entienda en diez segundos que esto es para
él y no para una cadena de quinientas habitaciones, y que se registre sin llamar a nadie.

## Brand Personality

**Cercana, despierta, sin vueltas.**

Habla de persona a persona, en rioplatense, con el vocabulario del oficio (seña, restobar,
mostrador, temporada). No explica lo que hace con adjetivos, lo muestra.

El nombre viene de la noche: la unidad real del negocio es la noche vendida, y el momento
en que este producto se usa de verdad es cuando el hotel ya cerró y hay que ver los números.

## Anti-references

- **Software corporativo viejo.** Azul institucional, fotos de archivo de gente con
  auriculares, aire de sistema de gestión de los 2000.
- **Startup de moda.** Fondo negro con degradados neón, animaciones en cada scroll,
  palabras en inglés. Suena a que en un año no existe más.
- **Plantilla de SaaS.** Grillas de tarjetas idénticas con un ícono redondeado arriba de
  cada título. Es exactamente lo que hay hoy y es lo que hay que sacar.
- **Portal de reservas tipo Booking.** Ese le habla al viajero; acá se le habla al dueño.

El diagnóstico del dueño sobre la versión actual fue "se siente hecho con IA": todo
correcto y nada memorable. Ese es el listón real.

## Design Principles

1. **Mostrar el producto, no describirlo.** Se prometen nueve funciones y hoy se ve una
   sola captura. Cada afirmación fuerte de la página debería poder verse funcionando.
2. **Jerarquía antes que simetría.** Nueve cosas del mismo tamaño equivalen a ninguna.
   El calendario del día y el chatbot no valen lo mismo y la página tiene que decirlo.
3. **Hotelería de verdad, no stock de oficina.** Las imágenes son de alojamientos chicos
   reales, no de gente sonriendo frente a un monitor.
4. **Hablar como el que atiende el mostrador.** Vocabulario del oficio, frases cortas,
   cero jerga de producto.
5. **No tocar el panel.** Los tokens de `globals.css` los comparten la landing y la
   aplicación. El lenguaje visual nuevo vive en la landing; el panel no se mueve.

## Accessibility & Inclusion

Objetivo WCAG AA: contraste 4.5:1 en texto de cuerpo, 3:1 en texto grande. Verificado,
no supuesto.

`prefers-reduced-motion` obligatorio en toda animación. El contenido nunca depende de una
transición para ser visible.

Sin modo oscuro, igual que la aplicación: la decisión original fue no cambiar de color
según el sistema operativo de cada persona, y la landing no tiene por qué contradecirla.
