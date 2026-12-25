import { useState } from 'react';

import { Button } from '@/components/ui/button';

import { CopyButton, FIELD, Labelled, PANEL } from './fields';
import type { Session } from './use-session';

/** The host's side of the copy and paste exchange, shown under the game. */
export function LanHost({ session }: { session: Session }) {
  const [invite, setInvite] = useState('');
  const [reply, setReply] = useState('');
  const [note, setNote] = useState('');

  const create = async () => {
    setNote('Creating an invitation...');
    try {
      setInvite(await session.createInvite());
      setNote(
        'Send the invitation to one player, then paste their reply. A new invitation replaces one not yet answered.',
      );
    } catch (error) {
      setNote(`Could not create an invitation: ${(error as Error).message}. Try again.`);
    }
  };

  const accept = async () => {
    try {
      await session.acceptReply(reply);
      setInvite('');
      setReply('');
      setNote('Reply accepted. The player is connecting.');
    } catch (error) {
      setNote(`${(error as Error).message}. Copy the whole reply, or create a new invitation.`);
    }
  };

  return (
    <section className={`${PANEL} mt-3 flex flex-col gap-3 text-sm`} aria-label="Invitations">
      <Button variant="outline" size="sm" className="self-start" onClick={create}>
        Create invitation
      </Button>
      {invite && (
        <>
          <Labelled label="Invitation for one player">
            <textarea
              readOnly
              className={`${FIELD} h-20 py-2 font-mono text-xs`}
              value={invite}
              onFocus={event => event.target.select()}
            />
          </Labelled>
          <div className="self-start">
            <CopyButton text={invite} label="Copy invitation" />
          </div>
          <Labelled label="Reply from the player">
            <textarea
              className={`${FIELD} h-20 py-2 font-mono text-xs`}
              value={reply}
              spellCheck={false}
              onChange={event => setReply(event.target.value)}
            />
          </Labelled>
          <Button size="sm" className="self-start" disabled={!reply.trim()} onClick={accept}>
            Accept reply
          </Button>
        </>
      )}
      <p role="status">{note}</p>
    </section>
  );
}
