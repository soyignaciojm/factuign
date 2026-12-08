import { Injectable, Logger } from '@nestjs/common';
import { pdfEnginePath } from '../../common/pdf-engine';
import { execFileSync } from 'child_process';
import { writeFileSync, readFileSync, unlinkSync, existsSync } from 'fs';
import { join } from 'path';
import { esc, safeColor, safeImageUrl } from '../../common/html.util';

@Injectable()
export class ReportPdfService {
  private readonly logger = new Logger(ReportPdfService.name);

  async generateExecutiveReport(data: any, tenant: any): Promise<Buffer> {
    const html = this.buildHtml(data, tenant);
    return this.renderPdf(html);
  }

  private buildHtml(d: any, t: any): string {
    // Limpiar caracteres problemáticos del JSON de OpenAI (mojibake, emojis en palabras españolas)
    const clean = (s: any): string => {
      if (!s) return '';
      // Además de limpiar, se escapa: estos textos vienen del análisis de la IA y de la ficha del cliente.
      return esc(String(s)
        .replace(/[^\x00-\x7FÀ-ɏḀ-ỿÀ-ɏḀ-ỿ]/g, '')
        .normalize('NFC'));
    };

    const primary     = safeColor(t?.primary_color, '#6366f1');
    const logoUrl     = safeImageUrl(t?.logo_url);
    const dark        = '#1e293b';
    const fmt = (n: number) =>
      new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n ?? 0);
    const nd          = new Date();
    const now         = `${String(nd.getDate()).padStart(2,'0')}/${String(nd.getMonth()+1).padStart(2,'0')}/${nd.getFullYear()}`;
    const clientName  = clean(d.client_name ?? '');
    const companyName = clean(t?.name ?? '');
    const projectName = clean(d.project_name ?? 'Propuesta Técnica y Económica');

    const logoHtml = logoUrl
      ? `<img src="${esc(logoUrl)}" style="max-height:48px;max-width:160px;object-fit:contain">`
      : `<span style="font-size:16px;font-weight:800;color:${primary}">${companyName}</span>`;

    const cx: Record<string, string> = { low: '#16a34a', medium: '#d97706', high: '#dc2626' };
    const cxLabel: Record<string, string> = { low: 'Baja', medium: 'Media', high: 'Alta' };
    const complexity  = d.complexity ?? 'medium';
    const cxColor     = cx[complexity] ?? '#d97706';

    // ── Solution sections ──────────────────────────────────────────────────────
    const solutionSections = (d.solution_sections ?? []).map((s: any, i: number) => `
      <div style="margin-bottom:24px">
        <h3 style="font-size:13px;font-weight:700;color:${primary};margin-bottom:8px">${i + 2}. ${clean(s.title)}</h3>
        <p style="color:#374151;line-height:1.7;margin-bottom:10px">${clean(s.content)}</p>
        ${(s.items ?? []).length ? `<ul style="list-style:none;padding:0">${(s.items as string[]).map(item => `
          <li style="display:flex;align-items:flex-start;gap:8px;padding:5px 0;border-bottom:1px solid #f1f5f9;color:#374151;font-size:12px">
            <span style="color:${primary};font-weight:700;flex-shrink:0">•</span>${clean(item)}
          </li>`).join('')}</ul>` : ''}
      </div>`).join('');

    // ── System flow — lista numerada con círculos (NO tabla) ───────────────────
    const flowItems = (d.system_flow ?? []).map((f: any) => `
      <div style="display:flex;align-items:flex-start;gap:14px;padding:11px 0;border-bottom:1px solid #f1f5f9">
        <span style="display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;min-width:26px;background:${primary};color:white;border-radius:50%;font-weight:800;font-size:11px;flex-shrink:0">${esc(f.step)}</span>
        <div style="flex:1;color:#374151;font-size:13px">${clean(f.action)}</div>
        <span style="font-size:11px;color:white;background:#64748b;padding:2px 10px;border-radius:12px;white-space:nowrap;flex-shrink:0">${clean(f.location)}</span>
      </div>`).join('');

