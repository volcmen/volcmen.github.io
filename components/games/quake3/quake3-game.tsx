'use client';

import { LogOut, Maximize, RotateCcw } from 'lucide-react';
import { useRef } from 'react';

import { Button } from '@/components/ui/button';

import { CopyButton } from './fields';
import { LanHost } from './lan-host';
import { Loading } from './loading';
import { Lobby } from './lobby';
import { usePointerLock } from './use-pointer-lock';
import { useQuake3Session } from './use-session';
import { useTouchOnly } from './use-touch-only';

export function Quake3Game() {
  const shellRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const session = useQuake3Session(stageRef);
  const touchOnly = useTouchOnly();
  const { request, phase, room, error, warning, friends, players } = session;
  const playing = phase === 'playing';
  const leaveRef = useRef<HTMLButtonElement>(null);
  const locked = usePointerLock(stageRef, leaveRef, playing);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void shellRef.current?.requestFullscreen();
    session.focus();
  };

  if (touchOnly) {
    return (
      <p
        role="status"
        className="w-full max-w-md rounded-lg border border-border bg-card p-6 text-center"
      >
        Quake III needs a keyboard and a mouse. Open this page on a computer to play.
      </p>
    );
  }

  return (
    <div className="w-full max-w-4xl">
      {error && (
        <div role="alert" className="mb-4 rounded-lg border border-destructive p-4 text-sm">
          <p className="font-semibold">{error.message}</p>
          {error.detail && <p className="mt-1 text-muted-foreground">Details: {error.detail}</p>}
        </div>
      )}

      {/* Stays mounted, so picked files and settings survive a game. */}
      <div hidden={request !== null}>
        <Lobby onStart={next => void session.start(next)} />
      </div>

      {warning && (
        <div
          role="alert"
          className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive p-3 text-sm"
        >
          <span>
            There is a problem with the picture: {warning.replace(' Leave and start again.', '')}{' '}
            The match is still running. Restart the view; if it stays black, leave and start again.
          </span>
          <Button variant="outline" size="sm" onClick={session.restartView}>
            <RotateCcw className="size-4" aria-hidden /> Restart view
          </Button>
        </div>
      )}

      {/* Always rendered: the engine adds its frame to the stage. */}
      <div
        ref={shellRef}
        className={`relative aspect-[4/3] w-full overflow-hidden rounded-lg border border-border bg-black shadow-2xl focus-within:ring-2 focus-within:ring-ring sm:aspect-video ${request ? '' : 'hidden'}`}
      >
        <div ref={stageRef} className="h-full w-full" />
        {request && !playing && <Loading session={session} />}
        {locked && (
          <p className="pointer-events-none absolute top-2 left-1/2 z-10 -translate-x-1/2 rounded bg-background/80 px-3 py-1 text-xs whitespace-nowrap">
            Press Esc to release the mouse
          </p>
        )}
      </div>

      {request && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            {room && request.kind === 'host' && (
              <>
                <span role="status">
                  Room code <code className="font-mono font-bold">{room.code}</code>
                </span>
                <CopyButton text={room.link} label="Copy invite link" />
              </>
            )}
            {playing && request.kind !== 'single' && (
              <span role="status">
                {players === null ? 'Counting players...' : `Players in the match: ${players}`}
                {request.kind !== 'join' && `, friends connected: ${friends}`}
              </span>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={toggleFullscreen}>
              <Maximize className="size-4" aria-hidden /> Fullscreen
            </Button>
            <Button ref={leaveRef} variant="outline" size="sm" onClick={session.leave}>
              <LogOut className="size-4" aria-hidden /> Leave
            </Button>
          </div>
        </div>
      )}

      {request && playing && (
        <p className="mt-2 text-xs text-muted-foreground">
          Click the picture to capture the mouse. While it is captured the page cannot be clicked:
          press Esc to release it. F8 moves the keyboard to the Leave button.
          {request.kind !== 'single' &&
            request.kind !== 'join' &&
            ' Keep this tab open: your browser runs the match for everyone.'}
        </p>
      )}

      {request?.kind === 'lan-host' && playing && <LanHost session={session} />}
    </div>
  );
}
