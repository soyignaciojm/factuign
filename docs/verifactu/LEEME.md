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