    // ── Technical stack ────────────────────────────────────────────────────────
    const stackRows = (d.technical_stack ?? []).map((s: any) => `
      <tr>
        <td style="padding:9px 12px;border-bottom:1px solid #f1f5f9;font-weight:600;color:${primary};font-size:12px">${clean(s.component)}</td>
        <td style="padding:9px 12px;border-bottom:1px solid #f1f5f9;color:#374151">${clean(s.technology)}</td>
      </tr>`).join('');

    const whyItems = (d.why_this_approach ?? []).map((w: string) => `
      <li style="display:flex;align-items:flex-start;gap:8px;padding:6px 0;border-bottom:1px solid #f1f5f9;color:#374151;font-size:12px">
        <span style="color:${primary};font-weight:700;flex-shrink:0">✓</span>${clean(w)}
      </li>`).join('');

    // ── Work phases: PRIORIZAR work_sections × hourly_rate del usuario ──────────
    // Si el usuario tiene work_sections editadas con tarifa, son la fuente de verdad
    const userSections: any[] = d.work_sections ?? [];
    const userRate = Number(d.hourly_rate ?? 0);
    const aiPhases: any[]    = d.work_phases ?? [];

    // Construir fases desde los datos del usuario si los tiene
    let effectivePhases: any[];
    let effectiveTotal: number;

    if (userSections.length > 0 && userRate > 0) {
      // Usar work_sections del usuario × tarifa = fuente de verdad
      effectivePhases = userSections.map((s: any, i: number) => ({
        number:      i + 1,
        name:        s.name || s.description?.slice(0, 60) || `Fase ${i + 1}`,
        deliverables: s.description || '',
        investment:  Math.round((Number(s.hours) || 0) * userRate),
      }));
      effectiveTotal = effectivePhases.reduce((a, p) => a + p.investment, 0);
    } else if (aiPhases.length > 0) {
      // Fallback: fases de la IA
      effectivePhases = aiPhases;
      effectiveTotal  = Number(d.investment_total) || aiPhases.reduce((a: number, p: any) => a + (Number(p.investment) || 0), 0);
    } else {
      effectivePhases = [];
      effectiveTotal  = Number(d.investment_total) || 0;
    }

    const phaseRows = effectivePhases.map((p: any) => `
      <tr>
        <td style="padding:12px;border-bottom:1px solid #f1f5f9;text-align:center;width:36px">
          <span style="display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;background:${primary};color:white;border-radius:50%;font-weight:700;font-size:12px">${esc(p.number)}</span>
        </td>
        <td style="padding:12px;border-bottom:1px solid #f1f5f9">
          <div style="font-weight:700;color:#111827;margin-bottom:4px">${clean(p.name)}</div>
          <div style="font-size:11px;color:#6b7280;line-height:1.5">${clean(p.deliverables)}</div>
        </td>
        <td style="padding:12px;border-bottom:1px solid #f1f5f9;text-align:right;font-weight:700;color:${primary};white-space:nowrap;font-size:14px">${fmt(p.investment ?? 0)}</td>
      </tr>`).join('');

    // ── Monthly costs ──────────────────────────────────────────────────────────
    const costRows = (d.monthly_costs ?? []).map((c: any) => `
      <tr>
        <td style="padding:9px 12px;border-bottom:1px solid #f1f5f9;font-weight:600;color:#374151">${clean(c.concept)}</td>
        <td style="padding:9px 12px;border-bottom:1px solid #f1f5f9;font-weight:700;color:${primary};text-align:center;white-space:nowrap">${clean(c.cost)}</td>
        <td style="padding:9px 12px;border-bottom:1px solid #f1f5f9;color:#6b7280;font-size:11px">${clean(c.notes)}</td>
      </tr>`).join('');

    // ── Key benefits (2-column grid) ───────────────────────────────────────────
    const benefits = d.key_benefits ?? [];
    const benefitCards = benefits.map((b: any) => `
      <div style="background:#f8fafc;border-radius:8px;padding:16px;border:1px solid #e2e8f0">
        <div style="font-weight:700;color:${primary};margin-bottom:6px;font-size:13px">${clean(b.title)}</div>
        <div style="color:#374151;font-size:12px;line-height:1.6">${clean(b.description)}</div>
      </div>`).join('');

