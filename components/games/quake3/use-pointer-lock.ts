'use client';

import { type RefObject, useEffect, useState } from 'react';

/**
 * While the game holds the mouse, clicks never reach the page. Says when that is,
 * and lets F8 hand the keyboard from the game back to the page.
 */
export function usePointerLock(
  stageRef: RefObject<HTMLDivElement | null>,
  leaveRef: RefObject<HTMLButtonElement | null>,
  playing: boolean,
): boolean {
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    const game = stageRef.current?.querySelector('iframe')?.contentWindow;
    if (!playing || !game) return;
    const onChange = () => setLocked(Boolean(game.document.pointerLockElement));
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'F8') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      game.document.exitPointerLock();
      leaveRef.current?.focus();
    };
    game.document.addEventListener('pointerlockchange', onChange);
    game.addEventListener('keydown', onKey, true);
    return () => {
      game.document.removeEventListener('pointerlockchange', onChange);
      game.removeEventListener('keydown', onKey, true);
      setLocked(false);
    };
  }, [stageRef, leaveRef, playing]);

  return locked;
}
