# Veri*factu en OneWay: guía para ponerlo en marcha

Esta guía es para quien usa OneWay para facturar en España. Explica qué necesitas, cómo activar Veri*factu y qué cambia en tu día a día.

## Qué hace OneWay con Veri*factu activo

- Cada factura que emites queda registrada con una huella que la enlaza con la anterior.
- La factura lleva un código QR con el que tu cliente puede comprobarla en la web de la Agencia Tributaria.
- OneWay envía el registro de cada factura a la Agencia Tributaria por ti, de forma automática.
- Una factura emitida ya no se puede modificar ni borrar. Si hay un error, se rectifica o se anula.

## Antes de empezar

1. **Datos de tu empresa** (Configuración → Empresa): razón social, NIF y país «ES».
2. **Un certificado electrónico** de tu empresa, o tuyo si eres autónomo, en un fichero `.p12` o `.pfx` con su contraseña.

### Cómo conseguir el certificado

| Quién eres | Qué certificado pedir | Dónde |
|---|---|---|
| Autónomo | Certificado de persona física | Sede electrónica de la FNMT (Fábrica Nacional de Moneda y Timbre) |
| Sociedad | Certificado de representante de persona jurídica | Sede electrónica de la FNMT |

También sirven los certificados cualificados de otras entidades admitidas por la Agencia Tributaria. Si tu gestoría presenta por ti, puede usarse el suyo si tiene la representación: consúltalo con ella.

### Cómo sacar el fichero `.p12` o `.pfx`

Si el certificado está instalado en tu ordenador, hay que exportarlo **con la clave privada**:

- **Windows**: abre «Administrar certificados de usuario» → Personal → Certificados → botón derecho sobre el tuyo → Todas las tareas → Exportar → «Exportar la clave privada» → formato PFX → pon una contraseña.
- **Mac**: abre «Acceso a Llaveros» → Mis certificados → botón derecho sobre el tuyo → Exportar → formato `.p12` → pon una contraseña.
- **Firefox**: Ajustes → Privacidad y seguridad → Ver certificados → Sus certificados → Hacer copia.

Si al exportar no te deja incluir la clave privada, el certificado se instaló sin permitirlo y hay que volver a pedirlo.

## Activarlo

1. Entra en **Configuración → Veri*factu**.
2. En «Certificado electrónico», elige el fichero, escribe su contraseña y pulsa **Subir certificado**. Verás el titular y la fecha de caducidad. El NIF del certificado debe coincidir con el de tu empresa.
3. Pulsa **Activar Veri*factu**.

El certificado se guarda solo en tu instalación. La contraseña no se conserva y el fichero no se puede descargar desde OneWay.

Una vez emitida la primera factura, Veri*factu ya no se puede apagar.

![Configuración de Veri*factu](capturas/configuracion-verifactu.png)

## Qué cambia al facturar

- **El número se asigna al emitir.** Mientras es borrador, la factura aparece «Sin número» y la puedes cambiar o borrar.
- **Al emitir se te pide confirmación**, porque desde ese momento la factura es definitiva.
- **Tu cliente necesita NIF** en las facturas completas. Si es extranjero, indica en su ficha el país y el tipo de identificación.
- **Factura simplificada** (sin datos del cliente): hasta 3.000 € con IVA incluido.
- **Líneas sin IVA**: hay que elegir el motivo (exenta, no sujeta o inversión del sujeto pasivo). Si dudas, pregunta a tu gestoría.
- **Para corregir una factura emitida**, crea una factura rectificativa desde la lista de facturas.

## Seguir los envíos

En la lista de facturas, la columna **Hacienda** muestra cómo va cada una:

| Estado | Qué significa | Qué hacer |
|---|---|---|
| Pendiente de envío | Se enviará sola en unos minutos | Nada |
| Registrada | La Agencia Tributaria la ha aceptado | Nada |
| Aceptada con errores | Aceptada, pero con algún dato que corregir | Corrige el dato y pulsa «Volver a enviar» |
| Rechazada | No se ha aceptado | Lee el motivo, corrige el dato y pulsa «Volver a enviar» |

El detalle está en **Configuración → Veri*factu → Registros de facturación**. Si un envío falla varias veces o el certificado va a caducar, recibirás un correo de aviso.

## Lo que OneWay no cubre

País Vasco y Navarra (tienen su propio sistema), Canarias (IGIC), recargo de equivalencia y regímenes especiales. Si es tu caso, no actives Veri*factu y consúltanos antes.
