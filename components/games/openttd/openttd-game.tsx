'use client';

import { LogOut, Maximize, Play } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';

const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || '';

const CONTROLS = [
  { keys: ['Left click'], label: 'Select, build' },
  { keys: ['Right drag'], label: 'Scroll the map' },
  { keys: ['Wheel'], label: 'Zoom' },
  { keys: ['Arrows'], label: 'Scroll the map' },
  { keys: ['F1'], label: 'Pause' },
  { keys: ['Delete'], label: 'Close all windows' },
  { keys: ['F3'], label: 'Save menu' },
  { keys: ['Shift', 'F7'], label: 'Build rail' },
];

const FINE_POINTER = '(any-pointer: fine)';
const isTouchOnly = () => !window.matchMedia(FINE_POINTER).matches;

function watchPointer(onChange: () => void) {
  const query = window.matchMedia(FINE_POINTER);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

export function OpenTtdGame() {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const [session, setSession] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const touchOnly = useSyncExternalStore(watchPointer, isTouchOnly, () => false);

  useEffect(() => {
    if (session === null) return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.source !== frameRef.current?.contentWindow) return;
      const { type, detail } = event.data as { type: string; detail: string };
      if (type === 'progress') setStatus(detail);
      if (type === 'running') {
        setRunning(true);
        frameRef.current?.focus();
      }
      if (type === 'error' || type === 'ended') {
        if (document.fullscreenElement) void document.exitFullscreen();
        setSession(null);
        setMessage(detail);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [session]);

  const start = () => {
    setMessage(null);
    setStatus('');
    setRunning(false);
    setSession(Date.now());
  };

  const leave = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    setSession(null);
    setMessage(null);
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void shellRef.current?.requestFullscreen();
    frameRef.current?.focus();
  };

  return (
    <div className="w-full max-w-5xl">
      <div
        ref={shellRef}
        className="relative aspect-[4/3] w-full overflow-hidden rounded-lg border border-border bg-black shadow-2xl focus-within:ring-2 focus-within:ring-ring"
      >
        {session !== null && (
          // Our own same-origin page needs scripts and storage, so a sandbox adds nothing.
          // eslint-disable-next-line react/iframe-missing-sandbox
          <iframe
            key={session}
            ref={frameRef}
            src={`${BASE_PATH}/openttd/index.html`}
            title="OpenTTD"
            allow="autoplay; fullscreen"
            className="block h-full w-full border-0"
          />
        )}

        {session !== null && !running && (
          <div
            role="status"
            className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-background/90 p-4 text-center"
          >
            <p>Loading OpenTTD...</p>
            <p className="text-xs text-muted-foreground">
              {status || 'About 35 MB on the first visit'}
            </p>
          </div>
        )}

        {session === null && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-background/80 p-4 text-center">
            {touchOnly ? (
              <p className="max-w-sm text-sm">
                OpenTTD needs a keyboard and a mouse. Open this page on a computer to play.
              </p>
            ) : (
              <>
                {message && (
                  <p role="alert" className="text-sm">
                    {message}
                  </p>
                )}
                <Button size="lg" onClick={start}>
                  <Play className="mr-2 size-4" /> Start Game
                </Button>
                <p className="text-xs text-muted-foreground">Single player only.</p>
              </>
            )}
          </div>
        )}
      </div>

      {session !== null && (
        <div className="mt-3 flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={toggleFullscreen}>
            <Maximize className="mr-2 size-4" /> Fullscreen
          </Button>
          <Button variant="outline" size="sm" onClick={leave}>
            <LogOut className="mr-2 size-4" /> Quit
          </Button>
        </div>
      )}

      <div className="mt-10 text-sm text-muted-foreground">
        <div className="rounded-2xl border border-border/60 bg-gradient-to-br from-background/70 via-background/40 to-background/70 px-5 py-6 shadow-[0_10px_50px_-20px_rgba(0,0,0,0.6)] backdrop-blur">
          <h2 className="mb-4 text-sm font-semibold tracking-[0.08em] text-foreground/80 uppercase">
            Controls
          </h2>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {CONTROLS.map(row => (
              <li key={row.keys.join('+')} className="flex items-center gap-1.5">
                {row.keys.map(key => (
                  <kbd
                    key={key}
                    className="inline-flex h-8 min-w-[2.1rem] items-center justify-center rounded-lg border border-border/70 bg-background/90 px-2 text-xs font-semibold shadow-sm ring-1 ring-border/30"
                  >
                    {key}
                  </kbd>
                ))}
                <span className="text-[12px] text-foreground/75">{row.label}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="mt-4 text-center text-xs text-foreground/65">
          Single player only, on your own or against computer opponents. Saved games stay in this
          browser, and the browser can delete them. There is no music in the web build.
        </p>
        <p className="mt-2 text-center text-xs text-foreground/65">
          <a className="underline" href="https://github.com/OpenTTD/OpenTTD/tree/16.0">
            OpenTTD 16.0
          </a>{' '}
          and OpenGFX 8.0:{' '}
          <a className="underline" href={`${BASE_PATH}/openttd/licences/OpenTTD-GPL-2.0.txt`}>
            GPL-2.0
          </a>
          . Sounds, CC BY-SA 3.0:{' '}
          <a className="underline" href={`${BASE_PATH}/openttd/licences/opensfx-1.0.3/license.txt`}>
            OpenSFX 1.0.3
          </a>
          . Our changes and build scripts:{' '}
          <a
            className="underline"
            href="https://github.com/volcmen/volcmen.github.io/tree/main/engines/openttd"
          >
            engines/openttd
          </a>
          .{' '}
          <a className="underline" href={`${BASE_PATH}/openttd/licences/THIRD-PARTY.txt`}>
            Third-party notices
          </a>
          ,{' '}
          <a
            className="underline"
            href="https://github.com/volcmen/volcmen.github.io/releases/tag/game-sources-v1"
          >
            source archives
          </a>
          .
        </p>
      </div>
    </div>
  );
}
