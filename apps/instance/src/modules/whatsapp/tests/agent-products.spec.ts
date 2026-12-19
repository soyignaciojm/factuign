import { DEFAULT_PRODUCTS, checkProducts, findProduct, productsBlock, productLines } from '../agent-products';

describe('fichas de producto del agente', () => {
  it('las de fábrica pasan su propia comprobación', () => {
    expect(checkProducts(DEFAULT_PRODUCTS)).toEqual(DEFAULT_PRODUCTS);
  });
  it('rechaza una ficha sin nombre, sin descripción o sin destinatario', () => {
    expect(() => checkProducts([{ name: '', what: 'algo que resuelve', who: 'empresas' }])).toThrow();
    expect(() => checkProducts([{ name: 'X1', what: 'corto', who: 'empresas' }])).toThrow();
    expect(() => checkProducts([{ name: 'X1', what: 'algo que resuelve bien', who: '' }])).toThrow();
    expect(() => checkProducts('no')).toThrow();
  });
  it('da identificador a las nuevas y no repite', () => {
    let n = 0;
    const out = checkProducts([{ name: 'Nuevo', what: 'algo que resuelve bien', who: 'empresas' }, { ...DEFAULT_PRODUCTS[0] }, { ...DEFAULT_PRODUCTS[0] }], () => `prod_${++n}`);
    expect(new Set(out.map(p => p.id)).size).toBe(3);
    expect(out[0].kind).toBe('programa');
  });
  it('encuentra el producto por identificador o por el nombre que lleva una campaña', () => {
    expect(findProduct(DEFAULT_PRODUCTS, 'wayp')?.id).toBe('wayp');
    expect(findProduct(DEFAULT_PRODUCTS, 'Wayp')?.id).toBe('wayp');
    expect(findProduct(DEFAULT_PRODUCTS, 'Wayp con pedidos')?.id).toBe('wayp');
    expect(findProduct(DEFAULT_PRODUCTS, 'Otra cosa')).toBeUndefined();
    expect(findProduct(DEFAULT_PRODUCTS, '')).toBeUndefined();
  });
  it('el bloque prohíbe preguntar qué programa quiere y dice lo asignado', () => {
    const b = productsBlock(DEFAULT_PRODUCTS, { product: DEFAULT_PRODUCTS[0], why: '80 mensajes al día a mano' });
    expect(b).toContain('NUNCA le preguntes qué programa');
    expect(b).toContain('lo que encaja es «Wayp» (80 mensajes al día a mano)');
    expect(b).toContain('id «oneway»');
  });
  it('si viene de una campaña manda el producto de la campaña', () => {
    const b = productsBlock(DEFAULT_PRODUCTS, { product: DEFAULT_PRODUCTS[1] }, true);
    expect(b).toContain('manda el producto de la campaña');
    expect(b).not.toContain('lo que encaja es');
  });
  it('sin productos no hay bloque, y no se escriben precios en las fichas de fábrica', () => {
    expect(productsBlock([])).toBe('');
    expect(productLines(DEFAULT_PRODUCTS)).not.toMatch(/\d\s?(€|euros)/i);
  });
});
