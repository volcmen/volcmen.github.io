import { describe, expect, test } from 'bun:test';

import { inviteFromHash, missingRetailFiles } from './options';
import { RETAIL_NAMES } from './retail-paks';
import { createRoomCode, formatRoomCode, parseRoomCode, roomLink } from './signalling';

describe('Quake III room codes and links', () => {
  test('new codes parse with or without formatting', () => {
    const codes = Array.from({ length: 50 }, createRoomCode);
    for (const code of codes) {
      expect(parseRoomCode(formatRoomCode(code))).toBe(code);
      expect(parseRoomCode(`  ${code.toLowerCase()} `)).toBe(code);
    }
    expect(new Set(codes).size).toBe(codes.length);
  });

  test('an invite link carries the code in the fragment', () => {
    const link = roomLink('ABCDEFGH23', 'https://example.test/games/quake3/#old');
    expect(link).toBe('https://example.test/games/quake3/#q3room=ABCDE-FGH23');
    expect(parseRoomCode(link)).toBe('ABCDEFGH23');
    expect(inviteFromHash(new URL(link).hash)).toBe('ABCDE-FGH23');
  });

  test('rejects anything else', () => {
    for (const input of [
      '',
      'ABCDE',
      'ABCDE-FGH2',
      'ABCDE-FGH20',
      'ABCDE-FGH23;quit',
      'x'.repeat(3000),
    ]) {
      expect(parseRoomCode(input)).toBeNull();
    }
    expect(inviteFromHash('#ABCDE-FGH23')).toBe('');
    expect(inviteFromHash('#q3room=nonsense')).toBe('');
  });

  test('lists the retail files that are missing', () => {
    expect(missingRetailFiles(['pak1.pk3'])).toEqual(
      RETAIL_NAMES.filter(name => name !== 'pak1.pk3'),
    );
    expect(missingRetailFiles(RETAIL_NAMES.map(name => name.toUpperCase()))).toEqual([]);
  });
});
