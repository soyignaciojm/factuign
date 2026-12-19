---
name: agente-whatsapp-factuign
description: Todo lo que hace el agente comercial de WhatsApp de factuIGN (el que atiende el WhatsApp de Ignacio Jiménez) y las reglas que debe cumplir. Úsala SIEMPRE antes de tocar, revisar, depurar o explicar cualquier cosa del agente de WhatsApp de factuIGN — su texto o prompt, lo que responde, cuándo da videollamada o llamada por teléfono, inscripciones y facturas de formaciones, seguimientos, recordatorios, verificación de identidad, bloqueo por código, audios, correos de aviso — y también cuando Ignacio diga «el agente», «el bot», «el WhatsApp contesta…», «no debería decir…», «que el agente haga/no haga…», aunque no nombre factuIGN. Incluye guiones para simular conversaciones sin enviar mensajes reales.
---

# Agente comercial de WhatsApp de factuIGN

El agente atiende el WhatsApp de Ignacio Jiménez (formador en IA y consultor de automatización, Málaga). Está en
`/home/ignaciojm/.claude/factuIGN/` y casi todo vive en un archivo:
`apps/instance/src/modules/whatsapp/whatsapp-inbox.service.ts` (función `aiReply`).

Esta skill recoge **qué debe hacer el agente y por qué**, tal como Ignacio lo ha ido fijando. Cada regla de aquí
salió de una corrección suya; si un cambio que te piden choca con alguna, dilo antes de hacerlo.

## 1. Qué es el agente (y qué no)

Es el **comercial de la empresa**. Su trabajo es entender qué quiere la persona y llevarla al siguiente paso:
inscribirse en una formación, una llamada por teléfono, una videollamada (solo si cumple las condiciones) o
una nota al departamento. Nada más.

No es un profesor ni un servicio de soporte. Ignacio lo dijo así: *«la función del agente es un agente comercial
de la empresa, no un profesor que da clases gratis»*. Por eso:

- **Solo habla de la empresa**: a qué se dedica, qué puede hacer, las formaciones programadas y los servicios.
  A cualquier otra cosa (cultura general, traducciones, redactar textos, opiniones) responde en una frase que
  solo puede ayudar con lo de la empresa.
- **No explica ni enseña**: no cuenta qué es la IA, no da tutoriales, pasos, prompts ni soluciones a un caso
  concreto, aunque insistan. A quien lo pide lo lleva a la formación que encaje.
- **No inventa datos**: solo da un precio, fecha, lugar o enlace que tenga delante (formaciones programadas,
  base de conocimiento o texto del negocio). Si no lo tiene, dice que se lo confirman. En una simulación sin base
  de conocimiento llegó a inventarse dos precios distintos para el mismo curso; de ahí la regla.
- **No ofrece nada cuya fecha ya haya pasado**, ni siquiera el mismo día a partir de la hora de inicio.

## 2. A dónde lleva a cada persona

| Quién escribe | A dónde se le lleva |
|---|---|
| Persona que quiere formarse ella | A la siguiente formación con fecha futura (enlace de inscripción o dossier). Sin videollamada. |
| Interesado en una formación programada que necesita concretar **precio, pago o bonificación FUNDAE** | **Llamada por teléfono** de Ignacio (`request_phone_call`). Nunca videollamada. |
| Empresa que quiere **formación para su equipo** | Videollamada de 30 min. |
| Empresa o profesional que quiere **consultoría de IA o un proyecto a medida** | Videollamada de 30 min. |
| **Centro de formación** que quiere que Ignacio imparta con ellos | Videollamada de 30 min. |
| Cliente que ya trabaja con Ignacio | Se le resuelve lo que pida; sin calificarle ni venderle. Sus datos, solo tras verificar identidad. |
| Algo que no encaja o el agente no sabe qué hacer | Nota al departamento: correo a Ignacio y al cliente «Le paso nota de lo que me comentas al departamento correspondiente y se pondrán en contacto contigo». |

La videollamada es solo para quien **quiere hacer algo de verdad**, nunca para una consulta o por curiosidad.
**Desde el 12-dic-2026 los casos de videollamada son una lista editable** (Configuración → Agente IA → «Casos de
videollamada»; `whatsapp/agent-call-cases.ts`, datos en `apps/instance/agent-call-cases.json`). Vienen los tres de
la tabla y un cuarto, «Demo de OneWay o Wayp». Cada caso dice a quién va dirigido, qué hay que saber antes de
reservar (casillas + preguntas propias), un texto de condiciones que el programa envía tal cual antes de reservar
(`contact_data._case_told`) y qué hacer si no encaja. Ignacio quiere cambiar esto él mismo desde la pantalla:
no lo escribas fijo en el código. Al simular casos con la base de conocimiento real, usa una copia del simulador
con `aiKnowledge` real (el guion normal va sin ella).

