/**
 * Pregunta de confirmación pintada por la propia aplicación. Sustituye a window.confirm, que en la aplicación
 * instalada (ventana propia) puede no llegar a mostrarse y entonces la acción nunca se ejecuta.
 * Sigue el patrón de las fichas (fixed inset-0 z-50 + panel) para heredar el aspecto de cristal.
 */
export function ask(message: string, okLabel = 'Aceptar', danger = false): Promise<boolean> {
  return new Promise(resolve => {
    const host = document.querySelector('.app-shell') ?? document.body;
    const back = document.createElement('div');
    back.className = 'fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40';
    back.setAttribute('role', 'dialog'); back.setAttribute('aria-modal', 'true');
    const panel = document.createElement('div');
    panel.className = 'bg-white rounded-2xl shadow-xl p-6 w-full max-w-sm';
    const text = document.createElement('p');
    text.className = 'text-sm text-gray-800 whitespace-pre-line'; text.textContent = message;
    const row = document.createElement('div'); row.className = 'flex justify-end gap-2 mt-5';
    const no = document.createElement('button'); no.type = 'button'; no.className = 'btn-ghost'; no.textContent = 'Cancelar';
    const yes = document.createElement('button'); yes.type = 'button'; yes.className = 'btn-primary'; yes.textContent = okLabel;
    if (danger) yes.style.background = '#dc2626';
    row.append(no, yes); panel.append(text, row); back.append(panel); host.append(back);
    const close = (v: boolean) => { document.removeEventListener('keydown', onKey); back.remove(); resolve(v); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(false); };
    document.addEventListener('keydown', onKey);
    back.addEventListener('mousedown', e => { if (e.target === back) close(false); });
    no.addEventListener('click', () => close(false)); yes.addEventListener('click', () => close(true));
    yes.focus();
  });
}
