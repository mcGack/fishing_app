import { useEffect, useRef } from 'react';

// Znacznik ostatniej aktywności współdzielony między kartami (sam timestamp – nic wrażliwego).
// Dzięki temu aktywność w jednej karcie podtrzymuje sesję we wszystkich.
const STORAGE_KEY = 'last_activity';
const CHECK_EVERY_MS = 15_000;
const WRITE_THROTTLE_MS = 5_000;
const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'wheel'];

/**
 * Wywołuje onIdle(), gdy użytkownik nie wykonał żadnej akcji przez timeoutMs.
 * Sprawdzanie po timestampie (a nie samym setTimeout) działa też po uśpieniu laptopa
 * i w tle karty, gdzie przeglądarka spowalnia timery.
 */
export default function useIdleLogout({ enabled, timeoutMs, onIdle }) {
  const onIdleRef = useRef(onIdle);
  onIdleRef.current = onIdle;

  useEffect(() => {
    if (!enabled || !timeoutMs) return undefined;

    let last = Date.now();
    let lastWrite = 0;
    let fired = false;

    const readShared = () => {
      try { return Number(localStorage.getItem(STORAGE_KEY)) || 0; } catch { return 0; }
    };
    const touch = () => {
      const now = Date.now();
      last = now;
      if (now - lastWrite < WRITE_THROTTLE_MS) return;
      lastWrite = now;
      try { localStorage.setItem(STORAGE_KEY, String(now)); } catch { /* ignoruj */ }
    };
    const check = () => {
      if (fired) return;
      if (Date.now() - Math.max(last, readShared()) >= timeoutMs) {
        fired = true;
        try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignoruj */ }
        onIdleRef.current();
      }
    };
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };

    touch();
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(check, CHECK_EVERY_MS);

    return () => {
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, touch));
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [enabled, timeoutMs]);
}