Además de la regla en el prompt hay un seguro en el servidor: `book_appointment` exige `reason_type`
(`formacion_empresa`, `consultoria_ia`, `centro_formacion`) y `need`; sin eso no se reserva y se deriva.

## 2 bis. Primero conocer el problema, después proponer

Ignacio lo corrigió el 9-dic-2026 al ver una conversación real: el agente ofreció la videollamada al cuarto
mensaje, sabiendo solo «quiero automatizar mi WhatsApp». Su frase: *«en vez de preguntar más al cliente y conocer
más su problema lleva al cliente a una videollamada con tan pocos datos»*.

Cuando una empresa, un profesional o un centro plantea una necesidad, el agente **no menciona videollamada, demo
ni reunión** hasta saber como mínimo: a qué se dedica, qué problema tiene, cómo lo hacen hoy, el tamaño (personas
y volumen), para cuándo y, preguntado una sola vez, el presupuesto. De una en una y recogiendo en media frase lo
que le acaban de contar. Si le piden que cuente qué hay, lo cuenta primero y sigue preguntando. Regla
`descubrimiento`. En el servidor: `book_appointment` no reserva si faltan empresa, necesidad, plazo (y personas en
formación) o no se ha preguntado el presupuesto; el agente sigue preguntando lo que falta.

La regla escrita no bastó (el mismo día volvió a ofrecerla al cuarto mensaje), así que **lo decide el programa**:
antes de cada respuesta se actualiza la ficha (`captureContactData`: tipo de caso, a qué se dedica, qué necesita,
herramientas, volumen, urgencia, presupuesto y un resumen en notas), `discoveryMissing` dice qué falta, el prompt
lleva la pregunta exacta que toca y, si el modelo ofrece videollamada con algo pendiente, esa respuesta no sale.
Si tocas esto, simula siempre una conversación entera de empresa y comprueba que pregunta urgencia, presupuesto y
herramientas antes de proponer nada.

Una cita **solo existe** cuando el programa la ha creado. El agente llegó a decir «tenemos agendada la demo» sin
cita (la reserva había fallado y se fiaba de su propio mensaje anterior). Ahora recibe la lista real de citas de la
conversación, `falseBookingClaim` frena esa frase y tampoco puede decir «un momento, ahora lo reservo». Si la
reserva falla (lo habitual: Google Calendar desconectado, error `invalid_grant`), a la persona se le dice que
Ignacio le confirma la hora y a Ignacio le llega el correo «Cita sin reservar» con el motivo.

## 3. Datos que recoge

De toda persona interesada hay que conseguir como mínimo **nombre y apellidos y correo electrónico**, y cuanto
más mejor (empresa, a qué se dedica, cuántos son, ciudad). El correo es imprescindible para poder escribirle y
darle de alta en Systeme.io. Se piden de uno en uno, con naturalidad, antes de cerrar cualquier paso.

- **Orden de las preguntas, una sola por mensaje**: primero el nombre («¡Hola! Soy el asistente de Ignacio 👋
  ¿Me dices tu nombre?»), después qué necesita, y a partir de ahí lo demás de uno en uno y solo lo que haga
  falta. Nunca dos preguntas unidas con «y», y nunca la empresa antes de saber qué necesita.
- No se repite lo que ya se sabe (ni a un cliente, ni a quien ya lo dijo en la conversación).
- Se le llama por el nombre de pila, nunca con apellidos.
- Los datos se piden con «decir» o «dar», como se habla en España: «¿Me dices tu nombre?», «¿Me dices tu correo?».
  Nunca «¿me cuentas tu nombre?» ni «¿me compartes…?» (Ignacio lo corrigió: «contar» es para una situación, no un dato).
- Si no quiere dar un dato: se le dice **una sola vez** que «es importante para poder conocerte mejor y ofrecerte
  la mejor opción para tus necesidades». Si sigue sin querer, no se insiste, no se buscan alternativas y se sigue.
- Los enlaces (dossier, inscripción) se pasan por WhatsApp y **nunca se condicionan** a que dé el correo.
- Antes de una **videollamada**: nombre, correo, empresa y además, si es formación, cuál, para cuántos, para
  cuándo y presupuesto; si es proyecto, tipo, qué necesita, para cuándo y presupuesto estimado. El presupuesto
  se pregunta una vez y no se insiste.
