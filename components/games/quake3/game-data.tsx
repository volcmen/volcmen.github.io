import { type DragEvent, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';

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

interface GameDataProps {
  retail: boolean;
  files: File[];
  onRetail: (retail: boolean) => void;
  onFiles: (files: File[]) => void;
}

// Not in React's types: makes the picker choose a folder.
const FOLDER = { webkitdirectory: '' };

export function GameData({ retail, files, onRetail, onFiles }: GameDataProps) {
  const [saved, setSaved] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const missing = missingRetailFiles(files.map(file => file.name));
  const odd = oddSizes(files);

  useEffect(() => {
    let left = false;
    void loadPaks().then(stored => {
      if (left || !stored) return;
      onFiles(stored);
      onRetail(true);
      setSaved(true);
    });
    return () => {
      left = true;
    };
  }, [onFiles, onRetail]);

  const add = (candidates: Candidate[]) => {
    const picked = selectPaks(candidates);
    setNote(picked.length ? '' : 'No pak0.pk3 of the base game was found there.');
    if (!picked.length) return;
    onFiles(mergePaks(files, picked));
    setSaved(false);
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
    const kept = await navigator.storage.persist?.().catch(() => false);
    try {
      let shown = 0;
      await savePaks(files, (done, total) => {
        const percent = Math.floor((100 * done) / total);
        if (percent !== shown) setProgress((shown = percent));
      });
      const stored = await loadPaks();
      if (stored) onFiles(stored);
      setSaved(true);
      setNote(
        kept
          ? 'Saved on this device.'
          : 'Saved on this device. The browser may still delete the files if space runs low.',
      );
    } catch (error) {
      setNote(storageProblem(error));
    }
    setProgress(null);
  };

  const forget = async () => {
    try {
      await forgetPaks();
      onFiles([]);
      setSaved(false);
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
      <div className="flex flex-col gap-2 text-sm sm:flex-row sm:gap-6">
        {[false, true].map(own => (
          <label key={String(own)} className="flex items-center gap-2">
            <input
              type="radio"
              name="q3-data"
              checked={retail === own}
              onChange={() => onRetail(own)}
            />
            {own
              ? 'Use my own Quake III Arena file (pak0.pk3)'
              : 'Free OpenArena data (about 52 MB)'}
          </label>
        ))}
      </div>
      {retail && (
        <div className="mt-3 flex flex-col gap-3 text-sm">
          <div
            onDragOver={event => event.preventDefault()}
            onDrop={drop}
            className="flex flex-col gap-3 rounded-md border border-dashed border-border p-3"
          >
            <p>
              Drop your Quake III Arena folder here, or pick pak0.pk3 below. pak1.pk3 to pak8.pk3
              from the free 1.32 point release are included with this site. Team Arena files are
              ignored.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row">
              {picker(true, 'Game folder')}
              {picker(false, 'Or single files')}
            </div>
          </div>
          <p role="status">
            {missing.length
              ? `Missing: ${missing.join(', ')}`
              : 'pak0.pk3 is selected. You can start.'}
          </p>
          {odd.length > 0 && (
            <p>
              Unexpected size: {odd.join(', ')}. This may be another language edition, a Team Arena
              file or a damaged copy. You can still try.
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
            {canRemember() && !saved && !missing.length && progress === null && (
              <Button type="button" variant="outline" size="sm" onClick={remember}>
                Remember on this device (about 479 MB)
              </Button>
            )}
            {saved && (
              <Button type="button" variant="outline" size="sm" onClick={forget}>
                Forget files
              </Button>
            )}
            {!saved && files.length > 0 && progress === null && (
              <Button type="button" variant="outline" size="sm" onClick={() => onFiles([])}>
                Clear selection
              </Button>
            )}
          </div>
          <p className="text-muted-foreground">
            Your pak0.pk3 is never uploaded: it stays in this browser, and other players receive
            none of it. Everyone in a match needs their own copy.
          </p>
        </div>
      )}
    </fieldset>
  );
}
