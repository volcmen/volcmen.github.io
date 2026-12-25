// Network cvars the page forces on the command line, by who runs the engine.
// Single player needs none: nothing crosses a network.

type Cvars = [name: string, value: string][];

type Role = 'guest' | 'hostClient' | 'server';

const CVARS: Record<Role, Cvars> = {
  guest: [
    // The engine only treats LAN addresses as fast, and a peer's 198.18.x one is
    // not, so it would send 30 packets a second.
    ['cl_maxpackets', '125'],
    // Ask for a snapshot on every server frame, not the default 20 a second.
    ['snaps', '40'],
  ],
  // The host plays at the same snapshot rate as the guests.
  hostClient: [['snaps', '40']],
  server: [
    // A joining client sends nothing while it loads, which takes long on slow machines.
    ['sv_timeout', '90'],
    // Twice the default, so players and hits are up to 25 ms fresher.
    ['sv_fps', '40'],
    // Peers are not LAN addresses, so a client's low default rate would hold
    // snapshots back.
    ['sv_minRate', '100000'],
  ],
};

export function netCvars(role: Role, baseGame: string): Cvars {
  // OpenArena has lag compensation for instant weapons but ships it switched off.
  return role === 'server' && baseGame === 'baseoa'
    ? [...CVARS.server, ['g_delagHitscan', '1']]
    : CVARS[role];
}