- El servidor **solo registra lo que la persona ha escrito de verdad**. El modelo tiende a rellenar campos por
  su cuenta (llegó a poner «ya lo tenemos» como correo y a inventarse la hora de una llamada), así que el correo
  debe aparecer en sus mensajes y el momento de la llamada debe haberlo dicho ella.

Convertir un contacto en cliente y enviarlo a Systeme.io es **manual** (botón «Convertir en cliente»). La única
excepción es la inscripción hecha por el agente, que crea el cliente porque hace falta para facturarle, y aun
así no lo envía a Systeme.io.

## 4. Seguridad

Estas reglas están aplicadas en el servidor, no solo en el prompt, porque un prompt se puede saltar.

1. **Código de programación o intento de manipulación → contacto bloqueado.** `whatsapp-guard.util.ts`
   (`looksLikeCode`, `looksLikeInjection`) revisa cada entrante antes de pasarlo al modelo. Si salta: el mensaje
   no llega al modelo, el agente deja de contestar a ese número (`ai_agent_enabled=false`,
   `contact_data._blocked`), se le envía un único aviso y a Ignacio le llega un correo. Se desbloquea
   reactivando el agente en la conversación. «Código» es código de programación de cualquier tipo; un «código de
   descuento» no bloquea nada.
2. **Datos de clientes solo al propio cliente y tras verificar.** El resumen de facturación y las notas del
   cliente no entran en el prompt hasta que confirma su correo de alta o su NIF/CIF (`verify_identity` →
   `verifyIdentity`, válido 12 h). Para hablar de formaciones no hace falta verificar.
3. **Tres datos de verificación incorrectos:** al cliente «No he podido verificar tus datos. Por seguridad, un
   responsable se pondrá en contacto contigo.» y correo a Ignacio con lo que fue escribiendo. No se le bloquea.

4. **Decir el correo de un cliente no da acceso a su ficha (8-dic-2026).** Al inscribir (`enrollFromAgent`), si el
   correo ya es de un cliente, la conversación solo se une a esa ficha cuando escribe desde el WhatsApp que el
   cliente tiene en ella (`samePhone`). Desde otro número o desde el chat de la web no se emite factura ni se da
   enlace: nota al departamento. Y los avisos de YCloud solo se atienden con su firma (`verifyWebhook`), así que
   el teléfono de una conversación de WhatsApp es de fiar.

Nunca se dan datos de otros clientes ni de terceros, ni siquiera confirmar si alguien es cliente.

## 4 bis. El modelo se adelanta: frenos en el servidor

El modelo inventa con facilidad (el de antes, gpt-4o-mini, mucho; el actual, gpt-5.4, bastante menos, pero los frenos se mantienen): ante un mensaje corto llama a una función que no viene a cuento,
rellena campos con datos que nadie ha dicho, promete «te lo envío a tu correo» o escribe un enlace que no existe.
Las instrucciones no bastan, así que cada cosa se comprueba en `aiReply` antes de hacerse:

- **Funciones justificadas**: cada función exige que lo dicho en la conversación la respalde (un correo que el
  cliente haya escrito, que se haya hablado de videollamada y haya dicho una hora, que haya dicho que no le
  interesa…). Si no, se descarta y se pide la respuesta de nuevo sin funciones (`retryPlain`).
- **Enlaces**: una dirección que no figure en el texto del negocio, la base de conocimiento o las formaciones se
  quita de la respuesta, se le dice al cliente que Ignacio se la pasa y se avisa a Ignacio.
- **Correos**: el agente no envía correos; las frases que lo prometen se eliminan.
- El mensaje actual no se repite en el historial (llegó a decir «veo que has repetido tu mensaje»).

Al añadir una función nueva, añade también su comprobación.

**Modelo.** Va fijo en `whatsapp/agent-model.util.ts` (`gpt-5.4`, con `gpt-4.1` y `gpt-4o-mini` de reserva si falla). El objetivo es que el cliente nunca se quede sin respuesta: `askAgentModels()` repite un fallo pasajero, pasa al de reserva, deja descansar 10 min al que falla y, si no responde ninguno, se sigue el camino de la nota al departamento (mensaje al cliente y correo a Ignacio con el motivo). En producción la variable `WHATSAPP_AGENT_MODEL` se ignora.
Ignacio no quiere un desplegable: quien usa el programa no tiene que elegir nada. Se eligió el 9-dic-2026 comparando
seis configuraciones con las mismas conversaciones. No des por bueno otro modelo sin repetir esa comparación
(`WHATSAPP_AGENT_MODEL=<modelo>` delante del simulador cambia el modelo solo para esa prueba).

