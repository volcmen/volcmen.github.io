import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { GAMES_CONFIG } from './games.config';

const root = resolve(import.meta.dir, '..');

describe('games config', () => {
  test('ids are unique', () => {
    expect(new Set(GAMES_CONFIG.map(game => game.id)).size).toBe(GAMES_CONFIG.length);
  });

  const internal = GAMES_CONFIG.filter(game => game.href.startsWith('/'));

  test.each(internal.map(game => [game.id, game] as const))(
    '%s has a page and an image',
    (_, game) => {
      expect(existsSync(resolve(root, `app${game.href}/page.tsx`))).toBe(true);
      expect(existsSync(resolve(root, `public/assets/images/games/${game.id}/image.png`))).toBe(
        true,
      );
    },
  );
});