    // ── Next steps ─────────────────────────────────────────────────────────────
    const nextStepsHtml = (d.next_steps ?? []).map((s: string) => `
      <li style="display:flex;align-items:flex-start;gap:10px;padding:7px 0;border-bottom:1px solid #f1f5f9;color:#374151;font-size:12px">
        <span style="color:${primary};font-weight:700;flex-shrink:0">→</span>${clean(s)}
      </li>`).join('');

    const solutionIncludes = (d.solution_includes ?? []).map((s: string) => `
      <li style="display:flex;align-items:flex-start;gap:8px;padding:5px 0;color:#374151;font-size:12px">
        <span style="color:${primary};font-weight:700;flex-shrink:0">•</span>${s}
      </li>`).join('');

    return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>${projectName} — ${companyName}</title>
  <style>
    @page{margin:14mm 0 10mm 0}
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:-apple-system,"Segoe UI",Helvetica,sans-serif;font-size:13px;color:#1f2937;background:#fff}
    .page-break{page-break-after:always}
    .section{margin-bottom:32px}
    .section-title{font-size:18px;font-weight:800;color:${dark};border-bottom:3px solid ${primary};padding-bottom:10px;margin-bottom:20px;break-after:avoid;page-break-after:avoid}
    .section-wrap{break-inside:avoid;page-break-inside:avoid}
    .subsection-title{font-size:13px;font-weight:700;color:${primary};margin-bottom:10px}
    table{width:100%;border-collapse:collapse}
    .benefit-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
    ul{list-style:none;padding:0}
    .body{padding:32px 40px}
    .footer{padding:14px 40px;background:#f8fafc;border-top:2px solid ${primary};display:flex;justify-content:space-between;font-size:10px;color:#9ca3af}
  </style>
</head>
<body>

<!-- ═══════════════════════ PORTADA (fondo blanco) ═══════════════════════ -->
<div style="background:#ffffff;padding:32px 40px 24px;border-bottom:3px solid ${primary}">
  <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:24px">
    <div>
      ${logoUrl ? `<img src="${esc(logoUrl)}" style="max-height:52px;max-width:180px;object-fit:contain;margin-bottom:6px"><br>` : ''}
      <span style="font-weight:800;font-size:${t?.logo_url ? '13px' : '20px'};color:${primary}">${companyName}</span>
      ${t?.email ? `<div style="color:#6b7280;font-size:11px;margin-top:2px">${esc(t.email)}</div>` : ''}
      ${t?.phone ? `<div style="color:#6b7280;font-size:11px">${esc(t.phone)}</div>` : ''}
      ${t?.business_address ? `<div style="color:#6b7280;font-size:11px">${esc(t.business_address)}</div>` : ''}
    </div>
    <div style="text-align:right">
      <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.1em;color:${primary};margin-bottom:6px">Propuesta Técnica y Económica</div>
      <h1 style="font-size:22px;font-weight:900;line-height:1.2;color:#111827;margin-bottom:6px">${projectName}</h1>
      <div style="color:#9ca3af;font-size:11px">${now}</div>
      ${clientName ? `<div style="color:#374151;font-size:13px;font-weight:700;margin-top:6px">Para: ${clientName}</div>` : ''}
    </div>
  </div>
  <div style="display:flex;background:#f8fafc;border-radius:8px;overflow:hidden;border:1px solid #e5e7eb">
    ${clientName ? `<div style="padding:12px 18px;border-right:1px solid #e5e7eb;flex:1"><div style="font-size:10px;color:#9ca3af;font-weight:700;text-transform:uppercase;letter-spacing:.05em">Cliente</div><div style="font-size:13px;color:#111827;font-weight:700;margin-top:3px">${clientName}</div></div>` : ''}
    <div style="padding:12px 18px;border-right:1px solid #e5e7eb;flex:1"><div style="font-size:10px;color:#9ca3af;font-weight:700;text-transform:uppercase;letter-spacing:.05em">Inversión total</div><div style="font-size:15px;color:${primary};font-weight:900;margin-top:3px">${fmt(effectiveTotal)}</div></div>
    <div style="padding:12px 18px;flex:1"><div style="font-size:10px;color:#9ca3af;font-weight:700;text-transform:uppercase;letter-spacing:.05em">Plazo estimado</div><div style="font-size:13px;color:#111827;font-weight:700;margin-top:3px">${esc(d.delivery_weeks ?? '?')} semanas</div></div>
  </div>
  <div style="margin-top:8px;font-size:10px;color:#9ca3af">Preparado por: ${companyName}${t?.email ? ` · ${esc(t.email)}` : ''}</div>
</div>

<div class="body">

<!-- ═══════════════════════ 1. RESUMEN EJECUTIVO ═══════════════════════ -->
<div class="section">
  <div class="section-title">1. Resumen Ejecutivo</div>
  <div style="background:#f8fafc;border-left:4px solid ${primary};border-radius:4px;padding:20px 24px;color:#374151;line-height:1.8;font-size:13px;white-space:pre-line;text-align:justify">${d.project_summary ?? ''}</div>

  ${solutionIncludes ? `
  <div style="margin-top:20px">
    <div style="font-size:12px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:.05em;margin-bottom:10px">La solución propuesta incluye:</div>
    <ul>${solutionIncludes}</ul>
  </div>` : ''}
</div>

<!-- ═══════════════════════ 2. LA SOLUCIÓN ═══════════════════════ -->
${solutionSections ? `
<div class="section">
  <div class="section-title">2. La Solución: Descripción Detallada</div>
  ${solutionSections}
</div>` : ''}

<!-- ═══════════════════════ 3. FLUJO DEL SISTEMA ═══════════════════════ -->
${flowItems ? `
<div class="section">
  <div class="section-title">3. Flujo Completo del Sistema</div>
  <div style="background:#f8fafc;border-radius:8px;padding:0 20px">${flowItems}</div>
</div>` : ''}

<!-- ═══════════════════════ 4. ARQUITECTURA TÉCNICA ═══════════════════════ -->
<div class="section">
  <div class="section-title">4. Arquitectura Técnica</div>
  ${stackRows ? `
  <div class="subsection-title">Stack tecnológico</div>
  <table style="margin-bottom:24px">
    <thead>
      <tr>
        <th style="background:${dark};color:white;padding:9px 12px;text-align:left;width:35%">Componente</th>
        <th style="background:${dark};color:white;padding:9px 12px;text-align:left">Tecnología / Herramienta</th>
      </tr>
    </thead>
    <tbody>${stackRows}</tbody>
  </table>` : ''}
  ${whyItems ? `
  <div class="subsection-title">Por qué esta arquitectura</div>
  <ul style="background:#f8fafc;border-radius:8px;padding:4px 16px">${whyItems}</ul>` : ''}
</div>

<!-- ═══════════════════════ 5. FASES Y PRESUPUESTO ═══════════════════════ -->
${phaseRows ? `
<div class="section">
  <div class="section-title">5. Fases de Desarrollo y Presupuesto</div>
  <table>
    <thead>
      <tr>
        <th style="background:${dark};color:white;padding:10px 12px;width:40px"></th>
        <th style="background:${dark};color:white;padding:10px 14px;text-align:left">Fase y Entregables</th>
        <th style="background:${dark};color:white;padding:10px 12px;text-align:right;width:120px">Inversión</th>
      </tr>
    </thead>
    <tbody>${phaseRows}</tbody>
  </table>
  <div style="background:${primary};color:white;border-radius:8px;padding:18px 24px;display:flex;justify-content:space-between;align-items:center;margin-top:16px">
    <div>
      <div style="font-size:14px;font-weight:600;opacity:.85">INVERSIÓN TOTAL (IVA no incluido)</div>
    </div>
    <div style="font-size:26px;font-weight:900">${fmt(effectiveTotal)}</div>
  </div>
  ${d.delivery_weeks ? `<div style="margin-top:10px;font-size:11px;color:#6b7280">* Plazo estimado de desarrollo: ${esc(d.delivery_weeks)} semanas desde la aprobación del presupuesto.</div>` : ''}
</div>` : ''}

<!-- ═══════════════════════ 6. COSTES OPERATIVOS ═══════════════════════ -->
${costRows ? `
<div class="section section-wrap">
  <div class="section-title">6. Costes Operativos Mensuales Estimados</div>
  <table>
    <thead>
      <tr>
        <th style="background:${dark};color:white;padding:9px 12px;text-align:left">Concepto</th>
        <th style="background:${dark};color:white;padding:9px 12px;text-align:center;width:120px">Coste/mes</th>
        <th style="background:${dark};color:white;padding:9px 12px;text-align:left">Notas</th>
      </tr>
    </thead>
    <tbody>${costRows}</tbody>
    ${d.monthly_total ? `<tfoot><tr style="background:#f1f5f9"><td colspan="3" style="padding:10px 12px;font-size:12px;color:#374151"><strong>Total estimado mensual:</strong> ${esc(d.monthly_total)}</td></tr></tfoot>` : ''}
  </table>
</div>` : ''}

<!-- ═══════════════════════ 7. POR QUÉ ELEGIR ESTA SOLUCIÓN ═══════════════════════ -->
${benefitCards ? `
<div class="section section-wrap">
  <div class="section-title">7. Por qué Elegir esta Solución</div>
  <div class="benefit-grid">${benefitCards}</div>
</div>` : ''}

<!-- ═══════════════════════ 8. PRÓXIMOS PASOS ═══════════════════════ -->
${nextStepsHtml ? `
<div class="section section-wrap">
  <div class="section-title">8. Próximos Pasos</div>
  <ul style="background:#f8fafc;border-radius:8px;padding:4px 16px">${nextStepsHtml}</ul>
  <div style="margin-top:24px;background:${primary};color:white;border-radius:10px;padding:20px 28px;text-align:center">
    <div style="font-size:15px;font-weight:800;margin-bottom:4px">¿Avanzamos con el proyecto?</div>
    <div style="font-size:12px;opacity:.8">Contacta con nosotros para confirmar los detalles y dar el primer paso.</div>
    ${t?.email ? `<div style="font-size:13px;font-weight:600;margin-top:8px">${esc(t.email)}</div>` : ''}
  </div>
</div>` : ''}

<!-- Nota legal -->
<div style="margin-top:24px;padding:12px 16px;background:#fffbeb;border:1px solid #fde68a;border-radius:6px;font-size:11px;color:#92400e">
  <strong>Nota:</strong> Esta propuesta tiene una validez de 30 días naturales desde su emisión. Todos los precios indicados están expresados en euros y no incluyen IVA (21%).
</div>

</div><!-- /body -->

<div class="footer">
  <span>${t?.footer_text ? esc(t.footer_text) : `${companyName}${t?.email ? ` · ${esc(t.email)}` : ''}`}</span>
  <span>Propuesta generada el ${now}</span>
</div>

</body>
</html>`;
  }

  /** PDF de un informe de reunión (HTML ya montado). */
  renderHtml(html: string): Promise<Buffer> { return this.renderPdf(html); }

  private async renderPdf(html: string): Promise<Buffer> {
    // Usar script externo que funciona desde cualquier entorno (evita problema snap en PM2)
    const engineScript = pdfEnginePath();
    const tmpId = `pdf-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const tmpHtml = `/tmp/${tmpId}.html`;
    const tmpPdf  = `/tmp/${tmpId}.pdf`;

    try {
      writeFileSync(tmpHtml, html, 'utf8');
      execFileSync(process.execPath, [engineScript, tmpHtml, tmpPdf], { timeout: 30000 });
      const pdf = readFileSync(tmpPdf);
      this.logger.log(`Executive report PDF generated (${pdf.length} bytes)`);
      return pdf;
    } catch (err: any) {
      this.logger.warn(`PDF engine failed: ${err.message?.slice(0, 120)}`);
      // Fallback: HTML imprimible
      const printHtml = html.replace('</head>', '<style>@page{margin:14mm 0 10mm 0}</style></head>');
      return Buffer.from(printHtml, 'utf-8');
    } finally {
      try { if (existsSync(tmpHtml)) unlinkSync(tmpHtml); } catch {}
      try { if (existsSync(tmpPdf))  unlinkSync(tmpPdf);  } catch {}
    }
  }
}
