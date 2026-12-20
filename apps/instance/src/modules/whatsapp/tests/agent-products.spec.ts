import { checkProducts, findProduct, normalizeProducts, productsBlock } from '../agent-products';

const PRODUCTS = checkProducts([
  { id: 'agenda', name: 'Agenda en línea', kind: 'programa', what: 'Los clientes reservan solos a cualquier hora', who: 'Negocios que trabajan con cita' },
  { id: 'web', name: 'Página web', what: 'Una página que explica el negocio', who: 'Negocios sin página propia' },
]);

describe('fichas de producto del agente', () => {
  it('lo ya comprobado se queda igual y lo estropeado se salta', () => {
    expect(normalizeProducts([...PRODUCTS, { name: 'x' }])).toEqual(PRODUCTS);
    expect(normalizeProducts(undefined)).toEqual([]);
  });
  it('rechaza una ficha sin nombre, sin descripción o sin destinatario', () => {
    expect(() => checkProducts([{ name: '', what: 'algo que resuelve', who: 'empresas' }])).toThrow();
    expect(() => checkProducts([{ name: 'X1', what: 'corto', who: 'empresas' }])).toThrow();
    expect(() => checkProducts([{ name: 'X1', what: 'algo que resuelve bien', who: '' }])).toThrow();
    expect(() => checkProducts('no')).toThrow();
  });
  it('da identificador a las nuevas y no repite', () => {
    let n = 0;
    const out = checkProducts([{ name: 'Nuevo', what: 'algo que resuelve bien', who: 'empresas' }, { ...PRODUCTS[0] }, { ...PRODUCTS[0] }], () => `prod_${++n}`);
    expect(new Set(out.map(p => p.id)).size).toBe(3);
    expect(out[0].kind).toBe('servicio');
  });
  it('encuentra el producto por identificador o por el nombre que lleva una campaña', () => {
    expect(findProduct(PRODUCTS, 'agenda')?.id).toBe('agenda');
    expect(findProduct(PRODUCTS, 'Agenda en línea')?.id).toBe('agenda');
    expect(findProduct(PRODUCTS, 'Agenda en línea con pagos')?.id).toBe('agenda');
    expect(findProduct(PRODUCTS, 'Otra cosa')).toBeUndefined();
    expect(findProduct(PRODUCTS, '')).toBeUndefined();
  });
  it('el bloque prohíbe preguntar qué producto quiere y dice lo asignado', () => {
    const b = productsBlock(PRODUCTS, { product: PRODUCTS[0], why: '80 mensajes al día a mano' });
    expect(b).toContain('NUNCA le preguntes qué producto');
    expect(b).toContain('lo que encaja es «Agenda en línea» (80 mensajes al día a mano)');
    expect(b).toContain('id «web»');
  });
  it('si viene de una campaña manda el producto de la campaña', () => {
    const b = productsBlock(PRODUCTS, { product: PRODUCTS[1] }, true);
    expect(b).toContain('manda el producto de la campaña');
    expect(b).not.toContain('lo que encaja es');
  });
  it('sin productos no hay bloque', () => { expect(productsBlock([])).toBe(''); });
});
