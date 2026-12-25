import { describe, expect, test } from 'bun:test';

import { parseRoomCode } from './signalling';
import {
  codeForHostKey,
  createHostIdentity,
  roomSecrets,
  signAnswer,
  verifyAnswer,
} from './signalling-trystero';

const SDP = 'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n';

// The expected values were computed separately, with Python's hashlib.
describe('Quake III room secrets', () => {
  test('match the fixed vectors', async () => {
    expect(await roomSecrets('ABCDEFGH23')).toEqual({
      roomId: 'f0775c7cda3d2edbb6ccdb008bab8465f83bcd26426e8a5ee50c409f0eb4e763',
      password: '39fd02f9a2d93f30b4854405546392d0e4097ee686f0667356b4ecffdb3d037c',
    });
    const key = Uint8Array.from({ length: 65 }, (_, index) => index);
    expect(await codeForHostKey(key)).toBe('XZ8YL4NK3M');
  });
});

describe('Quake III host identity', () => {
  test('accepts only answers signed by the key behind the code', async () => {
    const host = await createHostIdentity();
    const impostor = await createHostIdentity();
    expect(parseRoomCode(host.code)).toBe(host.code);

    const reply = await signAnswer(host, `${SDP}a=offer\r\n`, SDP);
    expect(await verifyAnswer(host.code, `${SDP}a=offer\r\n`, reply)).toBe(SDP);
    // Replayed to another offer.
    await expect(verifyAnswer(host.code, `${SDP}a=other\r\n`, reply)).rejects.toThrow(
      'not from the host',
    );
    // Signed with somebody else's key.
    const forged = await signAnswer(impostor, SDP, SDP);
    await expect(verifyAnswer(host.code, SDP, forged)).rejects.toThrow('not from the host');
    // The host's public key with somebody else's signature.
    const mixed = { ...JSON.parse(forged), key: JSON.parse(reply).key };
    await expect(verifyAnswer(host.code, SDP, JSON.stringify(mixed))).rejects.toThrow(
      'not from the host',
    );
    // A bare session description, as an unsigned host would send.
    await expect(verifyAnswer(host.code, SDP, SDP)).rejects.toThrow();
  });
});
