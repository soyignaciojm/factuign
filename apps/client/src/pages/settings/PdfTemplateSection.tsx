import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { PDF_TEMPLATES, SAMPLE_INVOICE, renderTemplate } from './pdf-templates';
import { CheckCircle, Loader2, Save } from 'lucide-react';

function buildPreviewVars(tenant: any): Record<string, string> {
  const primary   = tenant?.primary_color   ?? '#6366f1';
  const secondary = tenant?.secondary_color ?? '#1e293b';
  return {
    ...SAMPLE_INVOICE,
    primary_color:    primary,
    secondary_color:  secondary,
    company_logo:     tenant?.logo_url
      ? `<img src="${tenant.logo_url}" style="max-height:50px;max-width:160px;object-fit:contain">`
      : `<span style="font-size:22px;font-weight:800;color:${primary}">${tenant?.name ?? 'Mi Empresa'}</span>`,
    company_name:     tenant?.name            ?? SAMPLE_INVOICE.company_name,
    company_address:  tenant?.business_address ?? SAMPLE_INVOICE.company_address,
    company_nif:      tenant?.nif_cif ? `CIF/NIF: ${tenant.nif_cif}` : SAMPLE_INVOICE.company_nif,
    company_email:    tenant?.email   ?? SAMPLE_INVOICE.company_email,
    company_phone:    tenant?.phone   ?? SAMPLE_INVOICE.company_phone,
    company_footer:   tenant?.footer_text ?? `${tenant?.name ?? 'Mi Empresa'} · ${tenant?.email ?? ''} · ${tenant?.nif_cif ?? ''}`,
  };
}

export default function PdfTemplateSection() {
  const qc = useQueryClient();
  const { data: tenant, isLoading: tenantLoading } = useQuery({
    queryKey: ['tenant-config'],
    queryFn: () => api.get('/company').then(r => r.data),
  });

  const { data: savedTemplateData, isLoading: templateLoading } = useQuery({
    queryKey: ['pdf-template'],
    queryFn: () => api.get('/admin/config/pdf-template').then(r => r.data),
  });

  const isLoading = tenantLoading || templateLoading;

  const [selectedId, setSelectedId] = useState<string>('limpia');
  const [previewHtml, setPreviewHtml] = useState('');

  // Determine active template on load
  useEffect(() => {
    if (!savedTemplateData) return;
    const savedHtml = savedTemplateData.template;
    if (savedHtml) {
      const match = PDF_TEMPLATES.find(t => t.html.trim() === savedHtml.trim());
      setSelectedId(match?.id ?? 'limpia');
    }
  }, [savedTemplateData]);

  // Re-render preview when selection or tenant data changes
  useEffect(() => {
    const tpl = PDF_TEMPLATES.find(t => t.id === selectedId);
    if (!tpl) return;
    const vars = buildPreviewVars(tenant);
    setPreviewHtml(renderTemplate(tpl.html, vars));
  }, [selectedId, tenant]);

  const save = useMutation({
    mutationFn: () => {
      const tpl = PDF_TEMPLATES.find(t => t.id === selectedId)!;
      return api.put('/admin/config/pdf-template', { template: tpl.html });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pdf-template'] }),
  });

  const activeTemplate = PDF_TEMPLATES.find(t => t.id === selectedId)!;

  if (isLoading) {
    return (
      <div className="card p-6 flex items-center gap-2 text-gray-400">
        <Loader2 size={16} className="animate-spin"/> Cargando…
      </div>
    );
  }

  const savedId = (() => {
    const saved = savedTemplateData?.template;
    if (!saved) return null;
    return PDF_TEMPLATES.find(t => t.html.trim() === saved.trim())?.id ?? null;
  })();

  return (
    <div className="space-y-5">
      {/* Template selector */}
      <div className="card p-5">
        <h3 className="font-semibold text-gray-900 mb-1">Elige una plantilla</h3>
        <p className="text-sm text-gray-500 mb-4">La previsualización usa tus datos reales de empresa y colores.</p>
        <div className="grid grid-cols-3 gap-4">
          {PDF_TEMPLATES.map(tpl => (
            <button
              key={tpl.id}
              onClick={() => setSelectedId(tpl.id)}
              className={`relative text-left border-2 rounded-xl overflow-hidden transition-all ${
                selectedId === tpl.id
                  ? 'border-indigo-500 shadow-md'
                  : 'border-gray-200 hover:border-gray-300'
              }`}
            >
              {/* Mini preview via scaled iframe */}
              <div className="relative w-full bg-white overflow-hidden" style={{ height: '160px' }}>
                <iframe
                  sandbox=""
                  srcDoc={renderTemplate(tpl.html, buildPreviewVars(tenant))}
                  title={tpl.name}
                  scrolling="no"
                  className="border-0 absolute top-0 left-0 origin-top-left pointer-events-none"
                  style={{ width: '794px', height: '1123px', transform: 'scale(0.265)', transformOrigin: 'top left' }}
                />
              </div>
              {/* Card info */}
              <div className="p-3 border-t border-gray-100">
                <div className="flex items-center justify-between mb-0.5">
                  <span className="text-sm font-semibold text-gray-900">{tpl.name}</span>
                  <div className="flex gap-1">
                    {savedId === tpl.id && (
                      <span className="text-xs bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded font-medium">Activa</span>
                    )}
                    {selectedId === tpl.id && (
                      <CheckCircle size={16} className="text-indigo-500"/>
                    )}
                  </div>
                </div>
                <p className="text-xs text-gray-400 leading-snug">{tpl.description}</p>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Full preview */}
      <div className="card p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="font-semibold text-gray-900">Vista previa — {activeTemplate.name}</h3>
            <p className="text-xs text-gray-400 mt-0.5">Con tus datos reales de empresa</p>
          </div>
          <button
            onClick={() => save.mutate()}
            disabled={save.isPending || savedId === selectedId}
            className="btn-primary flex items-center gap-2"
          >
            {save.isPending ? <Loader2 size={15} className="animate-spin"/> : <Save size={15}/>}
            {savedId === selectedId ? 'Plantilla activa' : 'Usar esta plantilla'}
          </button>
        </div>
        {save.isSuccess && (
          <div className="mb-3 text-sm text-emerald-600 bg-emerald-50 px-3 py-2 rounded-lg">
            ✓ Plantilla guardada. Los próximos PDFs usarán este diseño.
          </div>
        )}
        {/* A4 preview iframe */}
        <div className="border border-gray-200 rounded-lg overflow-hidden bg-gray-50 flex justify-center p-4">
          <div className="shadow-lg" style={{ width: '595px' }}>
            <iframe
              sandbox=""
              srcDoc={previewHtml}
              title="preview"
              className="w-full border-0 bg-white"
              style={{ height: '842px' }}
              scrolling="auto"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
