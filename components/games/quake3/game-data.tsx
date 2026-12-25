import {
  type Dispatch,
  type DragEvent,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import { Button } from '@/components/ui/button';

import { DemoData } from './demo-data';
import { FIELD, PANEL } from './fields';
import { missingRetailFiles } from './options';
import {
  type Candidate,
  fromDrop,
  fromFileList,
  mergePaks,
  oddSizes,
  selectPaks,
} from './retail-paks';
import { canRemember, forgetPaks, loadPaks, savePaks, storageProblem } from './retail-store';

export type DataChoice = 'free' | 'demo' | 'own';

const CHOICES: [DataChoice, string][] = [
  ['free', 'OpenArena: free and open source, ready to play (about 52 MB to start)'],
  ['demo', "Quake III Arena demo: id Software's free demo, 4 maps (49 MB)"],
  ['own', 'My own Quake III Arena files: the full game'],
];

interface GameDataProps {
  choice: DataChoice;
  files: File[];
  onChoice: Dispatch<SetStateAction<DataChoice>>;
  onFiles: (files: File[]) => void;
  onDemo: (pak: File | null) => void;
}

// Not in React's types: makes the picker choose a folder.
const FOLDER = { webkitdirectory: '' };

export function GameData({ choice, files, onChoice, onFiles, onDemo }: GameDataProps) {
  // A saved demo is offered, unless the full game was saved too.
  const restoredDemo = useCallback(
    () => onChoice(held => (held === 'free' ? 'demo' : held)),
    [onChoice],
  );
  // What this browser holds: nothing, an incomplete set, or all nine files.
  const [kept, setKept] = useState<'none' | 'part' | 'all'>('none');
  // Files read back from storage, which stop working when it is cleared.
  const fromStorage = useRef(new WeakSet<File>());
  const [progress, setProgress] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const missing = missingRetailFiles(files.map(file => file.name));
  const odd = oddSizes(files);
  const oddPatch = odd.filter(name => name !== 'pak0.pk3');

  const restore = useCallback(
    (stored: File[]) => {
      for (const file of stored) fromStorage.current.add(file);
      onFiles(stored);
      const whole = !missingRetailFiles(stored.map(file => file.name)).length;
      setKept(whole ? 'all' : 'part');
    },
    [onFiles],
  );

  useEffect(() => {
    let left = false;
    void loadPaks().then(stored => {
      if (left || !stored) return;
      restore(stored);
      onChoice('own');
    });
    return () => {
      left = true;
    };
  }, [restore, onChoice]);

  const add = (candidates: Candidate[]) => {
    const picked = selectPaks(candidates);
    setNote(picked.length ? '' : 'No pak files of the base game were found there.');
    if (!picked.length) return;
    onFiles(mergePaks(files, picked));
  };

  const drop = async (event: DragEvent) => {
    event.preventDefault();
    try {
      add(await fromDrop(event.dataTransfer));
    } catch {
      setNote('That folder could not be read. Use one of the pickers instead.');
    }
  };

  const remember = async () => {
    setNote('');
    setProgress(0);
    // Asks the browser not to clear the files when the disk runs low.
    const persisted = await navigator.storage.persist?.().catch(() => false);
    try {
      let shown = 0;
      await savePaks(files, (done, total) => {
        const percent = Math.floor((100 * done) / total);
        if (percent !== shown) setProgress((shown = percent));
      });
      const stored = await loadPaks();
      if (stored) restore(stored);
      setNote(
        persisted
          ? 'Saved on this device.'
          : 'Saved on this device. The browser may still delete the files if space runs low.',
      );
    } catch (error) {
      // A failed first save clears the storage, so anything read from it is gone.
      // An earlier set stays.
      if (!(await loadPaks())) {
        onFiles(files.filter(file => !fromStorage.current.has(file)));
        setKept('none');
      }
      setNote(storageProblem(error));
    }
    setProgress(null);
  };

  const forget = async () => {
    try {
      await forgetPaks();
      onFiles([]);
      setKept('none');
      setNote('The files were removed from this browser.');
    } catch (error) {
      setNote(`Could not remove the files: ${(error as Error).message}`);
    }
  };

  const picker = (folder: boolean, label: string) => (
    <label className="flex flex-1 flex-col gap-1">
      <span>{label}</span>
      <input
        type="file"
        multiple
        {...(folder ? FOLDER : { accept: '.pk3' })}
        className={`${FIELD} py-1.5`}
        onChange={event => {
          add(fromFileList(event.target.files ?? []));
          event.target.value = '';
        }}
      />
    </label>
  );

  return (
    <fieldset className={PANEL}>
      <legend className="px-1 text-sm font-semibold">Game data</legend>
      <div className="flex flex-col gap-2 text-sm">
        {CHOICES.map(([value, label]) => (
          <label key={value} className="flex items-center gap-2">
            <input
              type="radio"
              name="q3-data"
              checked={choice === value}
              onChange={() => onChoice(value)}
            />
            {label}
          </label>
        ))}
      </div>
      {/* Both stay mounted, so that each finds its saved files. */}
      <DemoData hidden={choice !== 'demo'} onPak={onDemo} onRestored={restoredDemo} />
      {choice === 'own' && (
        <div className="mt-3 flex flex-col gap-3 text-sm">
          <div
            onDragOver={event => event.preventDefault()}
            onDrop={drop}
            className="flex flex-col gap-3 rounded-md border border-dashed border-border p-3"
          >
            <p>
              Drop your Quake III Arena folder here, or pick the files below. All nine are needed,
              pak0.pk3 to pak8.pk3, from the baseq3 folder. Team Arena files are ignored.
            </p>
            <p className="text-muted-foreground">
              Steam: right-click the game, Manage, Browse local files, then open baseq3. GOG Galaxy:
              Manage installation, Show folder. Steam and GOG copies have all nine files. If
              pak1.pk3 to pak8.pk3 are missing, your copy is not patched: install the Quake III
              Arena 1.32 point release first.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row">
              {picker(true, 'Game folder')}
              {picker(false, 'Or single files')}
            </div>
          </div>
          <p role="status">
            {missing.length
              ? `Missing: ${missing.join(', ')}`
              : 'All nine files are selected. You can start.'}
          </p>
          {kept === 'part' && missing.length > 0 && (
            <p>
              Only part of the set was saved on this device. This site no longer supplies pak1.pk3
              to pak8.pk3, so pick your baseq3 folder again.
            </p>
          )}
          {odd.includes('pak0.pk3') && (
            <p>
              pak0.pk3 has an unexpected size. This may be another language edition, a Team Arena
              file or a damaged copy. You can still try.
            </p>
          )}
          {oddPatch.length > 0 && (
            <p>
              Not the 1.32 files: {oddPatch.join(', ')}. The game will not accept them. Copy them
              again from an install patched to 1.32.
            </p>
          )}
          {progress !== null && (
            <label className="flex flex-col gap-1">
              <span>Saving on this device: {progress}%</span>
              <progress className="w-full" max={100} value={progress} />
            </label>
          )}
          <p role="status">{note}</p>
          <div className="flex flex-wrap gap-2">
            {canRemember() && kept !== 'all' && !missing.length && progress === null && (
              <Button type="button" variant="outline" size="sm" onClick={remember}>
                Remember on this device (about 506 MB)
              </Button>
            )}
            {kept !== 'none' && (
              <Button type="button" variant="outline" size="sm" onClick={forget}>
                Forget files
              </Button>
            )}
            {kept === 'none' && files.length > 0 && progress === null && (
              <Button type="button" variant="outline" size="sm" onClick={() => onFiles([])}>
                Clear selection
              </Button>
            )}
          </div>
          <p className="text-muted-foreground">
            Your files are never uploaded: they stay in this browser, and other players receive none
            of them. Everyone in a match needs their own copy.
          </p>
        </div>
      )}
    </fieldset>
  );
}
