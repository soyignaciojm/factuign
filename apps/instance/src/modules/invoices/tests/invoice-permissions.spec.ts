import { canDelete, canReopen } from '../invoices.service';

describe('permisos sobre documentos emitidos', () => {
  it('un borrador lo borra cualquiera con escritura', () => {
    expect(canDelete('user', 'draft')).toBe(true);
    expect(canDelete('admin', 'draft')).toBe(true);
  });
  it('una factura emitida o pagada solo la borra un administrador', () => {
    for (const st of ['sent', 'viewed', 'paid', 'partially_paid', 'overdue', 'refunded', 'accepted', 'converted']) {
      expect(canDelete('user', st)).toBe(false);
      expect(canDelete('admin', st)).toBe(true);
    }
  });
  it('devolver a borrador un documento emitido es solo de administrador', () => {
    expect(canReopen('user', 'paid')).toBe(false);
    expect(canReopen('user', 'draft')).toBe(true);
    expect(canReopen('admin', 'paid')).toBe(true);
  });
});
