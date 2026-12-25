import { SOURCE_ARCHIVES } from './config';

export const NOTICE = `Game data in this directory: a subset of OpenArena 0.8.8
=======================================================

Copyright (C) 2005-2012 the OpenArena Team and contributors (see CREDITS.txt),
and, for the game code, (C) 1999-2005 id Software, Inc. and others.
Project: https://openarena.ws/

This program is free software; you can redistribute it and/or modify it under
the terms of the GNU General Public License as published by the Free Software
Foundation; either version 2 of the License, or (at your option) any later
version. It is distributed in the hope that it will be useful, but WITHOUT ANY
WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR
A PARTICULAR PURPOSE. The full licence is in COPYING.txt.

This is NOT the original OpenArena distribution and not endorsed by it. Changes
made on 2026-12-24:
 - only the files needed for a few maps and player models are kept;
 - they are regrouped into oa-base.pk3 and one pk3 per map;
 - scripts/arenas.txt and scripts/bots.txt are rewritten to list only the maps
   and characters that are included.
No image, sound, model, map or game code file has been altered.

No data from Quake III Arena is included. "Quake" is a trademark of its owner.
`;

/** Appended to NOTICE.txt only, so that the copy inside oa-base.pk3 stays as it was. */
export const ADDED_NOTICE = `
Maps added on 2026-12-25, one pk3 each with its own scripts/<map>.arena, whose
bot list is limited to the characters included here:

  czest1tourney  The Space Spire            Adam "Czestmyr" Vojtech
  dm6ish         Darkest Hour               Wouter "Aardappel" van Oortmerssen,
                                            Maik "SavageX" Merten, leileilol
  slimefac       Slime Facility             cosmo
  oa_rpg3dm2     Trial By Error             Robert P. Gove Jr "R.P.G."
  oa_shouse      Strange House              Jonathan "Amphetamine" Garrod
  ps9ctf         Obey 9                     PsiScythe
  oasago1        Sago's Inner Castle        Poul "sago007" Sander
  czest3ctf      Holy Wars                  Adam "Czestmyr" Vojtech
`;

export const ARENA_HEADER = `// Rewritten on 2026-12-25 from OpenArena 0.8.8: bot list limited to the
// characters in this pack. GPLv2, see NOTICE.txt.
`;

export const SOURCE = `Corresponding source
====================

Included next to this file:
 - source/openarena-code-0.8.8.tar.xz: source of the engine and of the game
   code compiled into vm/*.qvm (unmodified Debian "orig" archive).
 - source/openarena-maps-source.zip: the .map and .ent sources of the included
   maps (unmodified, from OpenArena asset revision 947).
 - source/openarena-data-build.zip: the script that made these pk3 files.

Textures, models, sounds and scripts are shipped as released. Where OpenArena
keeps separate working files (layered images, Blender models), they are in the
archives below, packaged unmodified by Debian, and upstream in
https://openarena.ws/svn/source/assets/ (revision 947 is release 0.8.8).

${SOURCE_ARCHIVES.map(({ url, sha256 }) => `${url}\n  sha256 ${sha256}`).join('\n')}
`;