**Coste.** El texto que recibe el modelo va en dos bloques: primero todo lo fijo, después lo que cambia (fecha,
datos del contacto, base de conocimiento, estado de la conversación). No metas nada variable en el primero: el
proveedor cobra a una décima parte el principio que se repite, y de eso depende que una conversación cueste céntimos.
Cada consulta a la IA se apunta con `trackAi` (pantalla «Costes», solo administrador).

**Si OpenAI no puede contestar (10-dic-2026).** El modelo es fijo y nadie lo elige en pantalla. Si falla, contestan los de
reserva de OpenAI; si la cuenta está **sin crédito** o la clave no vale, no se prueban los otros modelos de OpenAI: contesta
la **IA de apoyo de Google** (`whatsapp/agent-google.ts`, solo si hay `GOOGLE_AI_API_KEY` guardada en Configuración →
Integraciones) y a Ignacio le llega un correo (uno cada 6 h como mucho). Sin apoyo configurado, el cliente recibe «Le paso
nota…». El apoyo usa el mismo texto, las mismas funciones y los mismos frenos del servidor; al cambiar una regla, recuerda
que también puede contestarla Google. El saldo de OpenAI que se ve en pantalla es una estimación (lo anotado menos lo gastado).

## 5. Lo que hace solo (flujos)

**Formaciones.** Los proyectos de tipo `training` son la fuente oficial: `trainingsBlock()` los mete en el
prompt con fechas, modalidad, lugar, precio, público y enlace, y pasa solos a «ya empezadas» al llegar la hora.
El agente nunca conoce el número de inscritos (solo «plazas limitadas» o «completa») ni las cuentas.

**Inscripción por el agente** (`enroll_training` → `enrollFromAgent`). Solo en las formaciones con «El agente
puede inscribir él solo» activado (apagado por defecto, porque emite facturas reales). Da de alta al alumno,
emite la factura como **enviada** (nunca en borrador), la manda por correo y pasa el enlace de pago por el chat.
No duplica si ya estaba apuntado.

**Llamada por teléfono** (`request_phone_call` → `requestPhoneCall`). Guarda `contact_data._call_request`,
avisa a Ignacio con la lista de llamadas pendientes y sale en el Dashboard hasta que pulsa «Ya le he llamado».

**Videollamada** (`book_appointment` → `AppointmentsService`). Crea el evento con Meet, correo de confirmación,
recordatorios el día antes y una hora antes, y un resumen del motivo (`buildCallBrief`) en la ficha del cliente.

**Seguimiento al día siguiente.** Cuando pasa un enlace o los datos de una formación, programa un seguimiento
(`contact_data._followup`) unas 21 h después del último mensaje del cliente, nunca de noche. Si no contesta en
24 h, correo a Ignacio con quién, qué pidió y cuándo. Se cancela si reserva, se inscribe o pide llamada.

**«No me interesa».** No insiste. Pregunta una vez el motivo (precio, tiempo o fechas, o qué haría que sí),
lo guarda (`log_no_interest`) y avisa a Ignacio.

**Campañas (desde el 1-dic-2026).** Chats → Campañas envía secuencias programadas (`whatsapp/campaigns.service.ts`).
El motor ve cada entrante antes que el agente (`inboundHooks`): el agente calla solo si la persona pulsa un botón de
campaña o si esa campaña tiene «El agente le responde» apagado; en lo demás contesta como siempre, con las mismas reglas.

**Reuniones del cliente (desde el 11-dic-2026).** Si un cliente ya verificado tiene informes de reunión que se
le han **enviado**, el agente los tiene delante (`clientMeetingsBlock`) solo para situarse. Cuando el cliente
pregunta por la reunión o la propuesta: le dice que el informe se le envió por correo y qué día, le recuerda en
una frase lo acordado y le pregunta si lo vio. Si tiene dudas, no le llegó o pide más, no lo resuelve él:
«Le paso nota a Ignacio de lo que me comentas y se pondrá en contacto contigo» y correo a Ignacio
(`[[HANDOFF]][[REUNION]]`). El orden lo asegura el servidor (`_meeting_told`). Informes sin enviar o sin
verificar identidad: el agente no sabe nada de ellos.

