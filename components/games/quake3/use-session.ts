'use client';

import { type RefObject, useEffect, useRef, useState } from 'react';

import { demoFiles } from './demo';
import type { Quake3Engine, Quake3Event, Quake3Phase } from './engine';
import { describeError } from './messages';
import { PAK_SHA256, RETAIL_NAMES } from './retail-paks';

export type Kind = 'single' | 'host' | 'join' | 'lan-host' | 'lan-join';

// A room code and an invitation code are two ways into the same roles.
export const isHost = (kind?: Kind) => kind === 'host' || kind === 'lan-host';
export const isGuest = (kind?: Kind) => kind === 'join' || kind === 'lan-join';

export interface StartRequest {
  kind: Kind;
  playerName: string;
  /** The game data to play with. 'local' is the owner's preview server. */
  data:
    | { game: 'baseoa' }
    | { game: 'demoq3'; pak: Blob }
    | { game: 'baseq3'; files: File[] | 'local' };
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
      const { kind, map, data, target } = request;
      const engine = createQuake3({
        container,
        onEvent,
        playerName: request.playerName,
        baseGame: data.game,
      });
      engineRef.current = engine;
      const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
      const pak = (name: string, source: string | Blob) => ({
        name,
        source,
        sha256: PAK_SHA256[name],
      });
      const retail = (source: File[] | 'local') =>
        source === 'local'
          ? RETAIL_NAMES.map(name => pak(name, `${basePath}/quake3/baseq3/${name}`))
          : source.map(file => pak(file.name.toLowerCase(), file));
      const files =
        data.game === 'baseq3'
          ? retail(data.files)
          : data.game === 'demoq3'
            ? demoFiles(data.pak, basePath)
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
