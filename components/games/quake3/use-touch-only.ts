'use client';

import { useSyncExternalStore } from 'react';

const FINE_POINTER = '(any-pointer: fine)';

function watchPointer(onChange: () => void) {
  const query = window.matchMedia(FINE_POINTER);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

export function useTouchOnly(): boolean {
  return useSyncExternalStore(
    watchPointer,
    () => !window.matchMedia(FINE_POINTER).matches,
    () => false,
  );
}
