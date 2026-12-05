# Veri*factu — documentación oficial y reglas que se siguen

Todo lo de `modules/verifactu/` se construye contra los ficheros de `oficial/`, descargados del portal de
desarrolladores de la Agencia Tributaria el 5-dic-2026. **Si Hacienda publica versiones nuevas, se descargan
otra vez y se repasan los tests antes de tocar el código.**

Portal: https://www.agenciatributaria.es/AEAT.desarrolladores/Desarrolladores/_menu_/Documentacion/Sistemas_Informaticos_de_Facturacion_y_Sistemas_VERI_FACTU/Sistemas_Informaticos_de_Facturacion_y_Sistemas_VERI_FACTU.html

| Fichero | Qué es | Versión |
|---|---|---|
| `SistemaFacturacion.wsdl` | Servicio web (SOAP 1.1) | tikeV1.0 |
| `SuministroLR.xsd`, `SuministroInformacion.xsd` | Esquema del envío: registros de alta y de anulación | tikeV1.0 |
| `RespuestaSuministro.xsd` | Esquema de la respuesta | tikeV1.0 |
| `ConsultaLR.xsd`, `RespuestaConsultaLR.xsd` | Consulta de lo enviado | tikeV1.0 |
| `errores.properties` | Códigos de error que devuelve Hacienda (ISO-8859-1) | — |
| `Veri-Factu_especificaciones_huella_hash_registros.pdf` | Cómo se calcula la huella | 0.1.2 |
| `DetalleEspecificacTecnCodigoQRfactura.pdf` | Código QR y su dirección | 0.5.0 |
| `Veri-Factu_Descripcion_SWeb.pdf` | Descripción del servicio web, control de flujo, ejemplos | ver portada |
| `Validaciones_Errores_Veri-Factu.pdf` | Validaciones de negocio | ver portada |
| `DsRegistroVeriFactu.xlsx` | Diseño de registro campo a campo | — |
| `FAQs-Desarrolladores.pdf` | Aclaraciones a desarrolladores | 4-dic-2025 |
| `EjemplosDeclaracionResponsable.pdf` | Modelos de declaración responsable (incluye fabricante extranjero) | — |

Los XSD se referencian entre sí por direcciones de `www2.agenciatributaria.gob.es`; para validar en local se usan
las copias de esta carpeta.

## Huella (especificación 0.1.2)

- SHA-256 de una cadena UTF-8; resultado en hexadecimal, **mayúsculas**, 64 caracteres.
- Cadena: `campo=valor&campo=valor…`, sin espacios al inicio ni al final de cada valor. Un campo sin valor se
  escribe `campo=` (p. ej. `Huella=` en el primer registro de la cadena).
- **Alta**, en este orden: `IDEmisorFactura`, `NumSerieFactura`, `FechaExpedicionFactura` (DD-MM-AAAA),
  `TipoFactura`, `CuotaTotal`, `ImporteTotal`, `Huella` (la del registro anterior), `FechaHoraHusoGenRegistro`
  (ISO 8601 con huso, p. ej. `2024-01-01T19:20:30+01:00`).
- **Anulación**: `IDEmisorFacturaAnulada`, `NumSerieFacturaAnulada`, `FechaExpedicionFacturaAnulada`, `Huella`
  (anterior), `FechaHoraHusoGenRegistro`.
- Los importes valen con uno o dos decimales; aquí se escriben siempre igual que en el XML.
- Ejemplos oficiales (son tests en `verifactu/tests/`):
  1. Alta, primer registro: emisor `89890001K`, `12345678/G33`, `01-01-2024`, `F1`, cuota `12.35`, total `123.45`,
     sin huella anterior, `2024-01-01T19:20:30+01:00` → `3C464DAF61ACB827C65FDA19F352A4E3BDC2C640E9E9FC4CC058073F38F12F60`
  2. Alta encadenada: `12345679/G34`, mismos importes, anterior = la del 1, `2024-01-01T19:20:35+01:00`
     → `F7B94CFD8924EDFF273501B01EE5153E4CE8F259766F88CF6ACB8935802A2B97`
  3. Anulación de la 2: anterior = la del 2, `2024-01-01T19:20:40+01:00`
     → `177547C0D57AC74748561D054A9CEC14B4C4EA23D1BEFD6F2E69E3A388F90C68`

## Código QR (especificación 0.5.0)

- Dirección (sistema que emite facturas verificables):
  - pruebas: `https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR?nif=…&numserie=…&fecha=DD-MM-AAAA&importe=N.DD`
  - producción: `https://www2.agenciatributaria.gob.es/wlpl/TIKE-CONT/ValidarQR?…`
- Solo esos cuatro parámetros, con codificación de URL en UTF-8 (`12345678&G33` → `12345678%26G33`). Los textos solo
  pueden llevar caracteres ASCII del 32 al 126; `numserie` como máximo 60 caracteres; el importe con punto decimal.
- QR ISO/IEC 18004, corrección de errores **M**, entre 30×30 y 40×40 mm, con al menos 2 mm de margen blanco (mejor 6).
- Va **al principio de la factura**, arriba, preferiblemente centrado; una sola vez, en la primera página.
- Encima, el texto «QR tributario:». Debajo, «Factura verificable en la sede electrónica de la AEAT» o
  «VERI*FACTU», con letra igual o mayor que la del resto de la factura.

## Entornos

