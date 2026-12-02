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
