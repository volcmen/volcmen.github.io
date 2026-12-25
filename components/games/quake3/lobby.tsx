'use client';

import { Play, Server, Users } from 'lucide-react';
import { type FormEvent, useEffect, useState, useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';

import { FIELD, Labelled, PANEL } from './fields';
import { GameData } from './game-data';
import {
  FREE_MAPS,
  inviteFromHash,
  type MapChoice,
  missingRetailFiles,
  RETAIL_MAPS,
  SKILLS,
} from './options';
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
  return (
    <Labelled label="Map">
      <select
        className={FIELD}
        value={value}
        disabled={disabled}
        onChange={event => onChange(event.target.value)}
      >
        {maps.map(map => (
          <option key={map.id} value={map.id}>
            {map.title}
          </option>
        ))}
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
  const [retail, setRetail] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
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

  useEffect(() => {
    const check = async () => {
      if (location.hostname !== '127.0.0.1') return false;
      const response = await fetch('/quake3/baseq3/pak0.pk3', { method: 'HEAD' });
      return response.ok;
    };
    void check().then(setLocal, () => setLocal(false));
  }, []);

  const maps = local || retail ? RETAIL_MAPS : FREE_MAPS;
  const find = (id: string) => maps.find(map => map.id === id);
  const solo = find(soloMap) ?? (maps[0] as MapChoice);
  const ffaMaps = maps.filter(map => !map.ctf);
  const ctfMap = maps.find(map => map.ctf) as MapChoice;
  const hosted =
    hostMode === CTF
      ? ctfMap
      : (ffaMaps.find(map => map.id === hostMap) ?? (ffaMaps[0] as MapChoice));
  const blocked =
    local === null || (retail && missingRetailFiles(files.map(file => file.name)).length > 0);

  const request = (kind: Kind, patch: Partial<StartRequest> = {}) =>
    onStart({
      kind,
      playerName: name,
      retail: local ? 'local' : retail ? files : null,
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
    gameType: hostMode,
    bots: hostMode === CTF ? teamSize - 1 : hostBots,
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
        {retail && blocked
          ? 'Select pak0.pk3 or switch to OpenArena.'
          : 'The host and players must use the same game data.'}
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
        <details className={PANEL}>
          <summary className="cursor-pointer text-sm">
            {retail ? 'Quake III Arena files' : 'OpenArena included · No files needed'}
          </summary>
          <GameData retail={retail} files={files} onRetail={setRetail} onFiles={setFiles} />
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
              value={hostMode}
              onChange={event => setHostMode(Number(event.target.value))}
            >
              <option value={0}>Free for all</option>
              <option value={CTF}>Capture the flag</option>
            </select>
          </Labelled>
          <MapField
            maps={hostMode === CTF ? [ctfMap] : ffaMaps}
            value={hosted.id}
            disabled={hostMode === CTF}
            onChange={setHostMap}
          />
          {hostMode === CTF ? (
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
    </div>
  );
}
