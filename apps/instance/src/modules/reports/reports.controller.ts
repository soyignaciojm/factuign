import { Controller, Get, Post, Put, Delete, Body, Param, Query, HttpCode, Inject, BadRequestException } from '@nestjs/common';
import { meetingHtml } from './meeting-report';
import { SupabaseClient } from '@supabase/supabase-js';
import { ReportsService } from './reports.service';
import { ReportPdfService } from './report-pdf.service';
import { AnalyzeTranscriptionDto, CreateReportDto, UpdateReportDto } from './dto/report.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { SUPABASE_ADMIN } from '../../config/supabase.provider';
import type { AuthUser } from '../auth/types';

@Controller('reports')
export class ReportsController {
  constructor(
    private svc: ReportsService,
    private pdf: ReportPdfService,
    @Inject(SUPABASE_ADMIN) private client: SupabaseClient,
  ) {}

  @Post('analyze')    analyze(@CurrentUser() u: AuthUser, @Body() dto: AnalyzeTranscriptionDto) { return this.svc.analyze(u.tenantId, dto); }
  @Post('questions')  generateQuestions(@CurrentUser() u: AuthUser, @Body() body: { transcription: string; client_id?: string }) { return this.svc.generateQuestions(u.tenantId, body); }

  @Post('executive-pdf')
  async executivePdf(@CurrentUser() u: AuthUser, @Body() body: any) {
    const { data: tenant } = await this.client.from('tenants').select('*').eq('id', u.tenantId).single();
    let clientName = body.client_name ?? '';
    if (!clientName && body.client_id) {
      const { data: c } = await this.client.from('clients').select('name').eq('id', body.client_id).single();
      clientName = c?.name ?? '';
    }
    const buffer = await this.pdf.generateExecutiveReport({ ...body, client_name: clientName }, tenant);
    const isPdf = buffer[0] === 0x25 && buffer[1] === 0x50;
    return {
      data: buffer.toString('base64'),
      mimeType: isPdf ? 'application/pdf' : 'text/html',
      filename: `informe-ejecutivo.${isPdf ? 'pdf' : 'html'}`,
    };
  }

  /* ── Informes de reunión ── */
  @Post('meeting')
  createMeeting(@CurrentUser() u: AuthUser, @Body() body: any) { return this.svc.createMeetingReport(u.tenantId, body ?? {}); }

  @Put('meeting/:id')
  updateMeeting(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: any) { return this.svc.updateMeetingReport(u.tenantId, id, body ?? {}); }

  @Get('meeting/:id/pdf')
  async meetingPdf(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const report: any = await this.svc.get(u.tenantId, id);
    if (report?.full_analysis?.kind !== 'meeting') throw new BadRequestException('Este informe no es un informe de reunión');
    const { data: tenant } = await this.client.from('tenants').select('name, logo_url, primary_color').eq('id', u.tenantId).single();
    const buffer = await this.pdf.renderHtml(meetingHtml(report.full_analysis, tenant ?? {}, report.client?.name));
    const isPdf = buffer[0] === 0x25 && buffer[1] === 0x50;
    const name = String(report.full_analysis.title || 'reunion').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
    return { data: buffer.toString('base64'), mimeType: isPdf ? 'application/pdf' : 'text/html', filename: `informe-${name || 'reunion'}.${isPdf ? 'pdf' : 'html'}` };
  }

  @Get()           list(@CurrentUser() u: AuthUser, @Query() q: any)                         { return this.svc.list(u.tenantId, q); }
  @Get(':id')      get(@CurrentUser() u: AuthUser, @Param('id') id: string)                  { return this.svc.get(u.tenantId, id); }
  @Post()          create(@CurrentUser() u: AuthUser, @Body() dto: CreateReportDto)           { return this.svc.create(u.tenantId, dto); }
  @Put(':id')      update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: UpdateReportDto) { return this.svc.update(u.tenantId, id, dto); }
  @Post(':id/convert') convert(@CurrentUser() u: AuthUser, @Param('id') id: string)          { return this.svc.convertToQuote(u.tenantId, id); }
  @Delete(':id') @HttpCode(204) remove(@CurrentUser() u: AuthUser, @Param('id') id: string)  { return this.svc.remove(u.tenantId, id); }
}