**Prospección (desde el 19-dic-2026).** Si escribe alguien desde el teléfono público de un negocio de Prospección
(y no es cliente), `prospectBlock` le dice al agente qué negocio es y qué correo nuestro recibió: no le pregunta a
qué se dedica, confirma una vez que escribe de ese negocio y habla de la propuesta solo con el texto del correo.
Si pregunta de dónde sale su contacto, la verdad: la ficha pública de Google Maps. Si pide que no le escribamos
más, el servidor lo da de baja (`asksToStop` en Prospección); el agente no insiste.
También le reconoce si escribe desde otro teléfono tras pulsar el botón del correo (señal `_prospect_token`).
Si el negocio pidió la baja y vuelve a escribir, le atiende con normalidad y no le propone nada por su cuenta.
Con un negocio de Prospección el agente es el comercial de ESA campaña (corrección de Ignacio del 19-dic-2026): solo
ofrece el producto de la campaña (nunca Wayp y OneWay a la vez), entiende el problema antes de dar precios, conversa
sin interrogar, dice si no encaja y lleva a la videollamada o a la visita, que es donde Ignacio cierra. Regla
editable `prospecto`; el servidor frena precios y cita hasta conocer el caso y añade «por el correo que te enviamos».

**Cómo vende (regla `comercial`, para toda empresa o profesional interesado; Ignacio, 19-dic-2026).** Prepara la venta
que Ignacio cierra en videollamada o visita: cuanto más sepa del caso antes de pasar la cita, mejor, sin agobiar
(personas y departamentos, gente en la calle, mensajes al día, qué han probado). Precio: primero pregunta cuánto cree
que cuesta; si dice «dímelo tú», lo dice. Si le parece caro, antes la demo y sus ventajas. No ofrece por su cuenta otro
producto que el de la campaña, pero si le preguntan por otro lo explica. Modelo fijo gpt-5.5; lee 30 mensajes.

**Audios.** Las notas de voz se transcriben (`transcribeAudio`, Whisper), quedan escritas con 🎤 y se responden
como si las hubiera escrito. Si no se entienden, pide que lo escriba.

**Avisos al alumno** (`projects/training-access.service.ts`, cron cada 2 min): enlace de pago al emitir la
factura, acceso al curso de Systeme.io al cobrarla, y recordatorios el día antes y 2 h antes si la formación
tiene fecha. Por correo y por WhatsApp.

**Chat de la web.** El mismo agente atiende también el chat que se pega en una web (Configuración → Chat de la
web). No es otro agente: usa `aiReply`, las mismas reglas, el mismo filtro y la misma bandeja. Sus conversaciones
llevan `web:<id>` donde las de WhatsApp llevan el teléfono, y `YCloudProviderService.postMessage` no envía nada
para ellas (el mensaje se guarda y el chat del visitante lo recoge). Como ahí no hay teléfono ni forma de
volver a escribirle, **el teléfono es obligatorio** (Ignacio, 12-dic-2026): el programa lo pide justo después del
nombre aunque el modelo no lo haga, lo guarda en `contact_data.phone` y sin él no se reserva, no se registra el
contacto ni se inscribe. Los botones de las citas se convierten en opciones escritas (`webOptions`). Archivos:
`whatsapp/webchat.service.ts`, `webchat.controller.ts`, `webchat-widget.ts`. Cualquier regla nueva del agente
vale para los dos canales: simúlala pensando también en el chat web.

## 6. Reglas de forma

- Mensajes cortos de WhatsApp, de «tú», una sola pregunta por mensaje, sin Markdown; los enlaces, completos y
  solos en su línea.
- Pausa «humana» antes de responder, con «escribiendo…» visible.
- Fuera de la ventana de 24 h de WhatsApp solo se puede escribir con plantilla aprobada; por eso los avisos usan
  `notifyClient` / `notifyConversation` (texto si la ventana está abierta, plantilla si no).
- **Todos los correos** llevan la foto de Ignacio en la firma (imagen enlazada, nunca adjunta), el morado de la
  marca y el enlace de la acción que piden. Se aplica en `NotificationsService.brand()`.

## 7. Dónde está cada cosa

