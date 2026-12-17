import { cleanSearch } from '../../common/supabase.service';
import { Injectable, Inject, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import { ReportsService } from '../reports/reports.service';
import { CampaignsService, CampaignStep } from '../whatsapp/campaigns.service';
import { MIN_PEOPLE_FOR_ANALYSIS } from '../whatsapp/campaign-results';
import { AiKnowledgeService } from '../ai-knowledge/ai-knowledge.service';
import { randomUUID } from 'crypto';
import { ProspectingService } from '../prospecting/prospecting.service';
import { SequenceService } from '../prospecting/sequence.service';
import { PROSPECT_TOOLS, callProspectTool } from './mcp-prospecting';

/** Un mensaje de la secuencia de una campaña, tal como lo escribe Claude. */
const MESSAGE_SCHEMA = {
  type: 'object',
  properties: {
    espera: {
      type: 'object',
      description: 'Cuánto se espera antes de este mensaje. Sin este campo, sale justo después del anterior (o nada más entrar, si es el primero).',
      properties: {
        modo: { type: 'string', enum: ['minutos', 'dia', 'fecha'], description: 'minutos = un tiempo tras el mensaje anterior; dia = el día N contado desde que la persona entra, a una hora; fecha = un día y hora concretos' },
        minutos: { type: 'number', description: 'Solo con modo «minutos» (60 = 1 hora, 1440 = 1 día)' },
        dia: { type: 'number', description: 'Solo con modo «dia» (0 = el mismo día que entra)' },
        hora: { type: 'string', description: 'HH:MM, con modo «dia» o «fecha»' },
        fecha: { type: 'string', description: 'YYYY-MM-DD, solo con modo «fecha»' },
      },
    },
    texto: { type: 'string', description: 'Texto del mensaje (obligatorio). Admite enlaces y variables {{nombre}}, {{email}} o cualquier campo de Systeme.io, p. ej. {{ciudad}}. No puede empezar ni terminar con una variable.' },
    adjunto_tipo: { type: 'string', enum: ['', 'image', 'video', 'audio', 'document'], description: 'Tipo de archivo adjunto, si lo lleva' },
    adjunto_url: { type: 'string', description: 'Dirección https pública del archivo (JPG/PNG, MP4, OGG/MP3 o PDF). Los archivos se suben desde la pantalla de Campañas.' },
    botones: { type: 'array', items: { type: 'string' }, description: 'Hasta 3 botones de respuesta (máx. 25 letras). Un audio necesita al menos uno.' },
    etiqueta: { type: 'string', description: 'Etiqueta que se pone en Systeme.io cuando la persona recibe este mensaje (opcional)' },
  },
  required: ['texto'],
};

/** Método que Claude sigue para montar una campaña con alguien que no tiene experiencia (herramienta guia_crear_campana). */
const CAMPAIGN_GUIDE = `CÓMO MONTAR UNA CAMPAÑA DE WHATSAPP EN factuIGN CON EL USUARIO

El usuario no tiene por qué saber de marketing. Tú llevas la conversación: preguntas DE UNA EN UNA, con palabras sencillas, esperando cada respuesta. Si una respuesta es vaga, propón tú dos o tres opciones concretas para que elija. Sáltate lo que ya sepas. Antes de empezar llama a ver_agente (para conocer el negocio) y a listar_campanas (para no repetir una que ya exista).

PASO 1 · OBJETIVO. «¿Qué quieres que haga la persona al final de la campaña?» Solo cabe uno:
 - comprar o matricularse (objetivo_tipo «purchase»),
 - reservar una cita (objetivo_tipo «booking»; necesita Google Calendar conectado en Configuración → «Agenda»),
 - que conteste para seguir la conversación (objetivo_tipo «reply»),
 - otro que el usuario marcará a mano (objetivo_tipo «manual»).
 Pregunta también cuánto vale cada venta, si lo sabe: con eso el programa calcula si la campaña compensa.

PASO 2 · A QUIÉN. «¿A quién va dirigida y de dónde salen esas personas?» (un formulario de la web, una lista que ya tiene, gente que escribe por un anuncio…). De aquí sale cómo entran en la campaña: aviso de Systeme.io, una palabra clave que escriben al WhatsApp, o el primer mensaje que mandan.

PASO 3 · OFERTA. «¿Qué les ofreces exactamente?»: qué es, qué problema resuelve, precio o condición, y por qué ahora (fecha límite, plazas, regalo). Si no hay motivo para decidir ahora, dilo y propón uno honesto; no inventes escasez que no existe.

PASO 4 · PRUEBAS Y DUDAS. «¿Qué suele frenar a la gente antes de decir que sí?» y «¿Tienes algo que lo demuestre?» (opiniones, resultados, garantía). Con esto se escriben los mensajes intermedios.

PASO 5 · IMÁGENES Y VÍDEOS. «¿Tienes alguna imagen o un vídeo corto para acompañar algún mensaje?» Explica lo justo:
 - imagen en JPG o PNG; vídeo en MP4 y corto (menos de un minuto funciona mejor); también vale un PDF o un audio;
 - como mucho un archivo por mensaje, y no todos los mensajes lo necesitan: lo normal es uno en el primero y otro donde va la prueba;
 - TÚ NO PUEDES SUBIR ARCHIVOS. Si el usuario te da una dirección https pública del archivo, ponla en adjunto_url. Si lo tiene en su ordenador, deja ese mensaje sin adjunto, apunta en tu resumen «aquí va la imagen de…» y dile que lo sube él en la pantalla de Campañas (Chats → Campañas), dentro de ese mensaje.
 Si no tiene nada, la campaña funciona igual solo con texto: no lo conviertas en un obstáculo.

PASO 6 · TONO Y RITMO. De tú o de usted, y durante cuántos días. Si no lo sabe, propón: 4 mensajes en 6 días.

PASO 7 · PROPUESTA. Escribe tú la secuencia completa y enséñasela ANTES de guardar nada, en una lista: cuándo sale cada mensaje, el texto, los botones y dónde va cada imagen o vídeo. Pide que la corrija.

CÓMO ESCRIBIR LOS MENSAJES
 - Cortos: tres o cuatro líneas. Una sola idea y una sola pregunta o acción por mensaje.
 - Estructura habitual: 1) bienvenida y qué va a recibir, al entrar; 2) el beneficio principal, al día siguiente; 3) la prueba o la respuesta a la duda más común; 4) último aviso con la fecha límite.
 - Termina el primer mensaje con una pregunta fácil de contestar: si la persona responde, los siguientes mensajes dentro de las 24 horas no tienen coste.
 - Usa {{nombre}} para personalizar, nunca al principio ni al final del texto.
 - Botones: hasta 3, de menos de 25 letras, con verbos («Quiero plaza», «Tengo una duda»).
 - Nada de mayúsculas sostenidas, promesas de resultados ni urgencias falsas: WhatsApp rechaza esas plantillas.

PASO 8 · GUARDAR. Con el visto bueno, llama a crear_campana con el nombre, el objetivo, los mensajes y la forma de entrada. Queda en BORRADOR.

PASO 9 · QUÉ HACE EL USUARIO DESPUÉS. Díselo en una lista corta:
 1. Abrir Chats → Campañas y revisar los textos.
 2. Subir las imágenes o vídeos pendientes en su mensaje.
 3. Si quiere ver el coste, rellenar «Precio por mensaje» y, si quiere, un tope de gasto.
 4. Pulsar «Activar»: en ese momento se crean las plantillas y WhatsApp las revisa (de unos minutos a un día).
 Tú no puedes activar la campaña ni crear las plantillas.

MÁS ADELANTE. Cuando la campaña lleve un tiempo en marcha, resultados_campana te da la conversión y el coste para proponer cambios.`;

/** Método que Claude sigue para configurar el agente (herramienta guia_configurar_agente). */
const AGENT_GUIDE = `CÓMO CONFIGURAR EL AGENTE DE WHATSAPP DE factuIGN

Antes de nada llama a ver_agente para saber qué hay ya configurado.

HAY DOS CAMINOS. Pregunta al usuario cuál prefiere si no lo ha dicho:

A) PASO A PASO. Haz estas preguntas DE UNA EN UNA, esperando la respuesta, con lenguaje sencillo. Sáltate las que ya estén contestadas.
 1. ¿A qué se dedica el negocio y a quién atiende?
 2. ¿Qué productos o servicios ofrece? (nombre, para quién es, precio o «precio a consultar»)
 3. ¿Qué quiere conseguir con el WhatsApp?: calificar interesados, vender, reservar citas, o captar contactos para seguirlos después.
 4. ¿Cuál es el siguiente paso ideal de un interesado? (reservar una cita, pagar en un enlace, que le llame una persona…) y el enlace o dato necesario.
 5. ¿Qué datos hay que pedir siempre? (nombre, correo, empresa, qué le interesa)
 6. ¿Cómo debe hablar? (de tú o de usted, cercano o formal, mensajes cortos o detallados)
 7. ¿Qué NO debe hacer o decir nunca? (dar precios, prometer plazos, hablar de la competencia…)
 8. ¿Cuándo debe dejar de contestar y avisar para que siga una persona?
 9. Horario de atención y qué decir fuera de horario.
10. Las 5-10 preguntas que más le hacen los clientes, con su respuesta.

B) DESDE UN DOCUMENTO. Si el usuario adjunta o pega un documento con los requisitos, léelo entero, saca de él las respuestas a las 10 preguntas de arriba y pregunta SOLO lo que falte o sea contradictorio. No inventes datos del negocio (precios, horarios, enlaces): si no están, pregunta.

DESPUÉS, EN LOS DOS CAMINOS:
1. Redacta las instrucciones con esta estructura, en segunda persona («Eres…»), en texto plano y sin tablas:
   - Quién eres y para qué negocio trabajas.
   - Qué ofrece el negocio (resumen; el detalle largo va a la base de conocimiento).
   - Tu objetivo en cada conversación y el siguiente paso al que llevas a la persona.
   - Qué datos pides y en qué momento.
   - Tono y forma de escribir (mensajes cortos, propios de WhatsApp, una pregunta cada vez).
   - Lo que nunca haces.
   - Cuándo dejas la conversación a una persona.
   - Horario y qué dices fuera de él.
2. Enseña las instrucciones al usuario y ajusta lo que pida.
3. Cuando las apruebe, guarda con configurar_agente (instrucciones + objetivos + datos_a_pedir + tipo_negocio).
4. Lo extenso (listas de precios, preguntas frecuentes, condiciones) guárdalo como documentos con guardar_documento_conocimiento, uno por tema, y deja activado usar_base_conocimiento.
5. Termina diciéndole cómo probarlo: escribir al WhatsApp del negocio desde otro teléfono.

LO QUE EL AGENTE YA HACE SOLO (no lo repitas en las instrucciones):
- Apunta los datos de contacto que le dan y avisa al negocio por correo de cada interesado nuevo.
- Reserva citas si Google Calendar está conectado (Configuración → «Agenda»; ahí se elige también si las citas son presenciales, en línea o ambas, y los recordatorios). Antes de reservar pide el correo, porque la confirmación y los recordatorios llegan por WhatsApp y por correo. Si el calendario no está conectado, no puede reservar: dilo.
- Solo da cita en los casos previstos: formación para el equipo de una empresa, consultoría de IA o proyecto a medida, y colaboración con un centro de formación. No explica ni enseña gratis lo que se imparte en las formaciones.
- Se detiene y avisa al negocio por correo cuando no sabe contestar o la persona pide hablar con alguien.

LÍMITES: las instrucciones admiten hasta 20.000 caracteres. No se configuran desde aquí las claves de WhatsApp u OpenAI, los casos en los que se da cita ni Google Calendar: eso es en la pantalla de Configuración.`;

@Injectable()
export class McpService {
  private readonly logger = new Logger(McpService.name);
  private tenantId: string | null = null;

  constructor(
    @Inject(SUPABASE_ADMIN) private readonly sb: SupabaseClient,
    private readonly config: ConfigService,
    private readonly reportsService: ReportsService,
    private readonly campaigns: CampaignsService,
    private readonly knowledge: AiKnowledgeService,
    @Optional() private readonly prospecting?: ProspectingService,
    @Optional() private readonly sequence?: SequenceService,
  ) {}

  private async getTenantId(): Promise<string> {
    if (this.tenantId) return this.tenantId;
    const { data } = await this.sb.from('tenants').select('id').limit(1).single();
    this.tenantId = data?.id ?? null;
    if (!this.tenantId) throw new Error('No tenant found');
    return this.tenantId;
  }

  async handleMessage(msg: any): Promise<any> {
    const { method, id, params } = msg ?? {};

    switch (method) {
      case 'initialize':
        return {
          jsonrpc: '2.0', id,
          result: {
            // Se contesta con la versión que pide el programa si es una de las conocidas (solo se usan herramientas).
            protocolVersion: ['2024-11-05', '2025-03-26', '2025-06-18'].includes(params?.protocolVersion) ? params.protocolVersion : '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: { name: 'factuIGN', version: '1.0.0' },
            instructions: 'factuIGN lleva la facturación, los clientes y el WhatsApp de un negocio (agente automático y campañas de mensajes programados). Para configurar el agente de WhatsApp, llama primero a guia_configurar_agente y sigue su método (paso a paso o a partir de un documento del usuario). Para crear una campaña, llama primero a guia_crear_campana y sigue su paso a paso con el usuario (objetivo, público, oferta, imágenes y vídeos, mensajes). Las campañas se crean aquí solo como estructura en borrador: nunca se activan desde aquí; las activa el usuario en la pantalla de Campañas (Chats → Campañas) y entonces se crean las plantillas de WhatsApp. Añadir personas a una campaña es una acción hacia fuera: enseña primero lo que vas a hacer y espera confirmación. Para buscar negocios o escribirles (prospección), llama primero a guia_prospeccion.',
          },
        };

      case 'notifications/initialized':
      case 'ping':
        return method === 'ping' ? { jsonrpc: '2.0', id, result: {} } : undefined;

      case 'tools/list':
        return { jsonrpc: '2.0', id, result: { tools: this.getToolDefinitions() } };

      case 'tools/call': {
        try {
          const result = await this.callTool(params?.name, params?.arguments ?? {});
          return {
            jsonrpc: '2.0', id,
            result: { content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result, null, 2) }] },
          };
        } catch (err: any) {
          // Los errores de validación del servidor traen el texto en response.message (a veces como lista).
          const m = err?.response?.message ?? err?.message ?? 'Error';
          return {
            jsonrpc: '2.0', id,
            result: { content: [{ type: 'text', text: `Error: ${Array.isArray(m) ? m.join(' ') : m}` }], isError: true },
          };
        }
      }

      default:
        return {
          jsonrpc: '2.0', id: id ?? null,
          error: { code: -32601, message: `Method not found: ${method}` },
        };
    }
  }

  private getToolDefinitions() {
    return [
      {
        name: 'buscar_clientes',
        description: 'Busca y lista clientes en factuIGN por nombre o email.',
        inputSchema: {
          type: 'object',
          properties: {
            search: { type: 'string', description: 'Término de búsqueda por nombre o email (opcional)' },
          },
        },
      },
      {
        name: 'listar_etiquetas',
        description: 'Lista las etiquetas que existen para clasificar clientes y cuántos clientes tiene cada una.',
        inputSchema: { type: 'object', properties: {} },
      },
      {
        name: 'etiquetar_cliente',
        description: 'Pone o quita etiquetas a un cliente. Las etiquetas se indican por su nombre; si una etiqueta que se quiere poner no existe, se crea. No toca las demás etiquetas que el cliente ya tenga. Devuelve las etiquetas con que queda el cliente.',
        inputSchema: {
          type: 'object',
          required: ['cliente'],
          properties: {
            cliente: { type: 'string', description: 'Id del cliente o su email (tal como lo devuelve buscar_clientes)' },
            poner:   { type: 'array', items: { type: 'string' }, description: 'Nombres de las etiquetas que se le ponen' },
            quitar:  { type: 'array', items: { type: 'string' }, description: 'Nombres de las etiquetas que se le quitan' },
          },
        },
      },
      {
        name: 'crear_cliente',
        description: 'Crea un nuevo cliente en factuIGN. Si el email ya existe devuelve el cliente existente.',
        inputSchema: {
          type: 'object',
          required: ['name', 'email'],
          properties: {
            name:           { type: 'string', description: 'Nombre completo del cliente' },
            email:          { type: 'string', description: 'Email del cliente' },
            phone_whatsapp: { type: 'string', description: 'Teléfono WhatsApp con prefijo (ej: +34600000000)' },
            company:        { type: 'string', description: 'Nombre de la empresa' },
            nif_cif:        { type: 'string', description: 'NIF o CIF de la empresa' },
            address:        { type: 'string', description: 'Dirección postal' },
            city:           { type: 'string', description: 'Ciudad' },
          },
        },
      },
      {
        name: 'crear_presupuesto',
        description: 'Crea un presupuesto en borrador para un cliente existente. Usa el email para identificar al cliente.',
        inputSchema: {
          type: 'object',
          required: ['client_email', 'items'],
          properties: {
            client_email: { type: 'string', description: 'Email del cliente al que va dirigido el presupuesto' },
            items: {
              type: 'array',
              description: 'Líneas del presupuesto',
              items: {
                type: 'object',
                required: ['description', 'quantity', 'unit_price'],
                properties: {
                  description: { type: 'string',  description: 'Descripción del servicio o producto' },
                  quantity:    { type: 'number',  description: 'Cantidad' },
                  unit_price:  { type: 'number',  description: 'Precio unitario en euros sin IVA' },
                },
              },
            },
            notes:    { type: 'string', description: 'Notas o condiciones del presupuesto (opcional)' },
            tax_rate: { type: 'number', description: 'Porcentaje de IVA. Por defecto 0 (sin IVA): el negocio factura desde EE. UU. Indícalo solo si el usuario pide expresamente aplicar IVA.' },
          },
        },
      },
      {
        name: 'listar_presupuestos',
        description: 'Lista los últimos presupuestos con su estado. Se puede filtrar por cliente o estado.',
        inputSchema: {
          type: 'object',
          properties: {
            client_email: { type: 'string', description: 'Filtrar por email del cliente (opcional)' },
            status: {
              type: 'string',
              enum: ['draft', 'sent', 'accepted', 'converted'],
              description: 'Filtrar por estado (opcional)',
            },
          },
        },
      },
      {
        name: 'listar_facturas',
        description: 'Lista las últimas facturas con su estado y total. Se puede filtrar por cliente o estado.',
        inputSchema: {
          type: 'object',
          properties: {
            client_email: { type: 'string', description: 'Filtrar por email del cliente (opcional)' },
            status: {
              type: 'string',
              enum: ['draft', 'sent', 'viewed', 'paid', 'overdue', 'refunded'],
              description: 'Filtrar por estado (opcional)',
            },
          },
        },
      },
      {
        name: 'analizar_proyecto',
        description: 'Genera un informe ejecutivo IA completo a partir de un briefing o transcripción del cliente. Crea el informe en la BD y devuelve un resumen con el enlace. Úsalo cuando el cliente describa su proyecto y quieras generar una propuesta.',
        inputSchema: {
          type: 'object',
          required: ['transcripcion'],
          properties: {
            transcripcion: {
              type: 'string',
              description: 'Briefing completo del proyecto: descripción, objetivos, funcionalidades requeridas, plazos, etc. Cuanto más detallado, mejor será el informe.',
            },
            client_email: {
              type: 'string',
              description: 'Email del cliente para vincular el informe (opcional). Si se proporciona, el informe quedará asociado a ese cliente.',
            },
            tarifa_hora: {
              type: 'number',
              description: 'Tarifa por hora en euros para calcular el coste del proyecto (opcional, por defecto 0).',
            },
          },
        },
      },
      {
        name: 'listar_informes',
        description: 'Lista los informes ejecutivos IA generados, con el cliente, fecha y resumen.',
        inputSchema: {
          type: 'object',
          properties: {
            client_email: { type: 'string', description: 'Filtrar por email del cliente (opcional)' },
          },
        },
      },

      // ── Campañas de WhatsApp ────────────────────────────────────────────
      {
        name: 'listar_campanas',
        description: 'Lista las campañas de WhatsApp con su estado. Incluye número de mensajes, personas y avance por el embudo.',
        inputSchema: { type: 'object', properties: {} },
      },
      {
        name: 'ver_campana',
        description: 'Detalle de una campaña. Sus mensajes con la programación, el estado de cada plantilla, los disparadores, las direcciones de aviso para Systeme.io y un resumen de resultados.',
        inputSchema: { type: 'object', properties: { campana_id: { type: 'string', description: 'Id de la campaña (de listar_campanas)' } }, required: ['campana_id'] },
      },
      {
        name: 'resultados_campana',
        description: 'Resultados de una campaña para razonar sobre ellos: objetivo, personas, conversiones, ingresos, coste (indicando si es real o estimado), rentabilidad, embudo mensaje a mensaje y el último análisis con recomendaciones. Solo lee: no cambia nada.',
        inputSchema: { type: 'object', properties: { campana_id: { type: 'string', description: 'Id de la campaña' } }, required: ['campana_id'] },
      },
      {
        name: 'guia_crear_campana',
        description: 'LLAMA A ESTA PRIMERO cuando el usuario quiera crear una campaña de WhatsApp o no sepa por dónde empezar. Devuelve el paso a paso para montarla con él: objetivo, público, oferta, pruebas, imágenes y vídeos, tono, propuesta de mensajes y qué tiene que hacer él después.',
        inputSchema: { type: 'object', properties: {} },
      },
      {
        name: 'crear_campana',
        description: 'Crea una campaña en BORRADOR (antes sigue guia_crear_campana y enseña la propuesta al usuario) con toda su estructura: nombre, objetivo, disparadores y secuencia de mensajes. NO crea las plantillas de WhatsApp ni la pone en marcha: eso ocurre cuando el usuario la activa desde la pantalla de Campañas.',
        inputSchema: {
          type: 'object',
          properties: {
            nombre: { type: 'string' },
            mensajes: { type: 'array', items: MESSAGE_SCHEMA },
            objetivo_tipo: { type: 'string', enum: ['purchase', 'booking', 'reply', 'manual'], description: 'Qué cuenta como conversión: purchase = compra o matrícula, booking = cita reservada, reply = que conteste, manual = lo marca el usuario. Por defecto purchase.' },
            objetivo_nombre: { type: 'string', description: 'Nombre del objetivo con las palabras del usuario, p. ej. «Matrícula»' },
            valor_venta: { type: 'number', description: 'Lo que ingresa el negocio por cada conversión, si el usuario lo sabe' },
            aviso_systeme: { type: 'boolean', description: 'Entrar por aviso (webhook) de Systeme.io. Por defecto sí.' },
            palabra_clave: { type: 'string', description: 'Entrar al escribir esta palabra al WhatsApp (mínimo 3 letras, única por campaña). Opcional.' },
            primer_mensaje: { type: 'boolean', description: 'Entrar con el primer mensaje que alguien escribe al WhatsApp. Opcional.' },
          },
          required: ['nombre'],
        },
      },
      {
        name: 'guardar_mensajes_campana',
        description: 'Sustituye TODA la secuencia de mensajes de una campaña por la que se indica. Para cambiar uno solo, lee antes la campaña con ver_campana y envía la lista completa. En una campaña en borrador o en pausa no crea plantillas (se crean al activarla el usuario).',
        inputSchema: { type: 'object', properties: { campana_id: { type: 'string', description: 'Id de la campaña' }, mensajes: { type: 'array', items: MESSAGE_SCHEMA } }, required: ['campana_id', 'mensajes'] },
      },
      {
        name: 'pausar_campana',
        description: 'Pausa una campaña en marcha. Poner una campaña en marcha NO se puede hacer desde aquí: lo hace el usuario en la pantalla de Campañas, y en ese momento se crean las plantillas de WhatsApp.',
        inputSchema: { type: 'object', properties: { campana_id: { type: 'string', description: 'Id de la campaña' } }, required: ['campana_id'] },
      },
      {
        name: 'personas_campana',
        description: 'Personas que están en una campaña. Con el mensaje por el que van, si pulsaron o contestaron y su siguiente envío.',
        inputSchema: { type: 'object', properties: { campana_id: { type: 'string', description: 'Id de la campaña' } }, required: ['campana_id'] },
      },
      {
        name: 'anadir_persona_campana',
        description: 'Mete a una persona en una campaña en marcha. Empezará a recibir los mensajes: confirma antes con el usuario.',
        inputSchema: { type: 'object', properties: { campana_id: { type: 'string', description: 'Id de la campaña' }, telefono: { type: 'string', description: 'Con prefijo, p. ej. +34600111222' }, nombre: { type: 'string' }, email: { type: 'string' } }, required: ['campana_id', 'telefono'] },
      },
      {
        name: 'sacar_persona_campana',
        description: 'Saca a una persona de una campaña. Deja de recibir los mensajes que le quedaban.',
        inputSchema: { type: 'object', properties: { persona_id: { type: 'string', description: 'Id de la persona dentro de la campaña (de personas_campana)' } }, required: ['persona_id'] },
      },
      // ── Agente de WhatsApp ──────────────────────────────────────────────
      {
        name: 'guia_configurar_agente',
        description: 'LLAMA A ESTA PRIMERO cuando el usuario quiera configurar o mejorar el agente de WhatsApp. Devuelve el método: las preguntas del paso a paso, cómo trabajar a partir de un documento de requisitos, la estructura que deben tener las instrucciones y lo que el agente ya sabe hacer solo.',
        inputSchema: { type: 'object', properties: {} },
      },
      {
        name: 'ver_agente',
        description: 'Configuración actual del agente de WhatsApp: instrucciones del negocio, objetivos, opciones, si puede reservar citas y documentos de la base de conocimiento.',
        inputSchema: { type: 'object', properties: {} },
      },
      {
        name: 'configurar_agente',
        description: 'Guarda la configuración del agente de WhatsApp. Solo cambia lo que se envía. Enseña antes al usuario las instrucciones redactadas y guarda cuando las apruebe: empiezan a aplicarse en la siguiente respuesta del agente.',
        inputSchema: {
          type: 'object',
          properties: {
            instrucciones: { type: 'string', description: 'Instrucciones del negocio para el agente (el «prompt»), en texto. Sustituye a las actuales.' },
            tipo_negocio: { type: 'string', description: 'Sector del negocio, en pocas palabras (p. ej. «Academia de formación»).' },
            objetivos: { type: 'array', items: { type: 'string', enum: ['qualify', 'sell', 'book', 'follow_up'] }, description: 'qualify = calificar interesados; sell = vender; book = reservar citas (necesita Google Calendar conectado); follow_up = captar para seguimiento.' },
            datos_a_pedir: { type: 'array', items: { type: 'string', enum: ['name', 'email', 'subject', 'company'] }, description: 'Datos que el agente debe conseguir del interesado.' },
            usar_nombre: { type: 'boolean', description: 'Llamar por su nombre a quien ya es cliente.' },
            usar_base_conocimiento: { type: 'boolean', description: 'Consultar los documentos de la base de conocimiento al contestar.' },
            max_respuestas: { type: 'number', description: 'Máximo de respuestas automáticas seguidas por conversación (1 a 50).' },
          },
        },
      },
      {
        name: 'guardar_documento_conocimiento',
        description: 'Crea o actualiza un documento de la base de conocimiento que el agente consulta al contestar (servicios, precios, preguntas frecuentes, condiciones). Con «documento_id» actualiza; sin él, crea.',
        inputSchema: { type: 'object', properties: { documento_id: { type: 'string', description: 'Id del documento a actualizar (opcional)' }, titulo: { type: 'string' }, contenido: { type: 'string', description: 'Texto completo del documento' } }, required: ['titulo', 'contenido'] },
      },
      {
        name: 'borrar_documento_conocimiento',
        description: 'Borra un documento de la base de conocimiento. No se puede deshacer: confirma antes con el usuario.',
        inputSchema: { type: 'object', properties: { documento_id: { type: 'string', description: 'Id del documento (de ver_agente)' } }, required: ['documento_id'] },
      },
      // Prospección: solo se anuncia donde está encendida (PROSPECTING=on).
      ...(this.prospecting?.enabled() ? PROSPECT_TOOLS : []),
    ];
  }

  /* ── Campañas: ayudas ─────────────────────────────────────────────────── */

  private toSteps(mensajes: any, previous: CampaignStep[] = []): any[] {
    if (!Array.isArray(mensajes)) throw new Error('«mensajes» tiene que ser una lista.');
    return mensajes.map((m: any, i: number) => {
      const e = m?.espera ?? {};
      const when = e.modo === 'dia' ? { mode: 'day', day: Number(e.dia) || 0, time: e.hora }
        : e.modo === 'fecha' ? { mode: 'date', date: e.fecha, time: e.hora }
        : { mode: 'delay', minutes: Number(e.minutos) || 0 };
      // Se conserva el identificador del mensaje que ocupaba ese lugar: así no se rehace su plantilla si no cambia.
      return { id: previous[i]?.id, when, text: m?.texto, media_type: m?.adjunto_tipo ?? '', media_url: m?.adjunto_url ?? '', buttons: m?.botones ?? [], tag: m?.etiqueta ?? '' };
    });
  }

  private describeStep(s: CampaignStep, i: number): string {
    const w = s.when.mode === 'date' ? `el ${s.when.date} a las ${s.when.time}` : s.when.mode === 'day' ? `día ${s.when.day} a las ${s.when.time}` : (s.when.minutes ? `${s.when.minutes} min después` : 'inmediato');
    return `${i + 1}. [${w}] ${s.media_type ? `(${s.media_type}) ` : ''}${s.text}${s.buttons?.length ? `\n   Botones: ${s.buttons.join(' | ')}` : ''}${s.tag ? `\n   Etiqueta: ${s.tag}` : ''}\n   Plantilla: ${s.tpl ? `${s.tpl.status}${s.tpl.reason ? ` — ${s.tpl.reason}` : ''}` : 'se creará cuando el usuario active la campaña'}`;
  }

  /** Resultados de una campaña en texto. Sin datos se dice «sin datos», nunca un número inventado. */
  private describeResults(c: any): string[] {
    const r = c.results;
    if (!r?.ready) return ['Resultados: no disponibles (falta aplicar la actualización 035 de la base de datos).'];
    const n = (v: number | null | undefined, cur?: string) => v === null || v === undefined || !Number.isFinite(v) ? 'sin datos' : `${v.toLocaleString('es-ES', { maximumFractionDigits: 2 })}${cur ? ` ${cur}` : ''}`;
    const basis = r.cost_basis === 'real' ? 'real, confirmado por YCloud' : r.cost_basis === 'mixed' ? 'parte real y parte ESTIMADA' : r.cost_basis === 'estimated' ? 'ESTIMADO con el precio por mensaje de la campaña' : r.cost_basis === 'none' ? 'sin mensajes de pago' : 'sin datos: falta el precio por mensaje';
    return [
      `Objetivo: ${r.goal.label} (${r.goal.type})${r.goal.value !== null ? ` · importe por defecto ${n(r.goal.value, r.currency)}` : ''}`,
      `Personas: ${r.people} · cumplieron el objetivo: ${r.converted} · conversión: ${r.rate === null ? 'sin datos' : `${n(r.rate * 100)} %`}${Object.keys(r.by_source).length ? ` · por vía: ${Object.entries(r.by_source).map(([k, v]) => `${k} ${v}`).join(', ')}` : ''}`,
      `Ingresos: ${n(r.revenue, r.currency)} · tiempo medio hasta convertir: ${r.avg_hours_to_convert === null ? 'sin datos' : `${n(r.avg_hours_to_convert)} h`}`,
      `Coste: ${n(r.cost, r.cost_currency)} (${basis}) · mensajes de pago: ${r.paid_messages} · por persona: ${n(r.cost_per_lead, r.cost_currency)} · por conversión: ${n(r.cost_per_conversion, r.cost_currency)}`,
      `Rentabilidad: ${r.profit === null ? (r.currency_mismatch ? 'sin calcular (el coste y los ingresos están en monedas distintas)' : 'sin datos') : `${n(r.profit, r.currency)}${r.roi !== null ? ` · se recupera ${n(r.roi)} veces lo gastado` : ''}`}`,
      ...(r.budget_limit !== null ? [`Tope de gasto: ${n(r.budget_limit, r.currency)} · gastado: ${n(r.budget_spent, r.currency)}`] : []),
      ...(r.paused_reason ? [`En pausa automática: ${r.paused_reason}`] : []),
    ];
  }

  private async campaign(tenantId: string, cid: string) {
    const c = (await this.campaigns.list(tenantId)).campaigns.find((x: any) => x.id === cid);
    if (!c) throw new Error('No existe ninguna campaña con ese id.');
    return c as any;
  }

  private async callTool(name: string, args: Record<string, any>): Promise<string> {
    const tenantId = await this.getTenantId();
    this.logger.log(`MCP tool: ${name}`);
    const when = (iso?: string | null) => iso ? new Date(iso).toLocaleString('es-ES', { timeZone: process.env.BUSINESS_TZ || 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
    const statusLabel = (st: string) => st === 'active' ? 'en marcha' : st === 'paused' ? 'en pausa' : 'borrador';

    if (this.prospecting && this.sequence) {
      const out = await callProspectTool(name, args, tenantId, this.prospecting, this.sequence);
      if (out !== undefined) return out;
    }

    switch (name) {
      case 'buscar_clientes': {
        let q = this.sb
          .from('clients')
          .select('id, name, email, company, phone_whatsapp, city')
          .eq('tenant_id', tenantId)
          .order('created_at', { ascending: false })
          .limit(25);
        if (args.search) {
          const s = cleanSearch(args.search);
          q = q.or(`name.ilike.%${s}%,email.ilike.%${s}%,company.ilike.%${s}%`);
        }
        const { data, error } = await q;
        if (error) throw new Error(error.message);
        if (!data?.length) return 'No se encontraron clientes' + (args.search ? ` para "${args.search}"` : '') + '.';
        const { data: tagRows } = await this.sb.from('crm_client_tags').select('client_id, tag:crm_tags(name)').in('client_id', data.map(c => c.id));
        const tagsOf = (id: string) => (tagRows ?? []).filter((r: any) => r.client_id === id).map((r: any) => r.tag?.name).filter(Boolean);
        return data.map(c =>
          `• ${c.name} (${c.email})` +
          (c.company ? ` — ${c.company}` : '') +
          (c.city ? ` — ${c.city}` : '') +
          (tagsOf(c.id).length ? `\n  Etiquetas: ${tagsOf(c.id).join(', ')}` : '') +
          `\n  ID: ${c.id}`
        ).join('\n\n');
      }

      case 'crear_cliente': {
        const { data: existing } = await this.sb
          .from('clients').select('id, name').eq('tenant_id', tenantId).eq('email', args.email).single();
        if (existing) {
          return `El cliente ya existe:\n• Nombre: ${existing.name}\n• Email: ${args.email}\n• ID: ${existing.id}`;
        }
        const { data, error } = await this.sb.from('clients').insert({
          tenant_id:      tenantId,
          name:           args.name,
          email:          args.email,
          phone_whatsapp: args.phone_whatsapp ?? null,
          company:        args.company ?? null,
          nif_cif:        args.nif_cif ?? null,
          address:        args.address ?? null,
          city:           args.city ?? null,
          country:        'ES',
          source:         'mcp',
        }).select('id, name, email').single();
        if (error) throw new Error(error.message);
        return `Cliente creado correctamente:\n• Nombre: ${data.name}\n• Email: ${data.email}\n• ID: ${data.id}`;
      }

      case 'crear_presupuesto': {
        const { data: client } = await this.sb
          .from('clients').select('id, name').eq('tenant_id', tenantId).eq('email', args.client_email).single();
        if (!client) {
          return `No se encontró ningún cliente con email "${args.client_email}".\nCréalo primero con la herramienta crear_cliente.`;
        }

        const year = new Date().getFullYear();
        const { data: seqNum, error: seqErr } = await this.sb.rpc('next_invoice_number', {
          p_tenant_id: tenantId, p_type: 'quote', p_year: year,
        });
        if (seqErr) throw new Error(seqErr.message);

        const { data: tenant } = await this.sb.from('tenants').select('quote_prefix, currency').eq('id', tenantId).single();
        const prefix   = (tenant as any)?.quote_prefix ?? 'PRE';
        const currency = (tenant as any)?.currency ?? 'EUR';
        const invoiceNumber = `${prefix}-${year}-${String(seqNum).padStart(4, '0')}`;
        const taxRate  = args.tax_rate ?? 0;

        const items = (args.items as any[]).map(i => ({
          id:          randomUUID(),
          description: i.description,
          quantity:    Number(i.quantity),
          unit_price:  Number(i.unit_price),
          subtotal:    +(Number(i.quantity) * Number(i.unit_price)).toFixed(2),
        }));
        const subtotal   = +items.reduce((a, i) => a + i.subtotal, 0).toFixed(2);
        const tax_amount = +(subtotal * taxRate / 100).toFixed(2);
        const total      = +(subtotal + tax_amount).toFixed(2);

        const { data: quote, error } = await this.sb.from('invoices').insert({
          tenant_id:       tenantId,
          client_id:       client.id,
          type:            'quote',
          status:          'draft',
          invoice_number:  invoiceNumber,
          items,
          subtotal,
          tax_rate:        taxRate,
          tax_amount,
          discount_amount: 0,
          total,
          currency,
          notes:           args.notes ?? null,
        }).select('id').single();
        if (error) throw new Error(error.message);

        const appUrl = this.config.get('APP_URL', 'https://factuign.ignaciojm.cloud');
        return [
          `Presupuesto creado correctamente:`,
          `• Número: ${invoiceNumber}`,
          `• Cliente: ${client.name}`,
          `• Subtotal: ${subtotal} ${currency}`,
          taxRate > 0 ? `• IVA (${taxRate}%): ${tax_amount} ${currency}` : '• Sin IVA',
          `• Total: ${total} ${currency}`,
          `• Estado: borrador`,
          ``,
          `Para enviarlo al cliente: ${appUrl}/quotes`,
        ].join('\n');
      }

      case 'listar_presupuestos':
      case 'listar_facturas': {
        const type = name === 'listar_facturas' ? 'invoice' : 'quote';
        let q = this.sb
          .from('invoices')
          .select('invoice_number, status, total, currency, created_at, client:clients(name, email)')
          .eq('tenant_id', tenantId)
          .eq('type', type)
          .order('created_at', { ascending: false })
          .limit(30);
        if (args.status) q = q.eq('status', args.status);

        const { data, error } = await q;
        if (error) throw new Error(error.message);
        if (!data?.length) return `No hay ${type === 'quote' ? 'presupuestos' : 'facturas'}.`;

        const statusLabel: Record<string, string> = {
          draft: 'Borrador', sent: 'Enviado/a', viewed: 'Visto', paid: 'Pagado/a',
          accepted: 'Aceptado', converted: 'Convertido', overdue: 'Vencido/a', refunded: 'Rectificado/a',
        };

        let results = data as any[];
        if (args.client_email) {
          results = results.filter(r => r.client?.email === args.client_email);
        }
        if (!results.length) return `No se encontraron resultados para ese filtro.`;

        return results.map(r =>
          `• ${r.invoice_number} — ${r.client?.name ?? '?'} — ${r.total} ${r.currency} — ${statusLabel[r.status] ?? r.status} — ${new Date(r.created_at).toLocaleDateString('es-ES')}`
        ).join('\n');
      }

      case 'analizar_proyecto': {
        if (!args.transcripcion) throw new Error('El campo transcripcion es obligatorio.');

        // Buscar cliente por email si se proporcionó
        let clientId: string | undefined;
        let clientName: string | undefined;
        if (args.client_email) {
          const { data: client } = await this.sb
            .from('clients').select('id, name').eq('tenant_id', tenantId).eq('email', args.client_email).single();
          if (client) { clientId = client.id; clientName = client.name; }
        }

        // Llamar al servicio de análisis IA (puede tardar 15-30 segundos)
        const analysis = await this.reportsService.analyze(tenantId, {
          transcription: args.transcripcion,
          client_id: clientId,
          hourly_rate: args.tarifa_hora ?? 0,
        });

        // Guardar el informe en BD
        const { data: saved } = await this.sb.from('design_reports').insert({
          tenant_id:     tenantId,
          client_id:     clientId ?? null,
          transcription: args.transcripcion,
          full_analysis: analysis,
          hourly_rate:   args.tarifa_hora ?? 0,
        }).select('id').single();

        const appUrl  = this.config.get('APP_URL', 'https://factuign.ignaciojm.cloud');
        const reportId = (saved as any)?.id;
        const summary  = (analysis as any).project_summary ?? '';

        return [
          `Informe generado correctamente${clientName ? ` para ${clientName}` : ''}:`,
          ``,
          `📋 Resumen: ${typeof summary === 'string' ? summary.slice(0, 300) : JSON.stringify(summary).slice(0, 300)}…`,
          ``,
          `🔗 Ver y editar informe: ${appUrl}/quotes/report/${reportId}`,
          ``,
          `Desde esa página puedes ajustar las secciones, la tarifa y descargar el PDF o crear el presupuesto para enviárselo al cliente.`,
        ].join('\n');
      }

      case 'listar_informes': {
        let q = this.sb
          .from('design_reports')
          .select('id, created_at, hourly_rate, client:clients(name, email), full_analysis')
          .eq('tenant_id', tenantId)
          .order('created_at', { ascending: false })
          .limit(20);

        const { data, error } = await q;
        if (error) throw new Error(error.message);
        if (!data?.length) return 'No hay informes generados aún.';

        let results = data as any[];
        if (args.client_email) {
          results = results.filter(r => r.client?.email === args.client_email);
        }
        if (!results.length) return 'No se encontraron informes para ese cliente.';

        const appUrl = this.config.get('APP_URL', 'https://factuign.ignaciojm.cloud');
        return results.map(r => {
          const title = r.full_analysis?.project_name ?? r.full_analysis?.project_summary?.slice?.(0, 60) ?? 'Sin título';
          return `• ${new Date(r.created_at).toLocaleDateString('es-ES')} — ${r.client?.name ?? 'Sin cliente'} — ${typeof title === 'string' ? title : 'Informe'}\n  ${appUrl}/quotes/report/${r.id}`;
        }).join('\n\n');
      }

      /* ── Etiquetas de clientes ────────────────────────────────────────── */
      case 'listar_etiquetas': {
        const { data: tags, error } = await this.sb.from('crm_tags').select('id, name').eq('tenant_id', tenantId).order('name');
        if (error) throw new Error(error.message);
        if (!tags?.length) return 'No hay etiquetas todavía. Se crean solas al poner una con etiquetar_cliente.';
        const { data: links } = await this.sb.from('crm_client_tags').select('tag_id').in('tag_id', tags.map(t => t.id));
        const count = new Map<string, number>();
        for (const l of links ?? []) count.set(l.tag_id, (count.get(l.tag_id) ?? 0) + 1);
        return tags.map(t => `• ${t.name} — ${count.get(t.id) ?? 0} clientes`).join('\n');
      }

      case 'etiquetar_cliente': {
        const ref = String(args.cliente ?? '').trim();
        const names = (v: any): string[] => [...new Set((Array.isArray(v) ? v : v ? [v] : []).map((x: any) => String(x ?? '').trim().slice(0, 60)).filter(Boolean))].slice(0, 20) as string[];
        const add = names(args.poner), del = names(args.quitar);
        if (!ref) return 'Falta indicar el cliente (su id o su email).';
        if (!add.length && !del.length) return 'Indica al menos una etiqueta para poner o para quitar.';
        const isId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ref);
        if (!isId && !/^[^\s@%*,()]+@[^\s@%*,()]+\.[^\s@%*,()]+$/.test(ref)) return 'El cliente se indica con su id o con su email. Búscalo antes con buscar_clientes.';
        const cq = this.sb.from('clients').select('id, name, email').eq('tenant_id', tenantId).limit(2);
        const { data: found, error: cErr } = await (isId ? cq.eq('id', ref) : cq.ilike('email', ref.replace(/_/g, '\\_')));
        if (cErr) throw new Error(cErr.message);
        if (!found?.length) return `No hay ningún cliente con ${isId ? 'ese id' : `el email ${ref}`}.`;
        if (found.length > 1) return 'Hay más de un cliente con ese email: indica el id.';
        const client = found[0];
        const { data: all, error: tErr } = await this.sb.from('crm_tags').select('id, name').eq('tenant_id', tenantId);
        if (tErr) throw new Error(tErr.message);
        const byName = new Map<string, { id: string; name: string }>((all ?? []).map(t => [String(t.name).trim().toLowerCase(), t]));
        const created: string[] = [];
        const addIds: string[] = [];
        for (const n of add) {
          let tag = byName.get(n.toLowerCase());
          if (!tag) {
            const { data: made, error } = await this.sb.from('crm_tags').insert({ tenant_id: tenantId, name: n, color: '#6366f1' }).select('id, name').single();
            if (error || !made) throw new Error(error?.message ?? 'No se ha podido crear la etiqueta');
            tag = made; byName.set(n.toLowerCase(), made); created.push(n);
          }
          addIds.push(tag!.id);
        }
        const delIds = del.map(n => byName.get(n.toLowerCase())?.id).filter(Boolean) as string[];
        const unknown = del.filter(n => !byName.has(n.toLowerCase()));
        const { data: current } = await this.sb.from('crm_client_tags').select('tag_id').eq('client_id', client.id);
        const has = new Set((current ?? []).map(r => r.tag_id));
        const toAdd = addIds.filter(id => !has.has(id) && !delIds.includes(id));
        if (toAdd.length) {
          const { error } = await this.sb.from('crm_client_tags').insert(toAdd.map(tag_id => ({ client_id: client.id, tag_id })));
          if (error) throw new Error(error.message);
        }
        if (delIds.length) {
          const { error } = await this.sb.from('crm_client_tags').delete().eq('client_id', client.id).in('tag_id', delIds);
          if (error) throw new Error(error.message);
        }
        const { data: now } = await this.sb.from('crm_client_tags').select('tag:crm_tags(name)').eq('client_id', client.id);
        const list = (now ?? []).map((r: any) => r.tag?.name).filter(Boolean).sort();
        return `${client.name} (${client.email}) queda con: ${list.length ? list.join(', ') : 'ninguna etiqueta'}.`
          + (created.length ? `\nEtiquetas nuevas creadas: ${created.join(', ')}.` : '')
          + (unknown.length ? `\nNo existían (nada que quitar): ${unknown.join(', ')}.` : '');
      }

      /* ── Campañas de WhatsApp ─────────────────────────────────────────── */
      case 'listar_campanas': {
        const { campaigns, ready } = await this.campaigns.list(tenantId);
        if (!ready) return 'Las campañas todavía no están disponibles en esta instalación (falta una actualización de la base de datos).';
        if (!campaigns.length) return 'No hay campañas todavía.';
        return campaigns.map((c: any) => `• ${c.name} — ${statusLabel(c.status)}\n  ${c.steps.length} mensajes · ${c.counts.total} personas · llegaron a cada mensaje: ${c.funnel.join(' → ') || '-'} · pulsaron ${c.clicked} · contestaron ${c.replied}${c.problems.length ? `\n  AVISOS: ${c.problems.join(' ')}` : ''}\n  id: ${c.id}`).join('\n\n');
      }

      case 'ver_campana': {
        const c = await this.campaign(tenantId, String(args.campana_id));
        return [`${c.name} — ${statusLabel(c.status)}`, `Entrada: ${c.entry?.webhook === false ? 'sin aviso de Systeme.io' : 'aviso de Systeme.io'}${c.entry?.direct ? ' · primer mensaje al WhatsApp' : ''}${c.entry?.link_slug ? ` · enlace «${c.entry.link_slug}»` : ''}${c.entry?.keyword ? ` · palabra clave «${c.entry.keyword}»${c.keyword_url ? ` (${c.keyword_url})` : ''}` : ''}`,
          `Aviso para entrar: ${c.webhook_url}`, `Aviso para salir: ${c.stop_url}`, `Al contestar: ${c.stop_on_reply ? 'sale de la secuencia' : 'sigue en la secuencia'} · agente ${c.agent_replies ? 'responde' : 'no responde'}`,
          `Aviso de conversión: ${c.conversion_url}`,
          '', 'Resultados:', ...this.describeResults(c),
          '', 'Mensajes:', ...(c.steps as CampaignStep[]).map((s, i) => this.describeStep(s, i)), ...(c.problems.length ? ['', `AVISOS: ${c.problems.join(' ')}`] : [])].join('\n');
      }

      case 'resultados_campana': {
        const c = await this.campaign(tenantId, String(args.campana_id));
        const funnel = await this.campaigns.stepFunnel(tenantId, c.id);
        const an = c.analysis;
        return [`${c.name} — ${statusLabel(c.status)}`, '', 'Resultados:', ...this.describeResults(c),
          '', 'Embudo por mensaje (lo que pasó después de recibir cada uno):',
          ...(funnel.length ? funnel.map(m => `${m.n}. [${m.wait}] llegó a ${m.reached}${m.reached_pct === null ? '' : ` (${m.reached_pct.toLocaleString('es-ES')} %)`} · pulsaron ${m.clicked_after} · contestaron ${m.replied_after} · convirtieron ${m.converted_after} · se salieron ${m.left_after} · envíos de pago ${m.paid_sends}\n   Texto: ${m.text}`) : ['La campaña no tiene mensajes.']),
          '', ...(an?.at
            ? [`Último análisis (${when(an.at)}, con ${an.people} personas):`, an.summary, ...(an.recommendations ?? []).map((x: any, i: number) => `${i + 1}. ${x.step ? `Mensaje ${x.step}` : 'Toda la campaña'} — ${x.problem}\n   Dato: ${x.evidence}\n   Cambio: ${x.change}${x.alt_text ? `\n   Texto alternativo: ${x.alt_text}` : ''}`)]
            : [`Todavía no se ha analizado. El análisis lo lanza el usuario en la pantalla de Campañas y necesita al menos ${MIN_PEOPLE_FOR_ANALYSIS} personas.`]),
        ].join('\n');
      }

      case 'guia_crear_campana': return CAMPAIGN_GUIDE;

      case 'crear_campana': {
        const entry: any = { webhook: args.aviso_systeme !== false };
        if (args.palabra_clave) entry.keyword = String(args.palabra_clave).trim();
        if (args.primer_mensaje) entry.direct = true;
        const c = await this.campaigns.create(tenantId, { name: args.nombre, entry }) as any;
        // Solo la estructura: las plantillas las crea el motor cuando el usuario activa la campaña.
        if (args.objetivo_tipo || args.objetivo_nombre || args.valor_venta != null) {
          const type = ['purchase', 'booking', 'reply', 'manual'].includes(args.objetivo_tipo) ? args.objetivo_tipo : 'purchase';
          await this.campaigns.update(tenantId, c.id, { goal: { type, label: String(args.objetivo_nombre ?? '').trim() || undefined, value: args.valor_venta ?? null } } as any, { templates: false });
        }
        if (Array.isArray(args.mensajes) && args.mensajes.length) await this.campaigns.update(tenantId, c.id, { steps: this.toSteps(args.mensajes) }, { templates: false });
        const full = await this.campaign(tenantId, c.id);
        return [`Campaña «${full.name}» creada en borrador con ${full.steps.length} mensajes.`, `id: ${c.id}`,
          ...(entry.webhook ? [`Aviso para Systeme.io: ${full.webhook_url}`] : []),
          ...(full.problems.length ? [`AVISOS: ${full.problems.join(' ')}`] : []),
          'No se han creado plantillas de WhatsApp ni se ha puesto en marcha. Dile al usuario que la revise en la pantalla de Campañas (Chats → Campañas) y la active él: al activarla se crean las plantillas y se mandan a aprobar a WhatsApp.'].join('\n');
      }

      case 'guardar_mensajes_campana': {
        const cur = await this.campaign(tenantId, String(args.campana_id));
        await this.campaigns.update(tenantId, cur.id, { steps: this.toSteps(args.mensajes, cur.steps) }, { templates: cur.status === 'active' });
        const full = await this.campaign(tenantId, cur.id);
        return [`Guardados ${full.steps.length} mensajes en «${full.name}».`, ...(full.steps as CampaignStep[]).map((s, i) => this.describeStep(s, i)), ...(full.problems.length ? [`AVISOS: ${full.problems.join(' ')}`] : [])].join('\n');
      }

      case 'pausar_campana': {
        const c = await this.campaigns.update(tenantId, String(args.campana_id), { status: 'paused' }) as any;
        return `Campaña «${c.name}»: en pausa. Para volver a ponerla en marcha, el usuario la activa desde la pantalla de Campañas.`;
      }

      // No existe como herramienta: se contesta por si alguna conversación antigua la recuerda.
      case 'cambiar_estado_campana':
        return 'Desde aquí no se pone en marcha una campaña: la activa el usuario en la pantalla de Campañas (ahí se crean las plantillas de WhatsApp). Para pausarla usa pausar_campana.';

      case 'personas_campana': {
        const c = await this.campaign(tenantId, String(args.campana_id));
        const rows = (await this.campaigns.contacts(tenantId, c.id)) as any[];
        if (!rows.length) return 'Todavía no ha entrado nadie en esta campaña.';
        return rows.slice(0, 100).map(r => `• ${r.name || r.phone} (${r.phone}${r.email ? `, ${r.email}` : ''}) — ${r.status}, mensaje ${Math.min(r.step + 1, c.steps.length)} de ${c.steps.length}${r.clicked_at ? ' · pulsó' : ''}${r.replied_at ? ' · contestó' : ''}${r.converted_at ? ' · cumplió el objetivo' : ''}${r.next_at && r.status === 'active' ? ` · siguiente: ${when(r.next_at)}` : ''}${r.last_error && r.status !== 'done' ? ` · ${r.last_error}` : ''}\n  id: ${r.id}`).join('\n');
      }

      case 'anadir_persona_campana': {
        const r = await this.campaigns.enrollManual(tenantId, String(args.campana_id), { phone: args.telefono, name: args.nombre, email: args.email });
        return r.ok ? 'Persona añadida a la campaña.' : r.reason === 'already' ? 'Esa persona ya estaba en la campaña.' : r.reason === 'inactive' ? 'La campaña no está en marcha: el usuario tiene que activarla en la pantalla de Campañas antes de añadir personas.' : 'No se ha podido añadir.';
      }

      case 'sacar_persona_campana': {
        await this.campaigns.stopContact(tenantId, String(args.persona_id));
        return 'Persona sacada de la campaña.';
      }

      /* ── Agente de WhatsApp ───────────────────────────────────────────── */
      case 'guia_configurar_agente': return AGENT_GUIDE;

      case 'ver_agente': {
        const st = await this.knowledge.getAgentSettings(tenantId) as any;
        const docs = (await this.knowledge.list(tenantId)) as any[];
        const { data: ten } = await this.sb.from('tenants').select('name, google_calendar_refresh_token').eq('id', tenantId).maybeSingle();
        return [
          `Empresa: ${(ten as any)?.name ?? ''}`,
          `Tipo de negocio: ${st?.ai_agent_business_type || 'sin indicar'}`,
          `Objetivos: ${(st?.ai_agent_objectives ?? []).join(', ') || 'ninguno'}`,
          `Datos a pedir: ${(st?.ai_agent_capture_fields ?? []).join(', ') || 'ninguno'}`,
          `Usa el nombre del cliente: ${st?.ai_agent_use_name !== false ? 'sí' : 'no'} · Base de conocimiento: ${st?.ai_agent_use_knowledge_base !== false ? 'sí' : 'no'} · Máx. respuestas seguidas: ${st?.ai_agent_max_replies ?? 'por defecto'}`,
          `Google Calendar: ${(ten as any)?.google_calendar_refresh_token ? 'conectado (puede reservar citas)' : 'sin conectar (no puede reservar citas)'}`,
          `Documentos de la base de conocimiento: ${docs.length ? docs.map(d => `\n  • ${d.title} (id ${d.id})`).join('') : 'ninguno'}`,
          '', 'INSTRUCCIONES ACTUALES DEL NEGOCIO:', String(st?.ai_agent_custom_prompt ?? '').trim() || '(vacías)',
        ].join('\n');
      }

      case 'configurar_agente': {
        const patch: any = {};
        if (typeof args.instrucciones === 'string') {
          const txt = args.instrucciones.trim();
          if (txt.length < 40) throw new Error('Las instrucciones son demasiado cortas para guardarlas.');
          if (txt.length > 20000) throw new Error('Las instrucciones pasan de 20.000 caracteres: resume, y lleva el detalle (precios, preguntas frecuentes) a documentos de la base de conocimiento.');
          patch.ai_agent_custom_prompt = txt;
        }
        if (typeof args.tipo_negocio === 'string') patch.ai_agent_business_type = args.tipo_negocio.trim().slice(0, 80) || null;
        if (Array.isArray(args.objetivos)) patch.ai_agent_objectives = args.objetivos.filter((o: any) => ['qualify', 'sell', 'book', 'follow_up'].includes(o));
        if (Array.isArray(args.datos_a_pedir)) patch.ai_agent_capture_fields = args.datos_a_pedir.filter((o: any) => ['name', 'email', 'subject', 'company'].includes(o));
        if (typeof args.usar_nombre === 'boolean') patch.ai_agent_use_name = args.usar_nombre;
        if (typeof args.usar_base_conocimiento === 'boolean') patch.ai_agent_use_knowledge_base = args.usar_base_conocimiento;
        if (args.max_respuestas !== undefined) patch.ai_agent_max_replies = Math.min(50, Math.max(1, Math.round(Number(args.max_respuestas)) || 1));
        if (!Object.keys(patch).length) throw new Error('No se ha indicado nada que cambiar.');
        if (patch.ai_agent_custom_prompt) patch.ai_agent_setup_completed = true;
        await this.knowledge.updateAgentSettings(tenantId, patch);
        const done = Object.keys(patch).filter(k => k !== 'ai_agent_setup_completed').map(k => ({ ai_agent_custom_prompt: 'instrucciones', ai_agent_business_type: 'tipo de negocio', ai_agent_objectives: 'objetivos', ai_agent_capture_fields: 'datos a pedir', ai_agent_use_name: 'uso del nombre', ai_agent_use_knowledge_base: 'base de conocimiento', ai_agent_max_replies: 'máximo de respuestas' } as any)[k]);
        return `Guardado: ${done.join(', ')}. Se aplica desde la siguiente respuesta del agente.${Array.isArray(patch.ai_agent_objectives) && patch.ai_agent_objectives.includes('book') ? ' Recuerda: para reservar citas tiene que estar conectado Google Calendar en Configuración → «Agenda».' : ''}`;
      }

      case 'guardar_documento_conocimiento': {
        const title = String(args.titulo ?? '').trim(), content = String(args.contenido ?? '').trim();
        if (!title || content.length < 20) throw new Error('Hace falta un título y un contenido con texto.');
        const r = (args.documento_id ? await this.knowledge.update(tenantId, String(args.documento_id), { title, content }) : await this.knowledge.create(tenantId, title, content)) as any;
        return `Documento «${title}» guardado${r?.id ? ` (id ${r.id})` : ''}.${r?.warning ? ` AVISO: ${r.warning}` : ''}`;
      }

      case 'borrar_documento_conocimiento': {
        await this.knowledge.remove(tenantId, String(args.documento_id));
        return 'Documento borrado.';
      }

      default:
        throw new Error(`Herramienta desconocida: ${name}`);
    }
  }
}
