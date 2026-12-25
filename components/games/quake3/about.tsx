import { DEMO_ITEM_URL } from './demo';

const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || '';
const REPO = 'https://github.com/volcmen/volcmen.github.io/tree/main';

const CONTROLS = [
  ['W A S D', 'Move'],
  ['Mouse', 'Look'],
  ['Space', 'Jump'],
  ['Left click', 'Fire'],
  ['Wheel', 'Next weapon'],
  ['Tab', 'Scores'],
  ['T', 'Chat'],
  ['Esc', 'Menu, release the mouse'],
];

export function Quake3About() {
  return (
    <div className="mt-10 w-full max-w-4xl space-y-4 text-sm text-muted-foreground">
      <section className="rounded-lg border border-border bg-card p-4">
        <h2 className="mb-2 font-semibold text-foreground">Controls</h2>
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {CONTROLS.map(([key, label]) => (
            <li key={label}>
              <kbd className="rounded border border-border bg-background px-1.5 py-0.5 text-xs font-semibold text-foreground">
                {key}
              </kbd>{' '}
              {label}
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-lg border border-border bg-card p-4">
        <h2 className="mb-2 font-semibold text-foreground">Multiplayer and privacy</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>A browser cannot scan your network for games, so share the link or the room code.</li>
          <li>
            Players on the same network usually connect directly. Some strict networks cannot
            connect at all, because there is no relay for game traffic.
          </li>
          <li>Players can see each other&apos;s IP address. Anyone with the room code can join.</li>
          <li>
            Room codes: hosting or joining sends encrypted connection details through public Nostr
            relays (nostr-01.yakihonne.com, nostrelay.circum.space, relay.masize.com,
            relay.nostrhub.fr and relay.primal.net), and asks the STUN servers stun.l.google.com and
            stun.cloudflare.com for your address. These services see your IP address.
          </li>
          <li>Single player contacts none of these services.</li>
          <li>
            The Quake III Arena demo is downloaded from archive.org only when you press its button.
            archive.org then sees your IP address.
          </li>
          <li>
            The first OpenArena download is about 52 MB. With your own Quake III Arena copy,
            pak0.pk3 to pak8.pk3 (about 506 MB) are read from this device and nothing is downloaded
            or uploaded. They are held in memory while you play, so this needs a computer with
            plenty of free memory.
          </li>
        </ul>
      </section>

      <p className="text-center text-xs">
        This is the{' '}
        <a className="underline" href="https://github.com/ioquake/ioq3">
          ioquake3
        </a>{' '}
        engine. The site includes{' '}
        <a className="underline" href="https://openarena.ws/">
          OpenArena
        </a>{' '}
        data. Quake III Arena and its demo are id Software&apos;s and are not hosted here: you bring
        your own files, or fetch the demo from the{' '}
        <a className="underline" href={DEMO_ITEM_URL} rel="noreferrer">
          Internet Archive
        </a>
        . Quake III Arena is a trademark of id Software. This page is not affiliated with or
        endorsed by id Software or the Internet Archive. The game code used with the demo is built
        from ioquake3 with{' '}
        <a className="underline" href={`${REPO}/engines/ioquake3/qvm-demo.patch`}>
          a small patch
        </a>
        . Engine:{' '}
        <a className="underline" href={`${BASE_PATH}/quake3/COPYING.txt`}>
          GPL-2.0-or-later
        </a>
        ,{' '}
        <a className="underline" href={`${REPO}/engines/ioquake3`}>
          build scripts and patch
        </a>
        ,{' '}
        <a className="underline" href={`${BASE_PATH}/quake3/source/ioquake3-2d3151f6.tar.xz`}>
          engine source
        </a>
        ,{' '}
        <a className="underline" href={`${BASE_PATH}/quake3/source/ioquake3-web-build.tar.xz`}>
          web build source
        </a>
        ,{' '}
        <a className="underline" href={`${BASE_PATH}/quake3/THIRD-PARTY.txt`}>
          third-party notices
        </a>
        . OpenArena data:{' '}
        <a className="underline" href={`${BASE_PATH}/quake3/data/NOTICE.txt`}>
          NOTICE
        </a>
        ,{' '}
        <a className="underline" href={`${BASE_PATH}/quake3/data/SOURCE.txt`}>
          SOURCE
        </a>
        ,{' '}
        <a className="underline" href={`${BASE_PATH}/quake3/data/CREDITS.txt`}>
          credits
        </a>
        ,{' '}
        <a className="underline" href={`${REPO}/engines/openarena-data`}>
          build scripts
        </a>
        .
      </p>
    </div>
  );
}
