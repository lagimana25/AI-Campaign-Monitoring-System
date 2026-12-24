import { useEffect } from 'react';

let previousOverflow: string | null = null;

/** Mengunci scroll halaman saat overlay (modal/drawer) terbuka. */
export function useScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked) return;
    if (previousOverflow === null) previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      if (previousOverflow !== null) {
        document.body.style.overflow = previousOverflow;
        previousOverflow = null;
      }
    };
  }, [locked]);
}