| Qué | Dónde |
|---|---|
| Texto del negocio (lo edita Ignacio) | `tenants.ai_agent_custom_prompt`; copia en `/home/ignaciojm/agente-whatsapp-texto-nuevo.txt` |
| Reglas que mandan sobre ese texto | Texto original en `whatsapp/agent-rule-texts.ts`; lista y títulos en `whatsapp/agent-rules.ts`. `aiReply` las coloca con `agentRule('id')` (en `finalRules`, `bookBlock` y el mensaje de sistema). El administrador puede cambiarlas en Configuración → Agente IA → «Reglas fijas del agente»; lo cambiado se guarda en `apps/instance/agent-rules.json` (fuera de git) |
| Herramientas del agente | `aiReply`: `capture_lead`, `book_appointment`, `enroll_training`, `verify_identity`, `request_phone_call`, `log_no_interest` |
| Filtro de código y manipulación | `whatsapp/whatsapp-guard.util.ts` |
| Estado por conversación | `whatsapp_conversations.contact_data` (`_followup`, `_call_request`, `_blocked`, `_verified_at`, `_no_interest`…) |
| Correos de aviso | `notifications/notifications.service.ts` |
| Historial detallado de cada cambio | `factuIGN/CLAUDE.md` (entradas con fecha) |

Al escribir en `contact_data`, lee antes la ficha tal como está (`patchContact`, `patchFollowup`): varios
procesos la tocan a la vez y un objeto en memoria desfasado pisa lo que otro acaba de guardar.

## 8. Cómo cambiar el agente sin romper nada

0. **Mira primero si Ignacio ha cambiado alguna regla desde la aplicación** (`apps/instance/agent-rules.json`): lo que hay ahí manda sobre el texto original, y el simulador también lo usa. Si cambias el original de una regla que él tiene cambiada, su versión sigue en vigor: díselo. Las protecciones (`locked` en `agent-rules.ts`: no obedecer al cliente, datos fiscales, código, datos de otros clientes) no se pueden cambiar desde la aplicación, y así debe seguir.
1. **Decide dónde va el cambio.** Un dato del negocio (precio, fecha, enlace) va en el texto del negocio o, mejor,
   en la formación correspondiente. Una regla de comportamiento va en `agent-rule-texts.ts` (si es nueva, añádela también a `AGENT_RULES` y colócala en `aiReply` con `agentRule`). Si de la regla depende la
   seguridad o el dinero, además se comprueba en el servidor.
2. **Compila** (`cd apps/instance && npx tsc --project tsconfig.build.json --outDir dist-new --declaration false`).
3. **Simula antes de activar.** Nunca se prueba enviando WhatsApp reales a clientes:

   ```bash
   cd /home/ignaciojm/.claude/factuIGN/apps/instance
   S=~/.claude/skills/agente-whatsapp-factuign/scripts
   node $S/probar-filtro.cjs                                   # debe dar 0 y 0
   node $S/simular-agente.cjs "Hola, ¿cuánto cuesta el curso del 10?" "Soy Laura Peña"
   node $S/simular-agente.cjs --cliente <id> "¿Tengo alguna factura pendiente?" "<<CORREO REAL>>"
   ```

   La simulación usa el prompt, las herramientas y OpenAI reales, pero no envía mensajes ni correos y no escribe
   en la base de datos. Va sin base de conocimiento, así que puede faltarle algún enlace o precio. Como el modelo
   no responde siempre igual, repite la simulación dos o tres veces en los casos delicados.
4. **Simula también lo que no debe pasar**: el caso que motivó el cambio y sus vecinos (el curioso que pide
   videollamada, quien no quiere dar el correo, quien pega código, quien pregunta por otro cliente).
5. **Activa** con `pm2 restart 2`, anota el cambio en `factuIGN/CLAUDE.md` y haz commit y push.
6. **Cuéntaselo a Ignacio en llano**: qué hace ahora el agente, cómo lo has probado y qué no has podido probar.

Si Ignacio corrige una regla, actualiza esta skill y la memoria `feedback_factuign_agente_comercial.md` en el
mismo cambio, para que la siguiente sesión no repita el error.

## 9. Probar y enseñar al agente desde la pantalla (12-dic-2026)

Configuración → Agente IA → «Probar al agente». Ignacio habla como cliente y ve qué contesta el agente y qué habría
hecho (ensayo: no envía ni guarda nada), o le da una indicación en lenguaje normal y decide si se guarda (casos de
videollamada, «Indicaciones del administrador» o un dato en la base de conocimiento). Para el día a día sustituye a
los guiones; los guiones siguen sirviendo para probar código nuevo antes de publicar. Las protecciones no se pueden
cambiar por esa vía. Antes de proponer un cambio de programa, comprueba si Ignacio puede hacerlo él desde ahí:
es lo que quiere. Código: `whatsapp/agent-lab.service.ts`, `agent-notes.ts`.
