import { parse } from 'dotenv';
import { applyEnvVars, encodeEnvValue } from './env-file.util';

const roundTrip = (key: string, value: string) => parse(`${key}=${encodeEnvValue(key, value)}\n`)[key];

describe('applyEnvVars', () => {
  it('rechaza variables que no son de integraciones', () => {
    for (const key of ['SUPABASE_SERVICE_KEY', 'LICENSE_KEY', 'LICENSE_PUBLIC_KEY', 'PORT', 'APP_URL', 'JWT_SECRET', 'NODE_OPTIONS']) {
      expect(() => applyEnvVars('', { [key]: 'x' })).toThrow();
    }
  });

  it('no deja colar otra variable con un salto de línea', () => {
    expect(() => applyEnvVars('', { SMTP_HOST: 'smtp.x.com\nLICENSE_KEY=falsa' })).toThrow();
    expect(() => applyEnvVars('', { SMTP_PASS: 'a\rb' })).toThrow();
  });

  it('sustituye la línea existente y conserva las demás', () => {
    const { content } = applyEnvVars('PORT=4000\nSMTP_HOST=viejo\nJWT_SECRET=abc\n', { SMTP_HOST: 'smtp.nuevo.com' });
    expect(content).toBe('PORT=4000\nSMTP_HOST=smtp.nuevo.com\nJWT_SECRET=abc\n');
  });

  it('añade la variable si no existía e ignora valores vacíos', () => {
    const { content, applied } = applyEnvVars('PORT=4000\n', { OPENAI_API_KEY: 'sk-1', SMTP_PASS: '' });
    expect(content).toBe('PORT=4000\nOPENAI_API_KEY=sk-1\n');
    expect(applied).toEqual({ OPENAI_API_KEY: 'sk-1' });
  });

  it('guarda intactas las contraseñas con símbolos', () => {
    for (const pass of ['a$&b$1c', 'con espacio #y almohadilla', "it's", 'dobles"comillas', '  bordes  ', 'p=a=b']) {
      expect(roundTrip('SMTP_PASS', pass)).toBe(pass);
      const { content } = applyEnvVars('SMTP_PASS=vieja\n', { SMTP_PASS: pass });
      expect(parse(content).SMTP_PASS).toBe(pass);
    }
  });

  it('admite varias líneas solo en los textos del informe', () => {
    const text = 'Línea uno\nLínea dos';
    const { content } = applyEnvVars('PORT=4000\n', { AI_REPORT_INSTRUCTIONS: text });
    const parsed = parse(content);
    expect(parsed.AI_REPORT_INSTRUCTIONS).toBe(text);
    expect(parsed.PORT).toBe('4000');
    expect(Object.keys(parsed)).toEqual(['PORT', 'AI_REPORT_INSTRUCTIONS']);
  });
});
