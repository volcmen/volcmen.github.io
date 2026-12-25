'use client';

import { type RefObject, useEffect, useRef, useState } from 'react';

import type { Quake3Engine, Quake3Event, Quake3Phase } from './engine';
import { describeError } from './messages';
import { RETAIL_NAMES, SITE_PAK_SHA256, SITE_PAKS } from './retail-paks';

export type Kind = 'single' | 'host' | 'join' | 'lan-host' | 'lan-join';

export interface StartRequest {
  kind: Kind;
  playerName: string;
  /** Local preview, browser files, or null for OpenArena. */
  retail: 'local' | File[] | null;
  map: string;
  gameType: number;
  bots: number;
  skill: number;
  /** Room code or link, or the pasted invitation code. */
  target: string;
}

export interface SessionState {
  request: StartRequest | null;
  phase: Quake3Phase;
  progress: { file: string; loadedBytes: number; totalBytes: number | null } | null;
  room: { code: string; link: string } | null;
  reply: string;
  friends: number;
  players: number | null;
  /** A problem that did not end the game. */
  warning: string;
  error: { message: string; detail: string } | null;
}

const IDLE: SessionState = {
  request: null,
  phase: 'idle',
  progress: null,
  room: null,
  reply: '',
  friends: 0,
  players: null,
  warning: '',
  error: null,
};

export function useQuake3Session(stageRef: RefObject<HTMLDivElement | null>) {
  const [state, setState] = useState<SessionState>(IDLE);
  const engineRef = useRef<Quake3Engine | null>(null);
  // Each start gets a number, so that nothing from an earlier game gets through.
  const runRef = useRef(0);
  const phaseRef = useRef<Quake3Phase>('idle');

  const release = () => {
    runRef.current++;
    phaseRef.current = 'idle';
    const engine = engineRef.current;
    engineRef.current = null;
    void engine?.dispose();
    if (document.fullscreenElement) void document.exitFullscreen();
  };

  const stop = (error: SessionState['error'] = null) => {
    release();
    setState({ ...IDLE, error });
  };

  useEffect(() => {
    // A page restored from the back/forward cache has no game left to show.
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      release();
      setState(IDLE);
    };
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('pageshow', onPageShow);
      release();
    };
  }, []);

  const start = async (request: StartRequest) => {
    release();
    const run = runRef.current;
    const current = () => run === runRef.current;
    const update = (patch: Partial<SessionState>) => {
      if (current()) setState(previous => ({ ...previous, ...patch }));
    };
    const report = (error: unknown) => {
      if (current() && (error as { code?: string }).code !== 'aborted') stop(describeError(error));
    };

    const onEvent = (event: Quake3Event) => {
      if (!current()) return;
      if (event.type === 'phase') {
        phaseRef.current = event.phase;
        update({ phase: event.phase });
        if (event.phase === 'playing') engineRef.current?.focus();
      } else if (event.type === 'progress') {
        const { file, loadedBytes, totalBytes } = event;
        update({ progress: { file, loadedBytes, totalBytes } });
      } else if (event.type === 'room') {
        update({ room: { code: event.code, link: event.link } });
      } else if (event.type === 'peers') {
        update({ friends: event.count });
      } else if (event.type === 'error') {
        // A failed game reports 'idle' first. Anything else is still running.
        if (phaseRef.current === 'idle') report(event.error);
        else update({ warning: event.error.message });
      } else if (event.type === 'ended') {
        stop({ message: 'The game ended.', detail: event.reason });
      }
    };

    setState({ ...IDLE, request });
    try {
      // The engine is only downloaded once somebody wants to play.
      const { createQuake3, dataPackFiles } = await import('./engine');
      const container = stageRef.current;
      if (!current() || !container) return;
      const { kind, map, retail, target } = request;
      const engine = createQuake3({
        container,
        onEvent,
        playerName: request.playerName,
        baseGame: retail ? 'baseq3' : 'baseoa',
      });
      engineRef.current = engine;
      const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
      const sitePaks = SITE_PAKS.map(name => ({
        name,
        source: `${basePath}/quake3/baseq3/${name}`,
        sha256: SITE_PAK_SHA256[name],
      }));
      const files =
        retail === 'local'
          ? RETAIL_NAMES.map(name => ({
              name,
              source: `${basePath}/quake3/baseq3/${name}`,
              ...(SITE_PAK_SHA256[name] ? { sha256: SITE_PAK_SHA256[name] } : {}),
            }))
          : retail
            ? [
                ...retail.map(file => ({ name: file.name.toLowerCase(), source: file })),
                ...sitePaks,
              ]
            : (wanted: string) => dataPackFiles({ maps: [wanted] });
      const match = {
        files,
        map,
        gameType: request.gameType,
        bots: request.bots,
        skill: request.skill,
      };

      if (kind === 'single') await engine.singlePlayer(match);
      else if (kind === 'host') await engine.host(match);
      else if (kind === 'lan-host') await engine.host({ ...match, signalling: null });
      else if (kind === 'join') await engine.join({ files, room: target });
      else {
        const { reply, joined } = await engine.joinWithInvite({ files, invite: target });
        update({ reply });
        await joined;
      }
    } catch (error) {
      report(error);
    }
  };

  const { request, phase } = state;
  const online = request !== null && request.kind !== 'single' && phase === 'playing';

  useEffect(() => {
    if (!online) return;
    const timer = setInterval(async () => {
      const run = runRef.current;
      const status = await engineRef.current?.serverStatus();
      if (status && run === runRef.current) {
        setState(previous => ({ ...previous, players: status.players.length }));
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [online]);

  return {
    ...state,
    start,
    leave: () => stop(),
    focus: () => engineRef.current?.focus(),
    restartView: () => {
      engineRef.current?.command('vid_restart');
      engineRef.current?.focus();
      setState(previous => ({ ...previous, warning: '' }));
    },
    createInvite: () => engineRef.current?.createInvite() ?? Promise.reject(new Error('No game')),
    acceptReply: (reply: string) =>
      engineRef.current?.acceptReply(reply) ?? Promise.reject(new Error('No game')),
  };
}

export type Session = ReturnType<typeof useQuake3Session>;
