import type { Quake3ErrorCode } from './engine';

/** What the player can do about each engine failure. */
export const ERROR_MESSAGES: Record<Quake3ErrorCode, string> = {
  'invalid-room-code':
    'That is not a room code or invite link. A code looks like ABCDE-FGH23, so ask the host to send it again.',
  'room-not-found':
    'No host answered. Check the code, ask the host to keep the game open, and try again. If it still fails, use the copy and paste method under "Play without internet".',
  data: 'The game files could not be used. Check your connection and try again. With your own files, pick your baseq3 folder again.',
  download:
    'A game file could not be downloaded. Check that the site still opens and that your disk has free space, then try again.',
  connect:
    'Could not connect to the other player. Ask the host to keep the game open and try again. Some strict networks block direct connections, so try a different network.',
  engine:
    'The game engine stopped. Reload the page and try again. Close other tabs to free memory, and use an up to date browser.',
  aborted: 'Cancelled. Start again whenever you are ready.',
};

/** A plain sentence, plus the engine's own detail when it adds something. */
export function describeError(error: unknown): { message: string; detail: string } {
  const { code, message: detail } = error as { code?: string; message?: string };
  // The host's data differs from ours. Say which to pick instead.
  if (detail?.startsWith('The host is playing with Quake III Arena data')) {
    return {
      message:
        'The host plays with their own Quake III Arena files, and everyone needs their own copy. Choose "My own Quake III Arena files", pick your baseq3 folder and join again.',
      detail: '',
    };
  }
  if (detail?.startsWith('The host is playing with OpenArena data')) {
    return {
      message: 'The host plays with the free data. Choose "OpenArena" and join again.',
      detail: '',
    };
  }
  if (detail?.startsWith('The host is playing with Quake III demo data')) {
    return {
      message:
        'The host plays with the Quake III demo. Choose "Quake III Arena demo", get it and join again.',
      detail: '',
    };
  }
  const message =
    code && code in ERROR_MESSAGES
      ? ERROR_MESSAGES[code as Quake3ErrorCode]
      : 'The game could not start. Reload the page and try again.';
  return { message, detail: detail ?? '' };
}
