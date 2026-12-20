import { SystemeMcpService } from '../systeme/systeme-mcp.service';
import { BadRequestException, Injectable, Inject, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import axios from 'axios';
import { askGoogle, googleError, googleModel } from '../whatsapp/agent-google';
import { anthropicKey, askClaude, CLAUDE_MODEL } from '../whatsapp/agent-claude';
import { forgetModelFailures, providerDown } from '../whatsapp/agent-model.util';
import { trackAi } from '../costs/track';
import { writeFileSync, readFileSync, existsSync, renameSync } from 'fs';
import { join, resolve } from 'path';
import { applyEnvVars } from './env-file.util';

/** Guarda/lee configuración sensible en tabla config_secrets (JSON encriptado en Supabase) */
@Injectable()
export class AdminConfigService {
  private readonly logger = new Logger(AdminConfigService.name);
  private readonly envPath = resolve(process.cwd(), process.env.ENV_FILE || '.env');
  private readonly pdfTemplatePath = join(process.cwd(), 'pdf-template.html');

  constructor(
    private config: ConfigService,
    @Inject(SUPABASE_ADMIN) private client: SupabaseClient,
    private systemeMcp: SystemeMcpService,
  ) {}

  /** Devuelve el estado de las integraciones (sin exponer claves completas) */
  async getIntegrationsStatus() {
    const g = (key: string, fallback = '') => process.env[key] || this.config.get<string>(key) || fallback;
    return {
      stripe: {
        configured:           !!g('STRIPE_SECRET_KEY'),
        key_preview:          this.preview(g('STRIPE_SECRET_KEY')),
        publishable_key:      g('STRIPE_PUBLISHABLE_KEY'),
        webhook_configured:   !!g('STRIPE_WEBHOOK_SECRET'),
        webhook_key_preview:  this.preview(g('STRIPE_WEBHOOK_SECRET')),
      },
      ycloud: {
        configured:    !!g('YCLOUD_API_KEY'),
        key_preview:   this.preview(g('YCLOUD_API_KEY')),
        phone_number:  g('YCLOUD_PHONE_NUMBER_ID'),
      },
      systeme_io: {
        configured:  !!g('SYSTEME_IO_MCP_KEY'),
        key_preview: this.preview(g('SYSTEME_IO_MCP_KEY')),
        lead_tag:    process.env.SYSTEME_IO_LEAD_TAG ?? this.config.get<string>('SYSTEME_IO_LEAD_TAG') ?? '',
      },
      smtp: {
        configured: !!g('SMTP_HOST'),
        host:       g('SMTP_HOST'),
        port:       g('SMTP_PORT', '587'),
        user:       g('SMTP_USER'),
        from:       g('SMTP_FROM'),
      },
      claude: {
        configured:  !!anthropicKey(),
        key_preview: this.preview(anthropicKey()),
      },
      openai: {
        configured:  !!g('OPENAI_API_KEY'),
        key_preview: this.preview(g('OPENAI_API_KEY')),
      },
      google_ai: {
        configured:  !!g('GOOGLE_AI_API_KEY'),
        key_preview: this.preview(g('GOOGLE_AI_API_KEY')),
      },
      google_calendar: {
        configured:   !!g('GOOGLE_OAUTH_CLIENT_ID') && !!g('GOOGLE_OAUTH_CLIENT_SECRET'),
        client_id:    g('GOOGLE_OAUTH_CLIENT_ID'),
        // URI de redirección que el usuario debe registrar en Google Cloud Console
        redirect_uri: g('GOOGLE_OAUTH_REDIRECT_URI') || `${g('APP_URL', 'https://factuign.ignaciojm.cloud')}/v1/google-calendar/callback`,
      },
      redis: {
        host: g('REDIS_HOST', 'localhost'),
        port: g('REDIS_PORT', '6379'),
      },
    };
  }

  /**
   * Actualiza variables de entorno en el archivo .env en caliente.
   * Solo admite las variables de EDITABLE_ENV_KEYS; el resto las fija quien instala.
   */
  async updateEnvVars(vars: Record<string, string>): Promise<void> {
    const current = existsSync(this.envPath) ? readFileSync(this.envPath, 'utf8') : '';
    const { content, applied } = applyEnvVars(current, vars);
    if (!Object.keys(applied).length) return;

    // Escritura atómica: un corte a mitad no deja el fichero a medias.
    const tmp = `${this.envPath}.${process.pid}.tmp`;
    writeFileSync(tmp, content, { mode: 0o600 });
    renameSync(tmp, this.envPath);

    for (const [key, value] of Object.entries(applied)) process.env[key] = value;
    this.logger.log(`Updated env vars: ${Object.keys(applied).join(', ')}`);
  }

  async saveStripeConfig(dto: any) {
    const vars: Record<string, string> = {};
    if (dto.secret_key)     vars.STRIPE_SECRET_KEY = dto.secret_key;
    if (dto.publishable_key) vars.STRIPE_PUBLISHABLE_KEY = dto.publishable_key;
    if (dto.webhook_secret)  vars.STRIPE_WEBHOOK_SECRET = dto.webhook_secret;
    await this.updateEnvVars(vars);
    return { ok: true, message: 'Stripe configurado correctamente' };
  }

  async saveYCloudConfig(dto: any) {
    const vars: Record<string, string> = {};
    if (dto.api_key)         vars.YCLOUD_API_KEY = dto.api_key;
    if (dto.phone_number_id) vars.YCLOUD_PHONE_NUMBER_ID = dto.phone_number_id;
    await this.updateEnvVars(vars);
    return { ok: true, message: 'YCloud configurado correctamente' };
  }

  async saveSystemeConfig(dto: any) {
    const vars: Record<string, string> = {};
    if (dto.mcp_key) vars.SYSTEME_IO_MCP_KEY = String(dto.mcp_key).trim();
    if (dto.lead_tag !== undefined) vars.SYSTEME_IO_LEAD_TAG = String(dto.lead_tag).trim();
    await this.updateEnvVars(vars);
    return { ok: true, message: 'Systeme.io configurado correctamente' };
  }

  testSysteme(mcpKey?: string) {
    return this.systemeMcp.test(mcpKey);
  }

  async saveSmtpConfig(dto: any) {
    const vars: Record<string, string> = {};
    if (dto.host) vars.SMTP_HOST = dto.host;
    if (dto.port) vars.SMTP_PORT = String(dto.port);
    if (dto.user) vars.SMTP_USER = dto.user;
    if (dto.pass) vars.SMTP_PASS = dto.pass;
    if (dto.from) vars.SMTP_FROM = dto.from;
    await this.updateEnvVars(vars);
    return { ok: true, message: 'SMTP configurado correctamente' };
  }

  /** Tests de conexión en tiempo real */
  async testStripe(secretKey?: string): Promise<{ ok: boolean; error?: string }> {
    const key = secretKey || process.env.STRIPE_SECRET_KEY || this.config.get<string>('STRIPE_SECRET_KEY');
    if (!key) return { ok: false, error: 'No hay clave configurada' };
    try {
      await axios.get('https://api.stripe.com/v1/balance', {
        headers: { Authorization: `Bearer ${key}` }, timeout: 8000,
      });
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: e.response?.data?.error?.message ?? e.message };
    }
  }

  async testYCloud(apiKey?: string): Promise<{ ok: boolean; templates?: number; error?: string }> {
    const key = apiKey || process.env.YCLOUD_API_KEY || this.config.get<string>('YCLOUD_API_KEY');
    if (!key) return { ok: false, error: 'No hay clave configurada' };
    try {
      const res = await axios.get('https://api.ycloud.com/v2/whatsapp/templates', {
        headers: { 'X-API-Key': key }, timeout: 8000,
      });
      const approved = (res.data?.items ?? []).filter((t: any) => t.status === 'APPROVED').length;
      return { ok: true, templates: approved };
    } catch (e: any) {
      return { ok: false, error: e.response?.data?.error?.message ?? e.message };
    }
  }

  async testSmtp(dto?: { host?: string; port?: string | number; user?: string; pass?: string }): Promise<{ ok: boolean; error?: string }> {
    const g = (key: string) => process.env[key] || this.config.get<string>(key) || '';
    const host = dto?.host || g('SMTP_HOST');
    const user = dto?.user || g('SMTP_USER');
    const pass = dto?.pass || g('SMTP_PASS');
    const port = +(String(dto?.port || g('SMTP_PORT') || 587));

    if (!host) return { ok: false, error: 'Host SMTP no configurado. Rellena los campos y guarda primero.' };
    if (!user) return { ok: false, error: 'Usuario SMTP vacío. Rellena los campos y guarda primero.' };
    if (!pass) return { ok: false, error: 'Contraseña SMTP vacía. Introduce la contraseña y pulsa Guardar antes de probar.' };

    const nodemailer = await import('nodemailer');
    try {
      const transporter = nodemailer.default.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass },
        tls: { rejectUnauthorized: false },
      });
      await transporter.verify();
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: e.message };
    }
  }

  async saveOpenAIConfig(dto: { api_key?: string }) {
    const vars: Record<string, string> = {};
    if (dto.api_key) vars.OPENAI_API_KEY = dto.api_key;
    await this.updateEnvVars(vars);
    return { ok: true, message: 'OpenAI configurado correctamente' };
  }

  async saveGoogleCalendarConfig(dto: { client_id?: string; client_secret?: string; redirect_uri?: string }) {
    const vars: Record<string, string> = {};
    if (dto.client_id)     vars.GOOGLE_OAUTH_CLIENT_ID = dto.client_id.trim();
    if (dto.client_secret) vars.GOOGLE_OAUTH_CLIENT_SECRET = dto.client_secret.trim();
    if (dto.redirect_uri)  vars.GOOGLE_OAUTH_REDIRECT_URI = dto.redirect_uri.trim();
    await this.updateEnvVars(vars);
    return { ok: true, message: 'Credenciales de Google Calendar guardadas' };
  }

  getAIPromptConfig() {
    return {
      role:         process.env.AI_REPORT_ROLE         ?? this.config.get('AI_REPORT_ROLE')         ?? '',
      instructions: process.env.AI_REPORT_INSTRUCTIONS ?? this.config.get('AI_REPORT_INSTRUCTIONS') ?? '',
    };
  }

  async saveAIPromptConfig(dto: { role?: string; instructions?: string }) {
    const vars: Record<string, string> = {};
    if (dto.role         !== undefined) vars.AI_REPORT_ROLE         = dto.role;
    if (dto.instructions !== undefined) vars.AI_REPORT_INSTRUCTIONS = dto.instructions;
    await this.updateEnvVars(vars);
    return { ok: true };
  }

  async saveGoogleAiConfig(dto: { api_key?: string }) {
    const vars: Record<string, string> = {};
    if (dto.api_key) vars.GOOGLE_AI_API_KEY = dto.api_key.trim();
    await this.updateEnvVars(vars);
    return { ok: true, message: 'IA de apoyo de Google guardada' };
  }

  async saveClaudeConfig(dto: { api_key?: string; remove?: boolean }) {
    if (dto.remove) {
      // El fichero no admite valores vacíos: «off» cuenta como sin clave (ver `anthropicKey`).
      await this.updateEnvVars({ ANTHROPIC_API_KEY: 'off' });
      forgetModelFailures();
      return { ok: true, saved: true, removed: true };
    }
    const key = String(dto.api_key ?? '').trim();
    if (!/^sk-ant-[\w-]{20,}$/.test(key)) throw new BadRequestException('Esa no parece una clave de Claude: empiezan por «sk-ant-». Se crean en la consola de Claude (platform.claude.com), no en la suscripción de Claude.');
    // Se prueba antes de guardar: con una clave mala, cada mensaje esperaría a que fallase Claude.
    const test = await this.testClaude(key);
    if (!test.ok) return { ok: false, saved: false, error: test.error };
    await this.updateEnvVars({ ANTHROPIC_API_KEY: key });
    forgetModelFailures();
    return { ok: true, saved: true, model: test.model };
  }

  /** Prueba de verdad: una respuesta corta del modelo que usa el programa (cuesta menos de un céntimo). */
  async testClaude(apiKey?: string): Promise<{ ok: boolean; model?: string; error?: string }> {
    const key = (apiKey || anthropicKey()).trim();
    if (!key) return { ok: false, error: 'No hay clave guardada. Guarda la clave primero.' };
    try {
      const res = await askClaude({ model: CLAUDE_MODEL, messages: [{ role: 'system', content: 'Responde solo: vale' }, { role: 'user', content: 'Hola' }], max_completion_tokens: 1000 }, key, 30000);
      trackAi({ kind: 'prueba', model: res.data.model ?? CLAUDE_MODEL, usage: res.data.usage });
      return res.data.choices[0].message.content ? { ok: true, model: res.data.model } : { ok: false, error: 'Claude ha respondido vacío.' };
    } catch (e: any) {
      const why = providerDown(e);
      return { ok: false, error: why === 'credit' ? 'La cuenta de la consola de Claude no tiene crédito.' : why === 'key' ? 'Claude no reconoce esa clave.' : String(e.message).replace(/sk-[\w*-]+/g, 'sk-…') };
    }
  }

  /** Prueba de verdad: pide una respuesta corta al modelo que usaría el agente. */
  async testGoogleAi(apiKey?: string): Promise<{ ok: boolean; model?: string; error?: string }> {
    const key = (apiKey || process.env.GOOGLE_AI_API_KEY || this.config.get<string>('GOOGLE_AI_API_KEY') || '').trim();
    if (!key) return { ok: false, error: 'No hay clave guardada. Guarda la clave primero.' };
    try {
      const res = await askGoogle(model => ({ model, messages: [{ role: 'system', content: 'Responde solo: vale' }, { role: 'user', content: 'Hola' }], max_tokens: 20 }), key, 15000);
      const text = String(res.data?.choices?.[0]?.message?.content ?? '').trim();
      return text ? { ok: true, model: res.data?.model ?? await googleModel(key) } : { ok: false, error: 'Google ha respondido vacío.' };
    } catch (e: any) {
      return { ok: false, error: googleError(e) };
    }
  }

  async testOpenAI(apiKey?: string): Promise<{ ok: boolean; model?: string; error?: string }> {
    // process.env refleja el valor guardado en caliente; ConfigService puede cachear el valor inicial
    const key = apiKey || process.env.OPENAI_API_KEY || this.config.get<string>('OPENAI_API_KEY');
    if (!key) return { ok: false, error: 'No hay clave configurada. Guarda la API key primero.' };
    try {
      const res = await axios.get('https://api.openai.com/v1/models', {
        headers: { Authorization: `Bearer ${key}` }, timeout: 8000,
      });
      const models: any[] = res.data?.data ?? [];
      const gpt4o = models.find((m: any) => m.id === 'gpt-4o');
      return { ok: true, model: gpt4o?.id ?? models[0]?.id };
    } catch (e: any) {
      return { ok: false, error: e.response?.data?.error?.message ?? e.message };
    }
  }

  getPdfTemplate(): string | null {
    if (!existsSync(this.pdfTemplatePath)) return null;
    return readFileSync(this.pdfTemplatePath, 'utf8');
  }

  savePdfTemplate(html: string): void {
    writeFileSync(this.pdfTemplatePath, html, 'utf8');
    this.logger.log('PDF template saved');
  }

  private get reportExamplePath() { return join(process.cwd(), 'report-example.txt'); }

  getReportExample(): string | null {
    if (!existsSync(this.reportExamplePath)) return null;
    return readFileSync(this.reportExamplePath, 'utf8');
  }

  saveReportExample(content: string): void {
    writeFileSync(this.reportExamplePath, content, 'utf8');
    this.logger.log('Report example saved');
  }

  private preview(key?: string): string | null {
    if (!key) return null;
    return key.slice(0, 8) + '•'.repeat(Math.min(8, key.length - 8));
  }
}
