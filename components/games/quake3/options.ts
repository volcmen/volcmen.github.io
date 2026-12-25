// Choices offered by the page, and checks that do not need the engine.

import { USER_PAKS } from './retail-paks';
import { formatRoomCode, parseRoomCode } from './signalling';

export interface MapChoice {
  id: string;
  title: string;
  ctf?: boolean;
}

export const FREE_MAPS: MapChoice[] = [
  { id: 'oa_dm1', title: 'oa_dm1' },
  { id: 'aggressor', title: 'Aggressor' },
  { id: 'oa_dm7', title: 'oa_dm7' },
  { id: 'oa_shine', title: 'Shine' },
  { id: 'ps37ctf2', title: 'ps37ctf2, capture the flag', ctf: true },
];

export const RETAIL_MAPS: MapChoice[] = [
  { id: 'q3dm1', title: 'Arena Gate (q3dm1)' },
  { id: 'q3dm6', title: 'The Camping Grounds (q3dm6)' },
  { id: 'q3dm17', title: 'The Longest Yard (q3dm17)' },
  { id: 'q3tourney2', title: 'The Proving Grounds (q3tourney2)' },
  { id: 'q3ctf1', title: 'Dueling Keeps, capture the flag (q3ctf1)', ctf: true },
];

export const SKILLS = ['Very easy', 'Easy', 'Medium', 'Hard', 'Nightmare'];

export const missingRetailFiles = (names: string[]) => {
  const have = new Set(names.map(name => name.toLowerCase()));
  return USER_PAKS.filter(name => !have.has(name));
};

/** The formatted room code of an invite link's fragment, or an empty string. */
export function inviteFromHash(hash: string): string {
  if (!hash.includes('q3room=')) return '';
  const code = parseRoomCode(hash);
  return code ? formatRoomCode(code) : '';
}
