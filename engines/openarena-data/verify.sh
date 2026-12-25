#!/bin/sh
# Loads every map with bots in a native ioquake3 and keeps the logs and screenshots.
# Run inside a Linux container that has xvfb and Mesa; see README.md.
# Usage: verify.sh <ioquake3-binary> <dir-containing-baseoa> <out-dir>
set -u
engine=$1 data=$2 out=$3
mkdir -p "$out"

run() { # name, then the commands that make up the test
  name=$1
  shift
  home="$out/home-$name"
  mkdir -p "$home/baseoa"
  printf '%s\n' "$@" "screenshotJPEG $name" "wait 10" "quit" >"$home/baseoa/test.cfg"
  LIBGL_ALWAYS_SOFTWARE=1 SDL_AUDIODRIVER=dummy timeout 400 \
    xvfb-run -a -s '-screen 0 800x600x24' "$engine" \
    +set fs_basepath "$data" +set fs_homepath "$home" +set com_homepath "$home" \
    +set com_basegame baseoa +set com_standalone 1 \
    +set team_model sarge +set team_headmodel sarge \
    +set vm_game 1 +set vm_cgame 1 +set vm_ui 1 \
    +set r_fullscreen 0 +set r_mode -1 +set r_customwidth 800 +set r_customheight 600 \
    +set s_initsound 1 +set com_maxfps 30 +set developer 1 +set logfile 2 \
    +exec test.cfg >"$out/$name.log" 2>&1
  status=$?
  cp "$home/baseoa/screenshots/$name.jpg" "$out/$name.jpg" 2>/dev/null
  echo "$name: exit $status, screenshot $([ -f "$out/$name.jpg" ] && echo yes || echo NO)"
}

match() { # name, map, game type, bot commands
  name=$1 map=$2 type=$3
  shift 3
  run "$name" "set g_gametype $type" "map $map" "wait 30" "$@" "wait 600"
}

run menu "wait 150"
match oa_dm1 oa_dm1 0 "addbot sarge 3" "addbot major 3" "addbot tony 3"
match aggressor aggressor 0 "addbot liz 3" "addbot penguin 3" "addbot grism 3"
match oa_dm7 oa_dm7 0 "addbot andriy 3" "addbot sarge 3" "addbot major 3"
match oa_shine oa_shine 0 "addbot tony 3" "addbot liz 3" "addbot penguin 3"
match ps37ctf2 ps37ctf2 4 "team red" "addbot sarge 3 red" "addbot major 3 red" \
  "addbot tony 3 blue" "addbot liz 3 blue" "addbot penguin 3 blue"

match czest1tourney czest1tourney 0 "addbot sarge 3" "addbot major 3" "addbot tony 3"
match dm6ish dm6ish 0 "addbot liz 3" "addbot penguin 3" "addbot grism 3"
match slimefac slimefac 0 "addbot sarge 3" "addbot major 3" "addbot tony 3"
match oa_rpg3dm2 oa_rpg3dm2 0 "addbot liz 3" "addbot penguin 3" "addbot grism 3"
match oa_shouse oa_shouse 0 "addbot sarge 3" "addbot major 3" "addbot tony 3"
for map in ps9ctf oasago1 czest3ctf; do
  match $map $map 4 "team red" "addbot sarge 3 red" "addbot major 3 red" \
    "addbot tony 3 blue" "addbot liz 3 blue" "addbot penguin 3 blue"
done

# Fire every weapon, use the team skins of the unrepresented model, and die once.
fire=""
for w in 1 2 3 4 5 6 7 8 9; do
  fire="$fire weapon $w; wait 30; +attack; wait 30; -attack; wait 5;"
done
run arsenal "set model grism" "set headmodel grism" "devmap oa_dm1" "wait 30" \
  "addbot sarge 3" "wait 60" "give all" "wait 10" "$fire" "kill" "wait 90" \
  "+attack" "wait 5" "-attack" "wait 30" "set cg_thirdPerson 1" "wait 30"

# Lines that report something the engine or game looked for and did not get.
grep -HiE "couldn't|could not|can't|cannot|not found|missing|no file|failed|unable|default(ed)? shader|^error|\*\*\*\*" \
  "$out"/*.log | sed "s|^$out/||" >"$out/problems.txt"
echo "$(wc -l <"$out/problems.txt") problem lines in $out/problems.txt"
