/** What goes into the pack. Edit these lists, rebuild, then run the checks in README.md. */

/**
 * The first maps. Assets they share, and their arena entries, are in oa-base.pk3,
 * so changing this list changes that file and players download it again.
 */
export const BASE_MAPS = ['oa_dm1', 'aggressor', 'oa_dm7', 'oa_shine', 'ps37ctf2'] as const;

/** Later maps. Each pk3 is complete by itself, so adding one leaves the others alone. */
export const ADDED_MAPS = [
  'czest1tourney',
  'dm6ish',
  'slimefac',
  'oa_rpg3dm2',
  'oa_shouse',
  'ps9ctf',
  'oasago1',
  'czest3ctf',
] as const;

export const MAPS = [...BASE_MAPS, ...ADDED_MAPS];

/** Licence notices that upstream keeps next to a map's source. */
export const MAP_NOTICES = ['rpg3dm2source.txt'];

export const MODELS = ['sarge', 'grism', 'major', 'tony', 'liz', 'penguin'] as const;

/** Added to an arena whose own bot list names only characters that are not shipped. */
export const FALLBACK_BOTS = ['sarge', 'major', 'tony'];

/** Lowest load priority first, the order in which ioquake3 itself would rank them. */
export const PAKS = [
  'pak0',
  'pak1-maps',
  'pak2-players',
  'pak2-players-mature',
  'pak4-textures',
  'pak5-TA',
  'pak6-misc',
  'pak6-patch085',
  'pak6-patch088',
];

const DEBIAN = 'https://deb.debian.org/debian/pool/main/o';

export const INPUTS = {
  game: {
    file: 'openarena-0.8.8.zip',
    url: 'https://downloads.sourceforge.net/project/oarena/openarena-0.8.8.zip',
    sha256: '5a8faf7f5b51f351b0a1618c06b6b98a5f1a6758f1d39818de2c87df2a0bac4a',
  },
  code: {
    file: 'openarena_0.8.8+dfsg.orig.tar.xz',
    url: `${DEBIAN}/openarena/openarena_0.8.8+dfsg.orig.tar.xz`,
    sha256: '321c7811d78ffbec66dd7e2d61ce885d4199658c68a6b00c921d30a8cbef311e',
  },
  assets: {
    file: 'openarena-088-data_0.8.8.orig.tar.bz2',
    url: `${DEBIAN}/openarena-088-data/openarena-088-data_0.8.8.orig.tar.bz2`,
    sha256: '66db4a12ed575f4fee8eb2171acdd925c105e3b49570a12baf99968d13d302f0',
  },
};

/** Complete upstream asset sources, as packaged by Debian. Too large for a git repository. */
export const SOURCE_ARCHIVES = (
  [
    [
      'openarena-088-data',
      '0.8.8',
      '66db4a12ed575f4fee8eb2171acdd925c105e3b49570a12baf99968d13d302f0',
    ],
    [
      'openarena-085-data',
      '0.8.5split',
      '3e75fe284217c1c670c6232db5929a0dd02bef4df6e63276495b1cfa2a483c0b',
    ],
    [
      'openarena-data',
      '0.8.5split',
      '66c7bcf44022ce96331c15718e7145d5367aa23bff95e2fce7abfc844ae6e588',
    ],
    [
      'openarena-maps',
      '0.8.5split',
      'f9922a8e080e5f1de3e190deb355f50f8ca1700dcbe28aab88be07e6a45dea60',
    ],
    [
      'openarena-misc',
      '0.8.5split',
      'ba65afb212c6909e974b32d9f0b2696e33c579bf63e44e1d9320c7b183f00c6c',
    ],
    [
      'openarena-players',
      '0.8.5split',
      '7e443d7171414ae97514209e2512388d616dafbaadfdcf63204821491ffcb5c6',
    ],
    [
      'openarena-players-mature',
      '0.8.5split',
      '791a2cb1c906d2a62c116b4c423cdcb4261bd62ceee49e944ec5ff89bc4118a5',
    ],
    [
      'openarena-textures',
      '0.8.5split',
      '40229bb6852675e29684817af80b66a839c89b7062043ff3df5f3f420846bb0a',
    ],
  ] as const
).map(([name, version, sha256]) => {
  const file = `${name}_${version}.orig.tar.bz2`;
  return { file, sha256, url: `${DEBIAN}/${name}/${file}` };
});
