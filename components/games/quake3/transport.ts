// Moves raw engine datagrams between peers. The engine layer only needs
// PeerTransport; SignalledTransport adds the offer/answer steps that the
// signalling layer carries as opaque strings.

/** Largest datagram accepted in either direction (the engine's MAX_MSGLEN). */
export const MAX_PACKET_BYTES = 16384;

export interface TransportEvents {
  connected: (peerId: string) => void;
  disconnected: (peerId: string) => void;
  message: (peerId: string, data: Uint8Array<ArrayBuffer>) => void;
}

export interface PeerTransport {
  /** Unreliable and unordered, like UDP. Drops silently if the peer is gone. */
  send: (peerId: string, data: Uint8Array<ArrayBuffer>) => void;
  disconnect: (peerId: string) => void;
  close: () => void;
}

export interface SignalledTransport extends PeerTransport {
  createOffer: (peerId: string) => Promise<string>;
  createAnswer: (peerId: string, offer: string) => Promise<string>;
  acceptAnswer: (peerId: string, answer: string) => Promise<void>;
}

export interface TransportOptions {
  iceServers: RTCIceServer[];
  /** Limit on peers, counting those still connecting. */
  maxPeers: number;
}

export type TransportFactory = (
  events: TransportEvents,
  options: TransportOptions,
) => SignalledTransport;

/** Public STUN only. No TURN: it would need credentials. */
export const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const ICE_GATHER_MS = 4000;
const CONNECT_MS = 120_000;
const MANUAL_CONNECT_MS = 600_000;
// A packet is dropped, not queued, when this much is already waiting: queued
// snapshots are only stale ones (256 KB is 2 s of them at 1 Mbit/s). The largest
// burst is the gamestate on joining, at most 16 KB, which the engine sends in
// fragments of about 1 KB. The last one still finds less than this waiting, so
// the whole of it gets through an empty queue however slow the link is.
const MAX_BUFFERED_BYTES = 16 * 1024;
// Per peer and per second. A client sends at most 125 packets a second and a
// server sends a few fragments per snapshot; this is far above both.
const MAX_MESSAGES_PER_SECOND = 600;
const MAX_BYTES_PER_SECOND = 768 * 1024;

interface Peer {
  connection: RTCPeerConnection;
  channel: RTCDataChannel;
  open: boolean;
  timer: ReturnType<typeof setTimeout>;
  windowStart: number;
  messages: number;
  bytes: number;
}

export function validateSdp(sdp: unknown): string {
  if (
    typeof sdp !== 'string' ||
    sdp.length > MAX_PACKET_BYTES ||
    !sdp.startsWith('v=0') ||
    !/^[\x20-\x7e\r\n]*$/.test(sdp)
  ) {
    throw new Error('Invalid session description');
  }
  const media = sdp.match(/^m=.*$/gm) ?? [];
  if (media.length !== 1 || !media[0]?.startsWith('m=application')) {
    throw new Error('Session description is not a data channel only offer or answer');
  }
  return sdp;
}

function gatherComplete(connection: RTCPeerConnection): Promise<void> {
  return new Promise(resolve => {
    if (connection.iceGatheringState === 'complete') return resolve();
    const done = () => {
      clearTimeout(timer);
      connection.removeEventListener('icegatheringstatechange', check);
      resolve();
    };
    const check = () => {
      if (connection.iceGatheringState === 'complete') done();
    };
    // Without internet access STUN never answers; host candidates are enough.
    const timer = setTimeout(done, ICE_GATHER_MS);
    connection.addEventListener('icegatheringstatechange', check);
  });
}

export const createWebRtcTransport: TransportFactory = (events, options) => {
  const peers = new Map<string, Peer>();

  function disconnect(peerId: string) {
    const peer = peers.get(peerId);
    if (!peer) return;
    peers.delete(peerId);
    clearTimeout(peer.timer);
    peer.channel.onopen = null;
    peer.channel.onclose = null;
    peer.channel.onmessage = null;
    peer.connection.onconnectionstatechange = null;
    peer.channel.close();
    peer.connection.close();
    events.disconnected(peerId);
  }

  function create(peerId: string, timeout: number): Peer {
    if (peers.has(peerId)) throw new Error('Peer already exists');
    if (peers.size >= options.maxPeers) throw new Error('The room is full');

    const connection = new RTCPeerConnection({ iceServers: options.iceServers });
    // Negotiated on both ends, so the remote side cannot change the settings.
    const channel = connection.createDataChannel('q3', {
      negotiated: true,
      id: 0,
      ordered: false,
      maxRetransmits: 0,
    });
    channel.binaryType = 'arraybuffer';
    const peer: Peer = {
      connection,
      channel,
      open: false,
      timer: setTimeout(() => disconnect(peerId), timeout),
      windowStart: 0,
      messages: 0,
      bytes: 0,
    };
    peers.set(peerId, peer);

    channel.onopen = () => {
      clearTimeout(peer.timer);
      peer.open = true;
      events.connected(peerId);
    };
    channel.onclose = () => disconnect(peerId);
    channel.onmessage = ({ data }: MessageEvent<unknown>) => {
      if (!(data instanceof ArrayBuffer)) return;
      if (data.byteLength < 4 || data.byteLength > MAX_PACKET_BYTES) return;
      const now = performance.now();
      if (now - peer.windowStart >= 1000) {
        peer.windowStart = now;
        peer.messages = 0;
        peer.bytes = 0;
      }
      peer.messages += 1;
      peer.bytes += data.byteLength;
      if (peer.messages > MAX_MESSAGES_PER_SECOND || peer.bytes > MAX_BYTES_PER_SECOND) return;
      events.message(peerId, new Uint8Array(data));
    };
    connection.onconnectionstatechange = () => {
      if (connection.connectionState === 'failed' || connection.connectionState === 'closed') {
        disconnect(peerId);
      }
    };
    return peer;
  }

  async function localSdp(peer: Peer, description: RTCSessionDescriptionInit) {
    await peer.connection.setLocalDescription(description);
    await gatherComplete(peer.connection);
    const sdp = peer.connection.localDescription?.sdp;
    if (!sdp) throw new Error('No local session description');
    // Browsers gather nothing when the machine has no default network route.
    if (!sdp.includes('a=candidate:')) {
      const error = new Error('This browser found no network address to connect with');
      error.name = 'NoNetworkError';
      throw error;
    }
    return sdp;
  }

  return {
    async createOffer(peerId) {
      const peer = create(peerId, MANUAL_CONNECT_MS);
      return localSdp(peer, await peer.connection.createOffer());
    },
    async createAnswer(peerId, offer) {
      const sdp = validateSdp(offer);
      const peer = create(peerId, CONNECT_MS);
      try {
        await peer.connection.setRemoteDescription({ type: 'offer', sdp });
        return await localSdp(peer, await peer.connection.createAnswer());
      } catch (error) {
        disconnect(peerId);
        throw error;
      }
    },
    async acceptAnswer(peerId, answer) {
      const sdp = validateSdp(answer);
      const peer = peers.get(peerId);
      if (!peer) throw new Error('This invitation is no longer open');
      await peer.connection.setRemoteDescription({ type: 'answer', sdp });
    },
    send(peerId, data) {
      const peer = peers.get(peerId);
      if (!peer?.open || peer.channel.readyState !== 'open') return;
      if (data.byteLength > MAX_PACKET_BYTES) return;
      if (peer.channel.bufferedAmount > MAX_BUFFERED_BYTES) return;
      peer.channel.send(data);
    },
    disconnect,
    close() {
      for (const peerId of [...peers.keys()]) disconnect(peerId);
    },
  };
};
