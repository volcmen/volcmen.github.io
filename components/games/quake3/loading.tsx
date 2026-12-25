import { LoaderCircle } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';

import { CopyButton, FIELD, Labelled } from './fields';
import { isGuest, type Session } from './use-session';

const megabytes = (bytes: number) => (bytes / 1e6).toFixed(1);

function headline({ request, phase }: Session): string {
  if (phase === 'signalling') {
    // With an invitation code there is no host to look for, only a reply to make.
    return request?.kind === 'join' ? 'Looking for the host...' : 'Making your reply...';
  }
  if (phase === 'awaiting-host') return 'Waiting for the host to paste your reply';
  if (phase === 'loading-data') {
    return request?.data.game === 'baseq3'
      ? 'Reading your game files...'
      : 'Downloading the game data...';
  }
  if (phase === 'starting-server') return 'Starting the server...';
  if (phase === 'connecting')
    return isGuest(request?.kind) ? 'Connecting to the host...' : 'Starting the game...';
  return 'Loading the engine...';
}

function Elapsed() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds(value => value + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span aria-hidden>{seconds} s</span>;
}

/** Covers the game until it is playable. */
export function Loading({ session }: { session: Session }) {
  const { phase, progress, reply, request } = session;
  const total = progress?.totalBytes;

  return (
    <div className="absolute inset-0 z-10 flex overflow-y-auto bg-background p-4 text-center">
      <div className="m-auto flex w-full max-w-md flex-col items-center gap-3">
        <LoaderCircle className="size-6 animate-spin motion-reduce:animate-none" aria-hidden />
        <p role="status">{headline(session)}</p>
        {phase === 'loading-data' && progress && (
          <div className="flex w-full flex-col items-center gap-1 text-xs text-muted-foreground">
            <progress
              className="w-full"
              aria-label={`Download of ${progress.file}`}
              max={total ?? undefined}
              value={total ? Math.min(progress.loadedBytes, total) : undefined}
            />
            <span>
              {progress.file}: {megabytes(progress.loadedBytes)}
              {total ? ` of ${megabytes(Math.max(total, progress.loadedBytes))}` : ''} MB
            </span>
          </div>
        )}
        {request?.kind === 'join' && (
          <p className="text-xs text-muted-foreground">
            Joining can take 20 seconds. A wrong code takes about 40 seconds to fail.
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          <Elapsed />
        </p>
        {reply && phase === 'awaiting-host' && (
          <>
            <Labelled label="Your reply code. Send it to the host.">
              <textarea
                readOnly
                className={`${FIELD} h-20 w-72 max-w-full py-2 font-mono text-xs`}
                value={reply}
                onFocus={event => event.target.select()}
              />
            </Labelled>
            <CopyButton text={reply} label="Copy reply code" />
          </>
        )}
        <Button variant="outline" size="sm" onClick={session.leave}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
