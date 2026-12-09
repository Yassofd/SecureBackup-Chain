import { useEffect, useRef, useState, useCallback } from 'react';

const KEY = 'sbc-auto-refresh';
const EVT = 'sbc-auto-refresh-change';
export const REFRESH_INTERVAL_MS = 30_000;

/** Préférence « Actualisation automatique » (activée par défaut), partagée entre onglets et pages. */
export function getAutoRefresh() {
  return localStorage.getItem(KEY) !== 'off';
}

export function setAutoRefresh(enabled) {
  localStorage.setItem(KEY, enabled ? 'on' : 'off');
  window.dispatchEvent(new Event(EVT));
}

export function useAutoRefreshSetting() {
  const [enabled, setEnabled] = useState(getAutoRefresh);
  useEffect(() => {
    const sync = () => setEnabled(getAutoRefresh());
    window.addEventListener(EVT, sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener(EVT, sync); window.removeEventListener('storage', sync); };
  }, []);
  const update = useCallback((v) => { setAutoRefresh(v); setEnabled(v); }, []);
  return [enabled, update];
}

/**
 * Appelle `fn` toutes les 30 s tant que l'actualisation automatique est active.
 * Suspendu quand l'onglet est masqué ; un rafraîchissement immédiat a lieu au retour.
 */
export function useAutoRefresh(fn, interval = REFRESH_INTERVAL_MS) {
  const [enabled] = useAutoRefreshSetting();
  const ref = useRef(fn);
  ref.current = fn;

  useEffect(() => {
    if (!enabled) return undefined;
    const tick = () => { if (!document.hidden) ref.current(); };
    const iv = setInterval(tick, interval);
    const onVisible = () => { if (!document.hidden) ref.current(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', onVisible); };
  }, [enabled, interval]);
}
