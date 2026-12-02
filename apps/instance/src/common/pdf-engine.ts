import { existsSync } from 'fs';
import { join } from 'path';

/**
 * Ruta del guion que convierte HTML en PDF. Por defecto el que va en el propio
 * programa (apps/instance/scripts/pdf-engine.js); PDF_ENGINE_PATH permite usar otro.
 */
export function pdfEnginePath(): string {
  const fromEnv = process.env.PDF_ENGINE_PATH;
  if (fromEnv) return fromEnv;
  const candidates = [
    join(__dirname, '..', '..', 'scripts', 'pdf-engine.js'), // dist/common → apps/instance/scripts
    join(process.cwd(), 'scripts', 'pdf-engine.js'),
  ];
  return candidates.find((p) => existsSync(p)) ?? candidates[0];
}