- Pruebas externas: `prewww2.aeat.es` (el WSDL lista los puntos de entrada). Exige certificado electrónico cualificado.
- Producción: `www2.agenciatributaria.gob.es`.

## Cómo está hecho en OneWay

Se activa por instalación (`tenants.verifactu = { "enabled": true, "env": "test" | "prod" }`) y nace apagado: sin
activar, el programa factura como siempre.

| Pieza | Dónde |
|---|---|
| Huella, fecha, QR | `apps/instance/src/modules/verifactu/huella.util.ts` |
| NIF, tipos de factura, desglose de IVA por línea | `verifactu/fiscal.util.ts` |
| Qué exige emitir, contenido del registro, añadir a la cadena, comprobarla | `verifactu/registro.ts` |
| Identificación del programa y de su productor (bloque SistemaInformatico) | `verifactu/sistema.ts` — **subir `version` cuando cambie cómo se generan los registros** |
| Punto único de emisión (`issue`), anulación (`annul`), cobros y WhatsApp | `invoices/invoices.service.ts` |
| QR, leyenda, datos congelados y PDF fijo | `pdf/pdf.service.ts` (`verifactuMark`, `issuedView`) |
| Estado y comprobación de la cadena | `GET /v1/verifactu/status` |
| Base de datos | `db/migrations/036_verifactu.sql` |

Reglas que no se pueden romper:

- **El borrador no tiene número** (`BORRADOR-XXXXXXXX`). El definitivo se da al emitir; primero se reserva en la
  factura (`number_reserved_at`) y luego se registra: si el registro falla, la factura conserva su número y se
  reintenta. Una factura con número reservado ya no se borra. Así la serie no tiene huecos.
- **La cadena es una por instalación.** La huella depende del registro anterior, así que el programa la calcula
  leyendo el último registro y la función `verifactu_append` solo la acepta si la cadena no se ha movido
  (`CHAIN_MOVED` → se recalcula y se reintenta). En la misma transacción la factura queda emitida.
- **Candados en la base de datos**, además de los del programa: una factura con `issued_at` no se borra ni cambia de
  contenido (solo estado de cobro, enlaces y PDF); un registro no se borra ni cambia (solo el estado de su envío).
- **La factura emitida se pinta con `issue_snapshot`** (emisor y cliente tal como eran) y su PDF se genera una vez
  (`issued_pdf_path`).
- Con Veri*factu el IVA es el de cada línea y el descuento rebaja la base; sin Veri*factu se calcula como antes.
- Rectificativas: serie propia (secuencia `credit_note`), por diferencias (`I`), espejo de la original, que pasa a
  «rectificada» cuando la rectificativa se emite. Anular (estado «cancelada» sobre una emitida) añade un registro
  de anulación.

Cómo se ha probado el SQL (en este servidor no hay PostgreSQL): con PGlite (PostgreSQL en memoria) cargando
`db/factuign-instalacion.sql` entero dos veces y ejercitando candados, cadena, anulación y dos emisiones a la vez.
El QR se ha comprobado pintando una factura y leyendo el código de vuelta.

### Envío a la Agencia Tributaria

| Pieza | Dónde |
|---|---|
| XML de la petición y lectura de la respuesta | `verifactu/xml.ts` |
| Certificado del cliente | `verifactu/cert.ts` |
| Cola de envío, subsanación, avisos, ajustes | `verifactu/verifactu.service.ts` (`/v1/verifactu/*`) |

- **Certificado**: el cliente sube su `.p12`/`.pfx` con la contraseña. Se abre con `node-forge` (los exportados con
  cifrado antiguo RC2/3DES, habituales, Node no los lee) y se guarda ya convertido a PEM en
  `<carpeta de datos>/verifactu/certificado.json` con permisos `0600`. No se conservan ni el fichero ni la
  contraseña, y la clave no sale por la API. Los certificados de sello entran por `www10` / `prewww10`.
- **Cola**: cada minuto (`@Cron`), los registros `pending` en orden de cadena, mil como mucho. Se respeta
  `TiempoEsperaEnvio` (se guarda en `verifactu_chain.wait_seconds`). Si el envío falla entero (sin conexión, error
  general del servicio) todos siguen pendientes y se reintenta a 1, 2, 4… minutos hasta 6 horas; al quinto intento
  se avisa por correo. Un registro rechazado no frena a los siguientes.
- **Subsanación**: un registro rechazado (o aceptado con errores) no se edita: tras corregir el dato en la ficha,
  «Volver a enviar» añade a la cadena un registro nuevo de la misma factura con `Subsanacion=S` y `RechazoPrevio=X`
  (o `N`), marca el anterior como `superseded` y actualiza los datos congelados de la factura. No cambia número,
  fecha ni importes.
- **Entornos**: `test` → `prewww1.aeat.es`; `prod` → `www1.agenciatributaria.gob.es`. Con registros ya creados no se
  apaga Veri*factu ni se cambia de entorno. **Pasar de pruebas a real exige una instalación sin registros**: las
  facturas de prueba llevan un QR del entorno de pruebas y están en la misma cadena.
- El XML se ha validado contra `SuministroLR.xsd` y `SuministroInformacion.xsd` con `xmllint` para alta, alta con
  varios tipos de IVA, exenta, no sujeta, inversión del sujeto pasivo, simplificada, rectificativa, subsanación y
  anulación. **Nunca se ha enviado nada a la Agencia Tributaria**: falta un certificado español.

Pendiente: pantallas, declaración responsable y la validación real.
