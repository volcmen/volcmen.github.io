// Choices offered by the page, and checks that do not need the engine.

import { RETAIL_NAMES } from './retail-paks';
import { formatRoomCode, parseRoomCode } from './signalling';

export interface MapChoice {
  id: string;
  title: string;
  ctf?: boolean;
  /** A small arena, best for two or three. */
  duel?: boolean;
}

// Titles from the arena files. `duel` marks the arenas listed for tourney play.
export const FREE_MAPS: MapChoice[] = [
  { id: 'oa_dm1', title: 'Think Twice Or Die (oa_dm1)' },
  { id: 'oa_shine', title: 'Shine In The Atmosphere (oa_shine)' },
  { id: 'czest1tourney', title: 'The Space Spire (czest1tourney)' },
  { id: 'aggressor', title: 'Aggressive Tendencies (aggressor)', duel: true },
  { id: 'oa_dm7', title: 'Outer Cistern (oa_dm7)', duel: true },
  { id: 'dm6ish', title: 'Darkest Hour (dm6ish)', duel: true },
  { id: 'slimefac', title: 'Slime Facility (slimefac)', duel: true },
  { id: 'oa_rpg3dm2', title: 'Trial By Error (oa_rpg3dm2)', duel: true },
  { id: 'oa_shouse', title: 'Strange House (oa_shouse)', duel: true },
  { id: 'ps37ctf2', title: 'Obey 37 2.0 (ps37ctf2)', ctf: true },
  { id: 'ps9ctf', title: 'Obey 9 (ps9ctf)', ctf: true },
  { id: 'oasago1', title: "Sago's Inner Castle (oasago1)", ctf: true },
  { id: 'czest3ctf', title: 'Holy Wars (czest3ctf)', ctf: true },
];

export const DEMO_MAPS: MapChoice[] = [
  { id: 'q3dm1', title: 'Arena Gate (q3dm1)' },
  { id: 'q3dm7', title: 'Temple of Retribution (q3dm7)' },
  { id: 'q3dm17', title: 'The Longest Yard (q3dm17)' },
  { id: 'q3tourney2', title: 'The Proving Grounds (q3tourney2)', duel: true },
];

export const RETAIL_MAPS: MapChoice[] = [
  { id: 'q3dm1', title: 'Arena Gate (q3dm1)' },
  { id: 'q3dm6', title: 'The Camping Grounds (q3dm6)' },
  { id: 'q3dm17', title: 'The Longest Yard (q3dm17)' },
  { id: 'q3tourney2', title: 'The Proving Grounds (q3tourney2)', duel: true },
  { id: 'q3ctf1', title: 'Dueling Keeps (q3ctf1)', ctf: true },
];

/** The maps under a heading for each kind of game, without empty headings. */
export function groupMaps(maps: MapChoice[]): [label: string, maps: MapChoice[]][] {
  const groups: [string, MapChoice[]][] = [
    ['Free for all', maps.filter(map => !map.ctf && !map.duel)],
    ['Small, for duels', maps.filter(map => map.duel)],
    ['Capture the flag', maps.filter(map => map.ctf)],
  ];
  return groups.filter(([, members]) => members.length);
}

export const SKILLS = ['Very easy', 'Easy', 'Medium', 'Hard', 'Nightmare'];

export const missingRetailFiles = (names: string[]) => {
  const have = new Set(names.map(name => name.toLowerCase()));
  return RETAIL_NAMES.filter(name => !have.has(name));
};

/** The formatted room code of an invite link's fragment, or an empty string. */
export function inviteFromHash(hash: string): string {
  if (!hash.includes('q3room=')) return '';
  const code = parseRoomCode(hash);
  return code ? formatRoomCode(code) : '';
}
