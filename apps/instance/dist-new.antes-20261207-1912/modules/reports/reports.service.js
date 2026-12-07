"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var ReportsService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReportsService = void 0;
const meeting_report_1 = require("./meeting-report");
const google_calendar_service_1 = require("../google-calendar/google-calendar.service");
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const supabase_js_1 = require("@supabase/supabase-js");
const fs_1 = require("fs");
const path_1 = require("path");
const supabase_provider_1 = require("../../config/supabase.provider");
const supabase_service_1 = require("../../common/supabase.service");
const ANALYSIS_SCHEMA = {
    type: 'object',
    properties: {
        project_summary: {
            type: 'string',
            description: 'Resumen ejecutivo narrativo de 2-3 párrafos centrado en el cliente: qué necesita el cliente, qué problema o reto tiene, qué objetivos busca conseguir y cuál es la propuesta de valor diferencial de la solución. Mínimo 200 palabras, tono profesional y comercial. NUNCA menciones el nombre del consultor, del proveedor ni de ninguna persona. No uses frases como "ha sido contactado por", "el equipo de X ha desarrollado", etc. El resumen debe hablar del CLIENTE y su necesidad, no del consultor.',
        },
        solution_includes: {
            type: 'array', items: { type: 'string' },
            description: 'Lista de 5-8 bullets de lo que incluye la solución propuesta (componentes concretos, no genéricos).',
        },
        solution_sections: {
            type: 'array',
            description: 'Secciones detalladas que describen la plataforma/solución (ej: Panel de Control, Dashboard, Gestión de datos). Entre 2 y 4 secciones.',
            items: {
                type: 'object',
                properties: {
                    title: { type: 'string', description: 'Nombre de la sección (ej: "Panel de Configuración", "Módulo de Reportes")' },
                    content: { type: 'string', description: 'Descripción narrativa de 2-3 frases explicando qué hace esta parte de la solución.' },
                    items: { type: 'array', items: { type: 'string' }, description: 'Bullets concretos de funcionalidades o características.' },
                },
                required: ['title', 'content', 'items'],
                additionalProperties: false,
            },
        },
        system_flow: {
            type: 'array',
            description: 'Flujo completo del sistema paso a paso (8-12 pasos), indicando qué ocurre y dónde. Similar a un diagrama de flujo en tabla.',
            items: {
                type: 'object',
                properties: {
                    step: { type: 'number' },
                    action: { type: 'string', description: 'Descripción concisa de la acción en este paso.' },
                    location: { type: 'string', description: 'Dónde ocurre (ej: "Cliente", "WhatsApp/YCloud", "Servidor VPS", "CRM", "Google Calendar").' },
                },
                required: ['step', 'action', 'location'],
                additionalProperties: false,
            },
        },
        technical_stack: {
            type: 'array',
            description: 'Stack tecnológico específico: cada herramienta, plataforma, API o infraestructura que se usará. Entre 6 y 10 elementos.',
            items: {
                type: 'object',
                properties: {
                    component: { type: 'string', description: 'Componente o capa (ej: "Servidor VPS", "Mensajería", "IA/LLM", "CRM", "Agenda", "Notificaciones").' },
                    technology: { type: 'string', description: 'Herramienta o tecnología concreta (ej: "Hostinger VPS 9€/mes", "YCloud WhatsApp Business API", "OpenAI GPT-4o").' },
                },
                required: ['component', 'technology'],
                additionalProperties: false,
            },
        },
        why_this_approach: {
            type: 'array', items: { type: 'string' },
            description: 'Razones concretas por las que esta arquitectura es la mejor opción (privacidad, coste, escalabilidad, control, etc.). Entre 4 y 6 puntos.',
        },
        work_phases: {
            type: 'array',
            description: 'Fases de desarrollo con inversión por fase (no horas). Entre 3 y 5 fases. Cada fase tiene un nombre, entregables concretos e inversión en euros.',
            items: {
                type: 'object',
                properties: {
                    number: { type: 'number' },
                    name: { type: 'string', description: 'Nombre de la fase (ej: "Infraestructura base", "Desarrollo core", "Integraciones y pruebas").' },
                    deliverables: { type: 'string', description: 'Descripción detallada de los entregables de esta fase.' },
                    investment: { type: 'number', description: 'Inversión en euros para esta fase (sin IVA).' },
                },
                required: ['number', 'name', 'deliverables', 'investment'],
                additionalProperties: false,
            },
        },
        investment_total: { type: 'number', description: 'Suma total de todas las fases en euros (sin IVA).' },
        payment_terms: { type: 'string', description: 'Condiciones de pago sugeridas (ej: "50% al inicio del proyecto – 50% en la entrega y puesta en producción.").' },
        delivery_weeks: { type: 'number', description: 'Plazo estimado de desarrollo en semanas.' },
        monthly_costs: {
            type: 'array',
            description: 'Costes operativos mensuales recurrentes una vez en producción. Entre 4 y 7 conceptos.',
            items: {
                type: 'object',
                properties: {
                    concept: { type: 'string', description: 'Nombre del concepto (ej: "Servidor VPS", "API OpenAI", "WhatsApp API").' },
                    cost: { type: 'string', description: 'Coste mensual REAL que pagará el cliente (ej: "9 Euro", "15-40 Euro", "29 Euro"). NUNCA poner "0 Euro" — todos los servicios tienen coste.' },
                    notes: { type: 'string', description: 'Aclaración breve (ej: "Coste fijo mensual", "Varía según volumen de mensajes").' },
                },
                required: ['concept', 'cost', 'notes'],
                additionalProperties: false,
            },
        },
        monthly_total: { type: 'string', description: 'Rango total mensual estimado (ej: "40-88 Euro/mes sin mantenimiento").' },
        key_benefits: {
            type: 'array',
            description: 'Beneficios diferenciales en formato tarjeta (título + descripción breve). Entre 4 y 6 beneficios.',
            items: {
                type: 'object',
                properties: {
                    title: { type: 'string', description: 'Título corto del beneficio (ej: "Control total sin tecnicismos").' },
                    description: { type: 'string', description: 'Descripción de 2-3 frases explicando el beneficio.' },
                },
                required: ['title', 'description'],
                additionalProperties: false,
            },
        },
        next_steps: {
            type: 'array', items: { type: 'string' },
            description: 'Pasos concretos para avanzar con el proyecto (4-6 pasos).',
        },
        project_name: { type: 'string', description: 'Nombre corto del proyecto para el título del informe.' },
        estimated_hours: { type: 'number', description: 'Total de horas estimadas (suma de todas las fases).' },
        complexity: { type: 'string', enum: ['low', 'medium', 'high'] },
        complexity_reason: { type: 'string', description: 'Justificación de la complejidad en 1-2 frases.' },
        ai_scope: { type: 'string', description: 'Alcance general del proyecto en 1 frase.' },
        ai_deliverables: { type: 'array', items: { type: 'string' }, description: 'Lista de entregables finales.' },
        work_sections: {
            type: 'array',
            description: 'Resumen de secciones para el presupuesto (necesario para conversión a presupuesto).',
            items: {
                type: 'object',
                properties: { name: { type: 'string' }, hours: { type: 'number' }, description: { type: 'string' } },
                required: ['name', 'hours', 'description'],
                additionalProperties: false,
            },
        },
    },
    required: [
        'project_summary', 'solution_includes', 'solution_sections', 'system_flow',
        'technical_stack', 'why_this_approach', 'work_phases', 'investment_total',
        'payment_terms', 'delivery_weeks', 'monthly_costs', 'monthly_total',
        'key_benefits', 'next_steps', 'project_name', 'estimated_hours',
        'complexity', 'complexity_reason', 'ai_scope', 'ai_deliverables', 'work_sections',
    ],
    additionalProperties: false,
};
let ReportsService = ReportsService_1 = class ReportsService {
    sb;
    client;
    config;
    gcal;
    logger = new common_1.Logger(ReportsService_1.name);
    constructor(sb, client, config, gcal) {
        this.sb = sb;
        this.client = client;
        this.config = config;
        this.gcal = gcal;
    }
    async analyze(tenantId, dto) {
        const apiKey = process.env.OPENAI_API_KEY || this.config.get('OPENAI_API_KEY');
        if (!apiKey)
            throw new common_1.BadRequestException('OPENAI_API_KEY no configurada. Añádela en Ajustes → Integraciones.');
        let context = '';
        if (dto.client_id) {
            const { data: c } = await this.client.from('clients').select('name,company').eq('id', dto.client_id).single();
            if (c)
                context += `\nCliente: ${c.name}${c.company ? ` (${c.company})` : ''}`;
        }
        if (dto.project_id) {
            const { data: p } = await this.client.from('projects').select('name,description').eq('id', dto.project_id).single();
            if (p)
                context += `\nProyecto: ${p.name}${p.description ? ` — ${p.description}` : ''}`;
        }
        const OpenAI = (await import('openai')).default;
        const openai = new OpenAI({ apiKey });
        const customRole = process.env.AI_REPORT_ROLE || this.config.get('AI_REPORT_ROLE') || '';
        const customInstructions = process.env.AI_REPORT_INSTRUCTIONS || this.config.get('AI_REPORT_INSTRUCTIONS') || '';
        const examplePath = (0, path_1.join)(process.cwd(), 'report-example.txt');
        const reportExample = (0, fs_1.existsSync)(examplePath) ? (0, fs_1.readFileSync)(examplePath, 'utf8') : null;
        const base = customRole
            ? `Eres ${customRole}. Generas propuestas técnicas y económicas profesionales de alto nivel para proyectos tecnológicos y de automatización. Responde siempre en español. Sé muy específico, concreto y detallado — el cliente debe recibir una propuesta que pueda leer sin conocimientos técnicos previos.`
            : `Eres un consultor experto en tecnología e IA que genera propuestas técnicas y económicas profesionales de alto nivel. Responde siempre en español. Sé muy específico, concreto y detallado — el cliente debe recibir una propuesta que pueda leer sin conocimientos técnicos previos.`;
        const systemPrompt = [
            base,
            `INSTRUCCIÓN FUNDAMENTAL: Genera una propuesta técnica y económica COMPLETA Y PROFUNDA. Cada sección debe estar completamente desarrollada:
- El resumen ejecutivo debe tener mínimo 3 párrafos describiendo la situación del cliente, el problema o reto que tiene, y la solución propuesta. NUNCA menciones el nombre del consultor ni del proveedor. No uses frases como "ha sido contactado por [empresa]" ni "el consultor X". El foco es el cliente y su necesidad.
- Las secciones de la solución deben describir en detalle cada componente/módulo de lo que se va a construir.
- El flujo del sistema debe tener todos los pasos del proceso completo (mínimo 8 pasos).
- La arquitectura técnica debe listar herramientas específicas con nombres reales (no genéricos).
- Las fases deben tener nombres descriptivos y entregables muy concretos.
- Los costes operativos mensuales representan lo que el CLIENTE va a pagar mensualmente por los servicios en producción. EL CLIENTE PAGA TODOS LOS SERVICIOS: VPS, APIs, herramientas, suscripciones — NUNCA pongas ningún coste a "0 Euro". Estima precios reales de mercado para cada servicio mencionado (VPS ~9-29€/mes, OpenAI ~10-50€/mes, WhatsApp API ~15-40€/mes, etc.). Si el usuario ha confirmado un precio concreto, úsalo; si no, estima basándote en precios reales de mercado.
- Los beneficios deben ser específicos al proyecto, no genéricos.
NO uses frases genéricas como "optimizar procesos" o "mejorar la eficiencia". Sé específico sobre QUÉ sistema, QUÉ herramientas, CÓMO funciona.`,
            reportExample
                ? `ESTILO DE REFERENCIA: Tienes un informe de ejemplo. Imita su nivel de profundidad, su tono profesional-comercial, la forma en que explica los componentes técnicos de manera comprensible, y la estructura narrativa. El estilo importa tanto como el contenido:\n${reportExample.slice(0, 5000)}`
                : '',
            customInstructions || '',
        ].filter(Boolean).join('\n\n');
        const exampleBlock = reportExample
            ? `\n\nINFORME DE REFERENCIA (imita este estilo y nivel de detalle en tus textos):\n---\n${reportExample.slice(0, 5000)}\n---`
            : '';
        const completion = await openai.chat.completions.create({
            model: 'gpt-4o',
            messages: [
                {
                    role: 'system',
                    content: systemPrompt,
                },
                {
                    role: 'user',
                    content: `Analiza la siguiente transcripción/briefing y genera una PROPUESTA TÉCNICA Y ECONÓMICA COMPLETA Y DETALLADA. Infiere los detalles técnicos específicos que no estén explícitos (herramientas, plataformas, arquitectura) basándote en el tipo de proyecto. Sé muy específico y concreto en cada campo.${context}${exampleBlock}\n\nTRANSCRIPCIÓN:\n${dto.transcription.slice(0, 48000)}`,
                },
            ],
            response_format: {
                type: 'json_schema',
                json_schema: {
                    name: 'design_analysis',
                    strict: true,
                    schema: ANALYSIS_SCHEMA,
                },
            },
        });
        const raw = completion.choices[0]?.message?.content;
        if (!raw)
            throw new common_1.BadRequestException('No se pudo analizar la transcripción');
        const analysis = JSON.parse(raw);
        const estimatedCost = dto.hourly_rate && analysis.estimated_hours
            ? +(analysis.estimated_hours * dto.hourly_rate).toFixed(2)
            : null;
        this.logger.log(`Analysis complete for tenant ${tenantId}: ${analysis.estimated_hours}h`);
        return { ...analysis, estimated_cost: estimatedCost, hourly_rate: dto.hourly_rate ?? null };
    }
    async generateQuestions(tenantId, dto) {
        const apiKey = process.env.OPENAI_API_KEY || this.config.get('OPENAI_API_KEY');
        if (!apiKey)
            throw new common_1.BadRequestException('OPENAI_API_KEY no configurada.');
        let clientContext = '';
        if (dto.client_id) {
            const { data: c } = await this.client.from('clients').select('name,company').eq('id', dto.client_id).single();
            if (c)
                clientContext = `\nCliente: ${c.name}${c.company ? ` (${c.company})` : ''}`;
        }
        const examplePath = (0, path_1.join)(process.cwd(), 'report-example.txt');
        const reportExample = (0, fs_1.existsSync)(examplePath) ? (0, fs_1.readFileSync)(examplePath, 'utf8') : null;
        const customRole = process.env.AI_REPORT_ROLE || this.config.get('AI_REPORT_ROLE') || '';
        const systemPrompt = `Eres ${customRole || 'un consultor experto en proyectos tecnológicos y de automatización'}.
Acabas de leer un briefing/transcripción de reunión con un cliente.
Tu objetivo es generar entre 4 y 6 preguntas CONCRETAS Y ESPECÍFICAS que, si el consultor las responde,
te permitirán elaborar una propuesta técnica y económica MUCHO MÁS DETALLADA Y PROFUNDA.

Las preguntas deben orientarse a:
- Stack tecnológico y herramientas específicas a usar (APIs, plataformas, servidores)
- Arquitectura de la solución (VPS propio, cloud, herramientas ya contratadas)
- Por qué esta solución frente a alternativas
- COSTES OPERATIVOS REALES: el cliente paga TODOS los servicios en producción (VPS, APIs, herramientas). Preguntar qué servicios ya tienen contratados y a qué precio, y qué servicios nuevos necesitarán (servidor VPS, APIs de mensajería, CRM, APIs de IA, etc.). SIEMPRE incluir una pregunta sobre el coste mensual operativo total estimado.
- Qué incluye exactamente cada fase del proyecto y presupuesto aproximado
- Cualquier restricción de presupuesto mensual operativo

NO hagas preguntas genéricas. Cada pregunta debe ser directamente útil para completar la propuesta.
RESPONDE ÚNICAMENTE con un objeto JSON con esta estructura exacta:
{"questions": ["pregunta 1", "pregunta 2", "pregunta 3"]}
Sin texto adicional, sin explicaciones, solo el JSON.`;
        const OpenAI = (await import('openai')).default;
        const openai = new OpenAI({ apiKey });
        const completion = await openai.chat.completions.create({
            model: 'gpt-4o',
            messages: [
                { role: 'system', content: systemPrompt },
                {
                    role: 'user',
                    content: `Lee este briefing y genera las preguntas:${clientContext}${reportExample ? `\n\nEjemplo del nivel de profundidad que busco:\n${reportExample.slice(0, 2000)}` : ''}\n\nBRIEFING:\n${dto.transcription.slice(0, 20000)}`,
                },
            ],
            response_format: { type: 'json_object' },
        });
        const raw = completion.choices[0]?.message?.content ?? '{"questions":[]}';
        try {
            const parsed = JSON.parse(raw);
            let questions = [];
            if (Array.isArray(parsed)) {
                questions = parsed;
            }
            else if (Array.isArray(parsed.questions)) {
                questions = parsed.questions;
            }
            else {
                const found = Object.values(parsed).find(v => Array.isArray(v));
                questions = found ?? [];
            }
            return { questions: questions.filter((q) => typeof q === 'string').slice(0, 6) };
        }
        catch {
            return { questions: [] };
        }
    }
    async createMeetingReport(tenantId, dto) {
        const transcription = String(dto.transcription ?? '').trim();
        if (transcription.length < 200)
            throw new common_1.BadRequestException('La transcripción es demasiado corta para sacar un informe. Pega la reunión completa.');
        if (transcription.length > 400000)
            throw new common_1.BadRequestException('La transcripción es demasiado larga (máximo 400.000 caracteres). Divídela en dos informes.');
        const apiKey = process.env.OPENAI_API_KEY || this.config.get('OPENAI_API_KEY');
        if (!apiKey)
            throw new common_1.BadRequestException('OPENAI_API_KEY no configurada. Añádela en Ajustes → Integraciones.');
        let context = '';
        if (dto.client_id) {
            const { data: c } = await this.client.from('clients').select('name,company').eq('id', dto.client_id).eq('tenant_id', tenantId).maybeSingle();
            if (c)
                context += `\nCliente con el que fue la reunión: ${c.name}${c.company ? ` (${c.company})` : ''}`;
        }
        const today = new Date().toISOString().slice(0, 10);
        const meetingDate = /^\d{4}-\d{2}-\d{2}$/.test(dto.meeting_date ?? '') ? dto.meeting_date : '';
        if (meetingDate)
            context += `\nFecha de la reunión: ${meetingDate}`;
        const OpenAI = (await import('openai')).default;
        const openai = new OpenAI({ apiKey });
        const completion = await openai.chat.completions.create({
            model: 'gpt-4o',
            messages: [
                { role: 'system', content: (0, meeting_report_1.meetingSystemPrompt)(today) },
                { role: 'user', content: `Genera el informe de esta reunión.${context}\n\nTRANSCRIPCIÓN:\n---\n${transcription}\n---` },
            ],
            response_format: { type: 'json_schema', json_schema: { name: 'meeting_report', strict: true, schema: meeting_report_1.MEETING_SCHEMA } },
        });
        const raw = completion.choices[0]?.message?.content;
        if (!raw)
            throw new common_1.BadRequestException('No se ha podido generar el informe. Inténtalo de nuevo.');
        const report = { kind: 'meeting', ...JSON.parse(raw) };
        if (meetingDate)
            report.meeting_date = meetingDate;
        const { data, error } = await this.client.from('design_reports').insert({
            tenant_id: tenantId, client_id: dto.client_id || null, transcription,
            ai_summary: report.summary, full_analysis: report, status: 'saved',
        }).select('*, client:clients(id,name,email)').single();
        if (error)
            throw new common_1.BadRequestException(error.message);
        this.logger.log(`Meeting report ${data.id}: ${report.participants.length} participantes, ${report.next_dates.length} fechas`);
        const agenda = await this.syncAgenda(tenantId, data.id).catch((e) => { this.logger.warn(`agenda del informe ${data.id}: ${e.message}`); return null; });
        return agenda ? { ...data, full_analysis: { ...data.full_analysis, calendar_events: agenda.events }, agenda: { created: agenda.created, removed: agenda.removed } } : data;
    }
    async updateMeetingReport(tenantId, id, body) {
        const payload = { updated_at: new Date().toISOString() };
        if (body.report) {
            const { data: prev } = await this.client.from('design_reports').select('full_analysis').eq('id', id).eq('tenant_id', tenantId).maybeSingle();
            payload.full_analysis = { ...body.report, kind: 'meeting', calendar_events: prev?.full_analysis?.calendar_events ?? {} };
            payload.ai_summary = body.report.summary ?? '';
        }
        if (body.client_id !== undefined)
            payload.client_id = body.client_id || null;
        const { data, error } = await this.client.from('design_reports').update(payload)
            .eq('id', id).eq('tenant_id', tenantId).select('*, client:clients(id,name,email)').single();
        if (error)
            throw new common_1.BadRequestException(error.message);
        if (body.report)
            await this.syncAgenda(tenantId, id).catch((e) => this.logger.warn(`agenda del informe ${id}: ${e.message}`));
        return data;
    }
    async syncAgenda(tenantId, id) {
        if (!this.gcal)
            return null;
        const { data: row } = await this.client.from('design_reports').select('full_analysis, client:clients(name)').eq('id', id).eq('tenant_id', tenantId).maybeSingle();
        const r = row?.full_analysis;
        if (r?.kind !== 'meeting')
            return null;
        const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
        const client = row?.client?.name ?? '';
        const wanted = new Map();
        for (const s of (0, meeting_report_1.meetingSteps)(r)) {
            if (s.done || !/^\d{4}-\d{2}-\d{2}$/.test(s.due) || s.due < today)
                continue;
            wanted.set(`${s.due}|${s.what}`.slice(0, 200), { date: s.due, what: s.what, who: s.who });
        }
        const events = { ...(r.calendar_events ?? {}) };
        let created = 0, removed = 0;
        for (const [key, eventId] of Object.entries(events)) {
            if (wanted.has(key))
                continue;
            await this.gcal.deleteEvent(tenantId, eventId).catch(() => undefined);
            delete events[key];
            removed++;
        }
        for (const [key, w] of wanted) {
            if (events[key])
                continue;
            const eventId = await this.gcal.createAllDayEvent(tenantId, {
                date: w.date, summary: `${w.what}${w.who ? ` · ${w.who}` : ''}`,
                description: `${r.title}${client ? `\nCliente: ${client}` : ''}\nApuntado desde el informe de reunión.\n${(process.env.APP_URL ?? '').replace(/\/$/, '')}/quotes/report/${id}`,
            });
            if (!eventId)
                return null;
            events[key] = eventId;
            created++;
        }
        if (created || removed) {
            const { data: fresh } = await this.client.from('design_reports').select('full_analysis').eq('id', id).single();
            await this.client.from('design_reports').update({ full_analysis: { ...(fresh?.full_analysis ?? r), calendar_events: events } }).eq('id', id);
        }
        return { events, created, removed };
    }
    async setMeetingTaskDone(tenantId, id, body) {
        const { data: row } = await this.client.from('design_reports').select('full_analysis').eq('id', id).eq('tenant_id', tenantId).maybeSingle();
        const a = row?.full_analysis;
        const task = a?.kind === 'meeting' ? a.responsibilities?.[Number(body.p)]?.tasks?.[Number(body.t)] : undefined;
        if (!task)
            throw new common_1.BadRequestException('Tarea no encontrada en el informe');
        if (body.done === false) {
            delete task.done;
            delete task.done_at;
        }
        else {
            task.done = true;
            task.done_at = new Date().toISOString();
        }
        const { error } = await this.client.from('design_reports').update({ full_analysis: a }).eq('id', id).eq('tenant_id', tenantId);
        if (error)
            throw new common_1.BadRequestException(error.message);
        await this.syncAgenda(tenantId, id).catch(() => undefined);
        return { ok: true, done: !!task.done };
    }
    list(tenantId, q) {
        return this.sb.paginate('design_reports', tenantId, { ...q, searchFields: [] }, '*, client:clients(id,name,email), project:projects(id,name)', (query) => (typeof q.client_id === 'string' && q.client_id ? query.eq('client_id', q.client_id) : query));
    }
    get(tenantId, id) {
        return this.sb.findOne('design_reports', id, tenantId, '*, client:clients(*), project:projects(*)');
    }
    async create(tenantId, dto) {
        const estimatedCost = dto.hourly_rate && dto.estimated_hours
            ? +(dto.estimated_hours * dto.hourly_rate).toFixed(2)
            : dto.estimated_cost;
        return this.sb.create('design_reports', {
            ...dto, tenant_id: tenantId, estimated_cost: estimatedCost, status: 'saved',
        });
    }
    update(tenantId, id, dto) {
        const payload = { ...dto };
        if (dto.hourly_rate && dto.estimated_hours) {
            payload.estimated_cost = +(dto.estimated_hours * dto.hourly_rate).toFixed(2);
        }
        return this.sb.update('design_reports', id, tenantId, payload);
    }
    async convertToQuote(tenantId, reportId) {
        const report = await this.get(tenantId, reportId);
        if (report.status === 'converted')
            throw new common_1.BadRequestException('Este informe ya fue convertido en presupuesto');
        const sections = report.work_sections ?? [];
        const items = sections.length > 0
            ? sections.map((s) => ({
                description: `${s.name}: ${s.description}`,
                quantity: s.hours,
                unit_price: report.hourly_rate ?? 0,
                tax_rate: 0,
                subtotal: +((s.hours ?? 0) * (report.hourly_rate ?? 0)).toFixed(2),
            }))
            : [{
                    description: report.ai_scope ?? 'Proyecto de diseño',
                    quantity: report.estimated_hours ?? 1,
                    unit_price: report.hourly_rate ?? 0,
                    tax_rate: 0,
                    subtotal: +((report.estimated_hours ?? 1) * (report.hourly_rate ?? 0)).toFixed(2),
                }];
        const year = new Date().getFullYear();
        const { data: seqData, error: seqErr } = await this.client.rpc('next_invoice_number', {
            p_tenant_id: tenantId, p_type: 'quote', p_year: year,
        });
        if (seqErr)
            throw new common_1.BadRequestException('No se pudo generar número de presupuesto');
        const { data: tenant } = await this.client.from('tenants').select('quote_prefix,currency').eq('id', tenantId).single();
        const prefix = tenant?.quote_prefix ?? 'PRE';
        const invoice_number = `${prefix}-${year}-${String(seqData).padStart(4, '0')}`;
        const subtotal = items.reduce((a, i) => a + i.subtotal, 0);
        const { data: quote, error: qErr } = await this.client.from('invoices').insert({
            tenant_id: tenantId,
            client_id: report.client_id ?? null,
            project_id: report.project_id ?? null,
            type: 'quote', status: 'draft', invoice_number, items,
            subtotal: +subtotal.toFixed(2), tax_rate: 0, tax_amount: 0, discount_amount: 0,
            total: +subtotal.toFixed(2), currency: tenant?.currency ?? 'EUR',
            notes: report.ai_summary ?? '',
        }).select().single();
        if (qErr)
            throw new common_1.BadRequestException('No se pudo crear el presupuesto');
        await this.client.from('design_reports')
            .update({ status: 'converted', converted_quote_id: quote.id })
            .eq('id', reportId).eq('tenant_id', tenantId);
        return quote;
    }
    async remove(tenantId, id) {
        const { data: row } = await this.client.from('design_reports').select('full_analysis').eq('id', id).eq('tenant_id', tenantId).maybeSingle();
        const events = Object.values((row?.full_analysis?.calendar_events ?? {}));
        if (this.gcal)
            for (const eventId of events)
                await this.gcal.deleteEvent(tenantId, eventId).catch(() => undefined);
        return this.sb.remove('design_reports', id, tenantId);
    }
};
exports.ReportsService = ReportsService;
exports.ReportsService = ReportsService = ReportsService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(supabase_provider_1.SUPABASE_ADMIN)),
    __param(3, (0, common_1.Optional)()),
    __metadata("design:paramtypes", [supabase_service_1.SupabaseService,
        supabase_js_1.SupabaseClient,
        config_1.ConfigService,
        google_calendar_service_1.GoogleCalendarService])
], ReportsService);
//# sourceMappingURL=reports.service.js.map