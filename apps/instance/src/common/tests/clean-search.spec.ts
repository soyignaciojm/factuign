import { cleanSearch } from '../supabase.service';

describe('cleanSearch: lo que se busca es solo texto', () => {
  it('deja pasar nombres y correos', () => {
    expect(cleanSearch('  Ana   López ')).toBe('Ana López');
    expect(cleanSearch('ana@empresa.es')).toBe('ana@empresa.es');
    expect(cleanSearch("O'Brien")).toBe("O'Brien");
  });
  it('quita los signos con los que se escriben condiciones', () => {
    expect(cleanSearch('x%,tenant_id.neq.(1)')).toBe('x tenant_id.neq. 1');
    expect(cleanSearch('a,notes.ilike.*secreto*')).not.toMatch(/[,()*%]/);
  });
  it('corta textos enormes y aguanta valores raros', () => {
    expect(cleanSearch('a'.repeat(500))).toHaveLength(100);
    expect(cleanSearch(undefined)).toBe('');
    expect(cleanSearch({} as any)).toBe('[object Object]');
  });
});
