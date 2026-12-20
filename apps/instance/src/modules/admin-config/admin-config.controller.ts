import { Controller, Get, Post, Put, Body } from '@nestjs/common';
import { AdminConfigService } from './admin-config.service';
import { StripeConfigDto, YCloudConfigDto, SystemeConfigDto, SmtpConfigDto } from './dto/config.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../auth/types';
import type { AuthUser } from '../auth/types';

@Controller('admin/config')
@Roles(UserRole.ADMIN)
export class AdminConfigController {
  constructor(private svc: AdminConfigService) {}

  @Get('status')
  status() { return this.svc.getIntegrationsStatus(); }

  @Post('stripe')
  saveStripe(@Body() dto: StripeConfigDto) { return this.svc.saveStripeConfig(dto); }

  @Post('ycloud')
  saveYCloud(@Body() dto: YCloudConfigDto) { return this.svc.saveYCloudConfig(dto); }

  @Post('systeme')
  saveSysteme(@Body() dto: SystemeConfigDto) { return this.svc.saveSystemeConfig(dto); }

  @Post('smtp')
  saveSmtp(@Body() dto: SmtpConfigDto) { return this.svc.saveSmtpConfig(dto); }

  @Post('test/stripe')
  testStripe(@Body() body: { secret_key?: string }) { return this.svc.testStripe(body.secret_key); }

  @Post('test/ycloud')
  testYCloud(@Body() body: { api_key?: string }) { return this.svc.testYCloud(body.api_key); }

  @Post('test/systeme')
  testSysteme(@Body() body: { mcp_key?: string }) { return this.svc.testSysteme(body?.mcp_key); }

  @Post('test/smtp')
  testSmtp(@Body() body: { host?: string; port?: string; user?: string; pass?: string }) {
    return this.svc.testSmtp(body);
  }

  @Post('openai')
  saveOpenAI(@Body() body: { api_key?: string }) { return this.svc.saveOpenAIConfig(body); }

  @Post('claude')
  saveClaude(@Body() body: { api_key?: string; remove?: boolean }) { return this.svc.saveClaudeConfig(body); }

  @Post('test/claude')
  testClaude() { return this.svc.testClaude(); }

  @Post('google-ai')
  saveGoogleAi(@Body() body: { api_key?: string }) { return this.svc.saveGoogleAiConfig(body); }

  @Post('test/google-ai')
  testGoogleAi(@Body() body: { api_key?: string }) { return this.svc.testGoogleAi(body.api_key); }

  @Post('test/openai')
  testOpenAI(@Body() body: { api_key?: string }) { return this.svc.testOpenAI(body.api_key); }

  @Post('google-calendar')
  saveGoogleCalendar(@Body() body: { client_id?: string; client_secret?: string; redirect_uri?: string }) {
    return this.svc.saveGoogleCalendarConfig(body);
  }

  @Get('ai-prompt')
  getAIPrompt() { return this.svc.getAIPromptConfig(); }

  @Put('ai-prompt')
  saveAIPrompt(@Body() body: { role?: string; instructions?: string }) {
    return this.svc.saveAIPromptConfig(body);
  }

  @Get('numbering')
  getNumbering() {
    return { credit_note_prefix: process.env.CREDIT_NOTE_PREFIX || 'R' };
  }

  @Put('numbering')
  saveNumbering(@Body() body: { credit_note_prefix?: string }) {
    const vars: Record<string, string> = {};
    if (body.credit_note_prefix) vars.CREDIT_NOTE_PREFIX = body.credit_note_prefix;
    return this.svc.updateEnvVars(vars).then(() => ({ ok: true }));
  }

  @Get('pdf-template')
  getPdfTemplate() { return { template: this.svc.getPdfTemplate() }; }

  @Put('pdf-template')
  savePdfTemplate(@Body() body: { template: string }) {
    this.svc.savePdfTemplate(body.template);
    return { ok: true };
  }

  @Get('report-example')
  getReportExample() { return { content: this.svc.getReportExample() }; }

  @Put('report-example')
  saveReportExample(@Body() body: { content: string }) {
    this.svc.saveReportExample(body.content);
    return { ok: true };
  }
}
