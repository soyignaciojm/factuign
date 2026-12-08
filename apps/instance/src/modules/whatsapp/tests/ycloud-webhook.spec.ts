import { createHmac } from 'crypto';
import { YCloudProviderService } from '../ycloud-provider.service';
import { esc, safeColor, safeImageUrl, safeIp } from '../../../common/html.util';
import { lookupEmail, emailPattern, samePhone } from '../whatsapp-guard.util';

const SECRET = 'whsec_prueba_0123456789';
const sign = (body: string, t = '1796587332', secret = SECRET) =>
  `t=${t},s=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;

describe('Firma de los avisos de YCloud', () => {
  const body = JSON.stringify({ type: 'whatsapp.inbound_message.received', id: 'evt_1' });
  let svc: YCloudProviderService;
  beforeEach(() => {
    process.env.YCLOUD_WEBHOOK_SECRET = SECRET;
    svc = new YCloudProviderService({ get: () => '' } as any);
  });
  afterEach(() => { delete process.env.YCLOUD_WEBHOOK_SECRET; });

  it('acepta un aviso firmado con el secreto', async () => {
    expect(await svc.verifyWebhook(Buffer.from(body), sign(body))).toBe(true);
  });
  it('rechaza si el cuerpo cambia, la firma es de otro secreto o falta', async () => {
    expect(await svc.verifyWebhook(Buffer.from(body + ' '), sign(body))).toBe(false);
    expect(await svc.verifyWebhook(Buffer.from(body), sign(body, '1796587332', 'whsec_otro'))).toBe(false);
    expect(await svc.verifyWebhook(Buffer.from(body), undefined)).toBe(false);
    expect(await svc.verifyWebhook(Buffer.from(body), 't=1796587332,s=abc')).toBe(false);
    expect(await svc.verifyWebhook(undefined, sign(body))).toBe(false);
  });
  it('rechaza si la marca de tiempo no es la firmada', async () => {
    expect(await svc.verifyWebhook(Buffer.from(body), sign(body).replace('t=1796587332', 't=1796587333'))).toBe(false);
  });
  it('sin secreto fijo ni clave de la API no acepta nada', async () => {
    delete process.env.YCLOUD_WEBHOOK_SECRET;
    const old = process.env.YCLOUD_API_KEY; delete process.env.YCLOUD_API_KEY;
    expect(await svc.verifyWebhook(Buffer.from(body), sign(body))).toBe(false);
    if (old) process.env.YCLOUD_API_KEY = old;
  });
  it('la clave de la API solo se envía a direcciones de YCloud', () => {
    expect(YCloudProviderService.isYCloudUrl('https://api.ycloud.com/v2/whatsapp/media/1')).toBe(true);
    expect(YCloudProviderService.isYCloudUrl('https://ycloud.com.atacante.es/x')).toBe(false);
    expect(YCloudProviderService.isYCloudUrl('https://atacante.es/?a=ycloud.com')).toBe(false);
    expect(YCloudProviderService.isYCloudUrl('http://api.ycloud.com/x')).toBe(false);
    expect(YCloudProviderService.isYCloudUrl('no es una dirección')).toBe(false);
  });
});

describe('Datos de fuera dentro de HTML', () => {
  it('escapa etiquetas, comillas y &', () => {
    expect(esc(`<img src=x onerror="a('b')"> & c`)).toBe('&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt; &amp; c');
    expect(esc(null)).toBe('');
  });
  it('colores, imágenes e IP: solo lo que tiene esa forma', () => {
    expect(safeColor('#6366f1', '#000000')).toBe('#6366f1');
    expect(safeColor('red;}</style><script>', '#000000')).toBe('#000000');
    expect(safeImageUrl('https://x.es/logo.png')).toBe('https://x.es/logo.png');
    expect(safeImageUrl('file:///etc/passwd')).toBe('');
    expect(safeImageUrl('https://x.es/a"><script>')).toBe('');
    expect(safeIp('47.236.160.49')).toBe('47.236.160.49');
    expect(safeIp('<b>1.2.3.4</b>')).toBe('');
  });
});

describe('Unir una conversación a un cliente por su correo', () => {
  it('no admite comodines en el correo', () => {
    expect(lookupEmail('%@%.%')).toBeNull();
    expect(lookupEmail('*@*.es')).toBeNull();
    expect(lookupEmail(' Ana_Ruiz@Empresa.ES ')).toBe('ana_ruiz@empresa.es');
    expect(emailPattern('ana_ruiz@empresa.es')).toBe('ana\\_ruiz@empresa.es');
  });
  it('solo vale el mismo móvil; el chat de la web nunca coincide', () => {
    expect(samePhone('+34600111222', '600 111 222')).toBe(true);
    expect(samePhone('+34600111222', '+34600111223')).toBe(false);
    expect(samePhone('web:abc', '600111222')).toBe(false);
    expect(samePhone('+34600111222', '')).toBe(false);
    expect(samePhone('', '')).toBe(false);
  });
});
