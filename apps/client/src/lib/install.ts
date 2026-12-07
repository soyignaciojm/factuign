import { useEffect, useState } from 'react';

/**
 * Instalación de la app. Android/Chrome avisa con «beforeinstallprompt» nada más cargar (antes de que exista ninguna
 * pantalla), así que se guarda aquí y cualquier pantalla puede ofrecer el botón «Instalar» cuando quiera.
 */
let deferred: any = null;
let installed = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());

export function watchInstall() {
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; emit(); });
  window.addEventListener('appinstalled', () => { deferred = null; installed = true; emit(); });
}

export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true;
export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isAndroid = () => /android/i.test(navigator.userAgent);
/** En iPhone solo Safari puede añadir la app a la pantalla de inicio de forma fiable. */
export const isIosSafari = () => isIos() && !/crios|fxios|edgios|opios|instagram|fban|fbav|line\//i.test(navigator.userAgent);

/** Qué hay que enseñarle a esta persona para instalar la app. */
export type InstallWay = 'installed' | 'button' | 'ios-safari' | 'ios-other' | 'android-menu' | 'desktop';
export function installWay(): InstallWay {
  if (installed || isStandalone()) return 'installed';
  if (deferred) return 'button';
  if (isIos()) return isIosSafari() ? 'ios-safari' : 'ios-other';
  return isAndroid() ? 'android-menu' : 'desktop';
}

export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  const e = deferred; deferred = null;
  e.prompt();
  const choice = await e.userChoice.catch(() => null);
  emit();
  return choice?.outcome === 'accepted';
}

export function useInstall() {
  const [way, setWay] = useState<InstallWay>(installWay());
  useEffect(() => {
    const l = () => setWay(installWay());
    listeners.add(l); l();
    return () => { listeners.delete(l); };
  }, []);
  return { way, install: promptInstall };
}
