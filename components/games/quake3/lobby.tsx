'use client';

import { Play, Server, Users } from 'lucide-react';
import { type FormEvent, useEffect, useState, useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';

import { FIELD, Labelled, PANEL } from './fields';
import { type DataChoice, GameData } from './game-data';
import {
  DEMO_MAPS,
  FREE_MAPS,
  groupMaps,
  inviteFromHash,
  type MapChoice,
  missingRetailFiles,
  RETAIL_MAPS,
  SKILLS,
} from './options';
import { resetSettings } from './settings';
import type { Kind, StartRequest } from './use-session';

const CTF = 4;

function watchHash(onChange: () => void) {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

function MapField({
  maps,
  value,
  disabled,
  onChange,
}: {
  maps: MapChoice[];
  value: string;
  disabled?: boolean;
  onChange: (id: string) => void;
}) {
  const groups = groupMaps(maps);
  const options = (members: MapChoice[]) =>
    members.map(map => (
      <option key={map.id} value={map.id}>
        {map.title}
      </option>
    ));
  return (
    <Labelled label="Map">
      <select
        className={FIELD}
        value={value}
        disabled={disabled}
        onChange={event => onChange(event.target.value)}
      >
        {groups.length > 1
          ? groups.map(([label, members]) => (
              <optgroup key={label} label={label}>
                {options(members)}
              </optgroup>
            ))
          : options(maps)}
      </select>
    </Labelled>
  );
}

function CountField({
  label,
  value,
  from,
  to,
  onChange,
}: {
  label: string;
  value: number;
  from: number;
  to: number;
  onChange: (value: number) => void;
}) {
  return (
    <Labelled label={label}>
      <select
        className={FIELD}
        value={value}
        onChange={event => onChange(Number(event.target.value))}
      >
        {Array.from({ length: to - from + 1 }, (_, i) => from + i).map(count => (
          <option key={count} value={count}>
            {count}
          </option>
        ))}
      </select>
    </Labelled>
  );
}

function SkillField({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return (
    <Labelled label="Bot skill">
      <select
        className={FIELD}
        value={value}
        onChange={event => onChange(Number(event.target.value))}
      >
        {SKILLS.map((skill, i) => (
          <option key={skill} value={i + 1}>
            {skill}
          </option>
        ))}
      </select>
    </Labelled>
  );
}

export function Lobby({ onStart }: { onStart: (request: StartRequest) => void }) {
  const invite = useSyncExternalStore(
    watchHash,
    () => inviteFromHash(window.location.hash),
    () => '',
  );
  const [name, setName] = useState('Player');
  const [local, setLocal] = useState<boolean | null>(null);
  const [choice, setChoice] = useState<DataChoice>('free');
  const [files, setFiles] = useState<File[]>([]);
  const [demo, setDemo] = useState<File | null>(null);
  const [skill, setSkill] = useState(2);
  const [soloMap, setSoloMap] = useState('');
  const [soloBots, setSoloBots] = useState(3);
  const [hostMap, setHostMap] = useState('');
  const [hostMode, setHostMode] = useState(0);
  const [hostBots, setHostBots] = useState(2);
  const [teamSize, setTeamSize] = useState(2);
  const [typed, setTyped] = useState<string | null>(null);
  const [pasted, setPasted] = useState('');
  const [inviteError, setInviteError] = useState('');
  const [resetNote, setResetNote] = useState('');

  useEffect(() => {
    const check = async () => {
      if (location.hostname !== '127.0.0.1') return false;
      const response = await fetch('/quake3/baseq3/pak0.pk3', { method: 'HEAD' });
      return response.ok;
    };
    void check().then(setLocal, () => setLocal(false));
  }, []);

  const maps = local ? RETAIL_MAPS : { free: FREE_MAPS, demo: DEMO_MAPS, own: RETAIL_MAPS }[choice];
  const find = (id: string) => maps.find(map => map.id === id);
  const solo = find(soloMap) ?? (maps[0] as MapChoice);
  const ctfMaps = maps.filter(map => map.ctf);
  // The demo has no capture the flag.
  const mode = ctfMaps.length ? hostMode : 0;
  const hostMaps = mode === CTF ? ctfMaps : maps.filter(map => !map.ctf);
  const hosted = hostMaps.find(map => map.id === hostMap) ?? (hostMaps[0] as MapChoice);
  const incomplete =
    choice === 'own' && missingRetailFiles(files.map(file => file.name)).length > 0;
  const needed =
    choice === 'demo' && !demo
      ? 'Get the demo and accept its licence, or switch to OpenArena.'
      : incomplete
        ? 'Select pak0.pk3 to pak8.pk3, or switch to OpenArena.'
        : '';
  const blocked = local === null || (!local && needed !== '');
  // The files section opens when a picked set is not whole. Only the player
  // closes it, so that completing a set does not take the focus away.
  const [filesOpen, setFilesOpen] = useState(false);
  const partial = incomplete && files.length > 0;
  const [wasPartial, setWasPartial] = useState(false);
  if (partial !== wasPartial) {
    setWasPartial(partial);
    if (partial) setFilesOpen(true);
  }

  const data = (): StartRequest['data'] => {
    if (local) return { game: 'baseq3', files: 'local' };
    if (choice === 'own') return { game: 'baseq3', files };
    return choice === 'demo' && demo ? { game: 'demoq3', pak: demo } : { game: 'baseoa' };
  };

  const request = (kind: Kind, patch: Partial<StartRequest> = {}) =>
    onStart({
      kind,
      playerName: name,
      data: data(),
      map: solo.id,
      gameType: solo.ctf ? CTF : 0,
      bots: soloBots,
      skill,
      target: '',
      ...patch,
    });

  // In team games the engine fills each team to this size plus one.
  const hostSettings = {
    map: hosted.id,
    gameType: mode,
    bots: mode === CTF ? teamSize - 1 : hostBots,
  };

  const join = (event: FormEvent) => {
    event.preventDefault();
    request('join', { target: typed ?? invite });
  };

  const answer = (event: FormEvent) => {
    event.preventDefault();
    if (/^\s*Q3O1\./.test(pasted)) request('lan-join', { target: pasted });
    else {
      setInviteError(
        'That is not an invitation code. Copy the whole code from the host. It starts with Q3O1.',
      );
    }
  };

  const joinCard = (
    <form onSubmit={join} className={`${PANEL} flex flex-col gap-3`}>
      <h2 className="font-semibold">{invite ? 'You are invited to a match' : 'Join a match'}</h2>
      <Labelled label="Room code or invite link">
        <input
          className={FIELD}
          value={typed ?? invite}
          required
          autoComplete="off"
          spellCheck={false}
          placeholder="ABCDE-FGH23"
          onChange={event => setTyped(event.target.value)}
        />
      </Labelled>
      <Button type="submit" variant={invite ? 'default' : 'outline'} disabled={blocked}>
        <Users className="size-4" aria-hidden /> Join
      </Button>
      <p className="text-xs text-muted-foreground">
        {(!local && needed) || 'The host and players must use the same game data.'}
      </p>
    </form>
  );

  return (
    <div className="flex flex-col gap-4">
      <Labelled label="Your name">
        <input
          className={`${FIELD} sm:max-w-xs`}
          value={name}
          maxLength={31}
          onChange={event => setName(event.target.value)}
        />
      </Labelled>
      {local === false && (
        <details
          className={PANEL}
          open={filesOpen}
          onToggle={event => setFilesOpen(event.currentTarget.open)}
        >
          <summary className="cursor-pointer text-sm">
            {choice === 'free' && 'Game data: OpenArena · No files needed (change)'}
            {choice === 'demo' &&
              (demo ? 'Game data: Quake III demo' : 'Game data: demo not ready')}
            {choice === 'own' &&
              (incomplete ? 'Quake III Arena files: some are missing' : 'Game data: your files')}
          </summary>
          <GameData
            choice={choice}
            files={files}
            onChoice={setChoice}
            onFiles={setFiles}
            onDemo={setDemo}
          />
        </details>
      )}
      {invite && joinCard}
      <div className={`grid gap-4 ${invite ? 'md:grid-cols-2' : 'md:grid-cols-3'}`}>
        <section className={`${PANEL} flex flex-col gap-3`} aria-labelledby="q3-solo">
          <h2 id="q3-solo" className="font-semibold">
            Single player
          </h2>
          <MapField maps={maps} value={solo.id} onChange={setSoloMap} />
          <CountField label="Bots" value={soloBots} from={0} to={7} onChange={setSoloBots} />
          <SkillField value={skill} onChange={setSkill} />
          <Button className="mt-auto" disabled={blocked} onClick={() => request('single')}>
            <Play className="size-4" aria-hidden /> Play now
          </Button>
        </section>
        <section className={`${PANEL} flex flex-col gap-3`} aria-labelledby="q3-host">
          <h2 id="q3-host" className="font-semibold">
            Host a match
          </h2>
          <Labelled label="Mode">
            <select
              className={FIELD}
              value={mode}
              onChange={event => setHostMode(Number(event.target.value))}
            >
              <option value={0}>Free for all</option>
              {ctfMaps.length > 0 && <option value={CTF}>Capture the flag</option>}
            </select>
          </Labelled>
          <MapField maps={hostMaps} value={hosted.id} onChange={setHostMap} />
          {mode === CTF ? (
            <CountField
              label="Team size (bots fill empty places)"
              value={teamSize}
              from={1}
              to={4}
              onChange={setTeamSize}
            />
          ) : (
            <CountField label="Bots" value={hostBots} from={0} to={7} onChange={setHostBots} />
          )}
          <Button
            variant="outline"
            className="mt-auto"
            disabled={blocked}
            onClick={() => request('host', hostSettings)}
          >
            <Server className="size-4" aria-hidden /> Host match
          </Button>
        </section>
        {!invite && joinCard}
      </div>

      <details className={PANEL}>
        <summary className="cursor-pointer rounded font-semibold focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
          Play without internet (LAN fallback)
        </summary>
        <p className="mt-3 text-sm text-muted-foreground">
          Instead of a room code, the two of you copy a code to each other. No room relay is used,
          so this also helps when a code does not work. You still need this page and the game files,
          which your browser may have to download from this site. If you are online, the two STUN
          services named below are still contacted.
        </p>
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-2 text-sm">
            <h3 className="font-semibold">Host</h3>
            <ol className="list-decimal space-y-1 pl-5">
              <li>Choose map, mode and bots under Host a match.</li>
              <li>Start below, then create an invitation and send it to one friend.</li>
              <li>Paste the reply they send back. Make a new invitation for each friend.</li>
            </ol>
            <Button
              variant="outline"
              className="mt-auto"
              disabled={blocked}
              onClick={() => request('lan-host', hostSettings)}
            >
              Host with invitation codes
            </Button>
          </div>
          <form onSubmit={answer} className="flex flex-col gap-2 text-sm">
            <h3 className="font-semibold">Player</h3>
            <ol className="list-decimal space-y-1 pl-5">
              <li>Paste the invitation from the host.</li>
              <li>Make your reply code and send it back.</li>
              <li>Wait here. The game starts when the host has pasted it.</li>
            </ol>
            <Labelled label="Invitation from the host">
              <textarea
                className={`${FIELD} h-20 py-2 font-mono text-xs`}
                value={pasted}
                required
                spellCheck={false}
                onChange={event => {
                  setPasted(event.target.value);
                  setInviteError('');
                }}
              />
            </Labelled>
            {inviteError && (
              <p role="alert" className="text-destructive">
                {inviteError}
              </p>
            )}
            <Button type="submit" variant="outline" disabled={blocked}>
              Make reply code
            </Button>
          </form>
        </div>
      </details>

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            setResetNote(
              resetSettings()
                ? 'Game settings are back to their defaults.'
                : 'This browser does not keep game settings.',
            )
          }
        >
          Reset game settings
        </Button>
        <span role="status" className="text-muted-foreground">
          {resetNote || 'Keys, mouse, view and volume are kept in this browser.'}
        </span>
      </div>
    </div>
  );
}
