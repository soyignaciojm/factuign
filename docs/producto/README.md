# factuIGN como producto (rama `producto`)

Esta rama convierte la instalación de Ignacio en un programa que sirve a cualquier consultor o formador.
**No se despliega en la instalación de Ignacio** (que sigue en `main`) hasta que él lo decida.

## Hecho — fase 1, parte 1: identidad y reglas del agente
- `apps/instance/src/common/business-profile.ts`: **perfil del negocio** (`tenants.business`, migración `034_tenant_business.sql`).
  Campos: quién firma (`signer_name`, `signer_role`, `show_photo`), qué no explica gratis el agente (`no_teach`),
  casos de videollamada (`call_cases`), llamada por teléfono (`phone_call`), embudos (`pipelines`, `default_pipeline`).
  Sin columna o vacío → valores por defecto genéricos.
- El agente (`aiReply`), los correos (`NotificationsService`: firma, remitente, foto), los borradores de respuesta,
  el chat web, los informes de reunión y las plantillas de formación ya no llevan el nombre ni los datos de Ignacio.
- Systeme.io es opcional: sin clave no se envía nada; sin embudos el agente no propone ninguno.
- `GET/PUT /v1/company/business` + Configuración → «Negocio y agente» (`BusinessSection.tsx`).
- `docs/producto/perfil-ignacio.sql`: los valores con los que la instalación de Ignacio se comporta igual que antes
  (ejecutar tras la 032 el día que pase a esta versión).

## Probado
Simulación del agente (sin envíos ni escrituras) con el perfil de Ignacio y con una consultora de marketing inventada.
No probado todavía: la pantalla «Negocio y agente» en el navegador y una instalación real con otra base de datos.

## Pendiente de la fase 1
1. Asistente inicial (primeros pasos) que guíe: empresa → qué vende → reglas del agente → conexiones → prueba del agente.
2. Plantilla guiada para el texto del negocio (`ai_agent_custom_prompt`).
3. Pasar a la base de datos lo que vive en ficheros (`webchat.json`, `whatsapp-links.json`, `email-drafts.json`, foto).
4. PDF: quitar la dependencia de `/home/ignaciojm/pdf-engine.js`.
5. Textos de pantalla que dan por hecho «formación» (p. ej. estado «No quiere la formación»).
6. Página de licencia bloqueada: el contacto del proveedor está fijo en el código (`LicenseBlockedPage.tsx`).
