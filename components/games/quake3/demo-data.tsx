import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';

import { DEMO_DOWNLOAD_BYTES, DEMO_ITEM_URL, DEMO_LINK_URL, downloadDemo, readDemo } from './demo';
import { FIELD } from './fields';
import {
  canRemember,
  DEMO_SET,
  forgetPaks,
  loadPaks,
  savePaks,
  storageProblem,
} from './retail-store';

interface DemoDataProps {
  hidden: boolean;
  /** The demo's pak0.pk3 once the player has it and has accepted the licence. */
  onPak: (pak: File | null) => void;
  /** A saved copy was found. */
  onRestored: () => void;
}

const megabytes = (bytes: number) => Math.round(bytes / 1e6);

export function DemoData({ hidden, onPak, onRestored }: DemoDataProps) {
  const [demo, setDemo] = useState<{ pak: File; license: string } | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [saved, setSaved] = useState(false);
  /** Percent of the download, or 100 while unpacking. */
  const [progress, setProgress] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [failed, setFailed] = useState(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => onPak(accepted ? (demo?.pak ?? null) : null), [accepted, demo, onPak]);

  useEffect(() => {
    let left = false;
    void (async () => {
      const files = await loadPaks(undefined, DEMO_SET);
      const pak = files?.find(file => file.name === 'pak0.pk3');
      const license = await files?.find(file => file.name !== 'pak0.pk3')?.text();
      if (left || !pak) return;
      setDemo({ pak, license: license ?? '' });
      // It could only be saved after the licence was accepted.
      setAccepted(true);
      setSaved(true);
      onRestored();
    })();
    return () => {
      left = true;
      abort.current?.abort();
    };
  }, [onRestored]);

  /** Gets the demo from a download or a picked file. */
  const load = async (download: boolean, picked?: File) => {
    abort.current?.abort();
    const control = new AbortController();
    abort.current = control;
    setNote('');
    setFailed(false);
    setProgress(0);
    try {
      let file: Blob | undefined = picked;
      if (download) {
        let shown = 0;
        file = await downloadDemo((loaded, total) => {
          const percent = Math.floor((99 * loaded) / total);
          if (percent !== shown) setProgress((shown = percent));
        }, control.signal);
      }
      setProgress(100);
      const { pak, license } = await readDemo(file as Blob, control.signal);
      control.signal.throwIfAborted();
      setDemo({ pak: new File([pak], 'pak0.pk3'), license });
      setAccepted(false);
      setSaved(false);
    } catch (error) {
      if (control.signal.aborted) setNote('Cancelled.');
      else if (download) setFailed(true);
      else setNote((error as Error).message);
    }
    if (abort.current === control) setProgress(null);
  };

  const remember = async () => {
    if (!demo) return;
    setNote('');
    try {
      const license = demo.license ? [new File([demo.license], 'license.txt')] : [];
      await savePaks([demo.pak, ...license], () => undefined, undefined, DEMO_SET);
      setSaved(true);
      setNote('Saved on this device.');
    } catch (error) {
      setNote(storageProblem(error));
    }
  };

  const forget = async () => {
    try {
      await forgetPaks(undefined, DEMO_SET);
      setDemo(null);
      setAccepted(false);
      setSaved(false);
      setNote('The demo was removed from this browser.');
    } catch (error) {
      setNote(`Could not remove the files: ${(error as Error).message}`);
    }
  };

  return (
    <div hidden={hidden} className="mt-3 text-sm">
      <div className="flex flex-col gap-3">
        <p>
          The demo is id Software&apos;s, under its own licence: free of charge, for non-commercial
          use. This site does not host it. It comes from{' '}
          <a className="underline" href={DEMO_ITEM_URL} rel="noreferrer">
            archive.org
          </a>
          , which sees your address when you download.
        </p>
        {!demo && (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="self-start"
              disabled={progress !== null}
              onClick={() => void load(true)}
            >
              Download the demo from archive.org ({megabytes(DEMO_DOWNLOAD_BYTES)} MB)
            </Button>
            <label className="flex flex-col gap-1">
              <span>Or pick your copy: the demo installer (.sh or .zip) or its pak0.pk3</span>
              <input
                type="file"
                accept=".sh,.zip,.pk3"
                className={`${FIELD} py-1.5`}
                disabled={progress !== null}
                onChange={event => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void load(false, file);
                }}
              />
            </label>
          </>
        )}
        {progress !== null && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex flex-1 flex-col gap-1">
              <span>{progress < 100 ? `Downloading: ${progress}%` : 'Unpacking...'}</span>
              <progress className="w-full" max={100} value={progress} />
            </label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => abort.current?.abort()}
            >
              Cancel
            </Button>
          </div>
        )}
        {failed && (
          <p role="alert">
            The download did not work. Download{' '}
            <a className="underline" href={DEMO_LINK_URL} rel="noreferrer">
              the file
            </a>{' '}
            yourself, then pick it above.
          </p>
        )}
        {demo && (
          <>
            {demo.license ? (
              <details open={!accepted}>
                <summary className="cursor-pointer">
                  id Software&apos;s licence for the demo
                </summary>
                <pre
                  tabIndex={0}
                  className="mt-2 max-h-60 overflow-auto rounded-md border border-border p-2 text-xs whitespace-pre-wrap"
                >
                  {demo.license}
                </pre>
              </details>
            ) : (
              <p>
                This file holds no licence text. Read the licence in the installer at{' '}
                <a className="underline" href={DEMO_ITEM_URL} rel="noreferrer">
                  archive.org
                </a>
                .
              </p>
            )}
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={accepted}
                disabled={saved}
                onChange={event => setAccepted(event.target.checked)}
              />
              I accept the licence
            </label>
            <div className="flex flex-wrap gap-2">
              {canRemember() && accepted && !saved && (
                <Button type="button" variant="outline" size="sm" onClick={remember}>
                  Remember on this device (about 47 MB)
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={saved ? forget : () => setDemo(null)}
              >
                {saved ? 'Forget files' : 'Clear selection'}
              </Button>
            </div>
          </>
        )}
        <p role="status">{note}</p>
      </div>
    </div>
  );
}
