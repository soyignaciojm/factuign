#!/usr/bin/env node
/**
 * Convierte un HTML en PDF con Chromium.   Uso: node pdf-engine.js entrada.html salida.pdf
 *
 * Se ejecuta como proceso aparte (no dentro del servidor) para que un fallo de Chromium
 * no tumbe la aplicación. Navegador: PUPPETEER_EXECUTABLE_PATH, o el Chromium del
 * sistema, o el que descarga Puppeteer.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

function findChrome(puppeteer) {
  const candidates = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome-stable',
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  try { return puppeteer.executablePath(); } catch { return undefined; }
}

(async () => {
  const [htmlFile, outFile] = process.argv.slice(2);
  if (!htmlFile || !outFile) throw new Error('Uso: pdf-engine.js entrada.html salida.pdf');

  const mod = require('puppeteer');
  const puppeteer = mod.default || mod;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-chrome-'));

  let browser;
  try {
    browser = await puppeteer.launch({
      headless: true,
      executablePath: findChrome(puppeteer),
      userDataDir: profile,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--no-zygote'],
    });
    const page = await browser.newPage();
    // El HTML lleva datos que escriben otras personas: no se ejecuta código y solo se cargan recursos
    // de internet (imágenes, fuentes). Nada de ficheros del servidor ni de direcciones internas.
    await page.setJavaScriptEnabled(false);
    await page.setRequestInterception(true);
    const internal = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[?::1\]?|\[?f[cd][0-9a-f]{2}:)/i;
    page.on('request', (req) => {
      try {
        const u = new URL(req.url());
        if (u.protocol === 'data:' || u.protocol === 'about:') return req.continue();
        // Sin punto en el nombre es otro contenedor o equipo de la red interna.
        if ((u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.') && !internal.test(u.hostname)) return req.continue();
      } catch (_) {}
      req.abort();
    });
    await page.setContent(fs.readFileSync(htmlFile, 'utf8'), { waitUntil: 'load' });
    const pdf = await page.pdf({
      format: 'A4', printBackground: true, displayHeaderFooter: false,
      margin: { top: '14mm', bottom: '10mm', left: '0', right: '0' },
    });
    fs.writeFileSync(outFile, pdf);
    process.stdout.write('OK:' + pdf.length);
  } finally {
    if (browser) await browser.close().catch(() => {});
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch((e) => { process.stderr.write('ERR:' + e.message); process.exit(1); });
