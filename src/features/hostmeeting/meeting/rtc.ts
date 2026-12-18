/**
 * WebRTC mesh: one RTCPeerConnection per remote participant, using the "perfect negotiation"
 * pattern so either side can add/remove tracks at any time. Signalling travels over the meeting
 * WebSocket. Suitable for small rooms (roughly up to 8 people with cameras); see docs/MEETINGS.md
 * for the SFU (e.g. LiveKit) upgrade path for larger meetings.
 */
type Signal = { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit | null };

interface Peer { pc: RTCPeerConnection; polite: boolean; makingOffer: boolean; ignoreOffer: boolean; senders: Map<string, RTCRtpSender>; }

export class MeshRtc {
  private peers = new Map<string, Peer>();
  private local = new Map<string, { track: MediaStreamTrack; stream: MediaStream }>(); // key = track id
  remoteStreams = new Map<string, MediaStream>(); // stream id -> stream
  onRemoteStream: (peerId: string, stream: MediaStream) => void = () => {};
  onPeerState: (peerId: string, state: RTCPeerConnectionState) => void = () => {};

  constructor(private myId: () => string, private iceServers: RTCIceServer[], private sendSignal: (to: string, data: Signal) => void) {}

  private peer(id: string): Peer {
    let p = this.peers.get(id);
    if (p) return p;
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    p = { pc, polite: this.myId() > id, makingOffer: false, ignoreOffer: false, senders: new Map() };
    const peer = p;
    pc.onnegotiationneeded = async () => {
      try { peer.makingOffer = true; await pc.setLocalDescription(); this.sendSignal(id, { description: pc.localDescription!.toJSON() }); }
      catch (e) { console.warn("[rtc] offer failed", e); } finally { peer.makingOffer = false; }
    };
    pc.onicecandidate = ({ candidate }) => this.sendSignal(id, { candidate: candidate?.toJSON() ?? null });
    pc.ontrack = ({ track, streams }) => {
      const stream = streams[0] ?? new MediaStream([track]);
      this.remoteStreams.set(stream.id, stream);
      track.onunmute = () => this.onRemoteStream(id, stream);
      this.onRemoteStream(id, stream);
    };
    pc.onconnectionstatechange = () => {
      this.onPeerState(id, pc.connectionState);
      if (pc.connectionState === "failed") pc.restartIce();
    };
    this.peers.set(id, p);
    for (const { track, stream } of this.local.values()) p.senders.set(track.id, pc.addTrack(track, stream));
    return p;
  }

  /** Ensure a connection exists to each listed participant (called on join). */
  connectTo(ids: string[]) { for (const id of ids) if (id !== this.myId()) this.peer(id); }

  async handleSignal(from: string, data: Signal) {
    const p = this.peer(from), pc = p.pc;
    try {
      if (data.description) {
        const collision = data.description.type === "offer" && (p.makingOffer || pc.signalingState !== "stable");
        p.ignoreOffer = !p.polite && collision;
        if (p.ignoreOffer) return;
        await pc.setRemoteDescription(data.description);
        if (data.description.type === "offer") { await pc.setLocalDescription(); this.sendSignal(from, { description: pc.localDescription!.toJSON() }); }
      } else if (data.candidate !== undefined) {
        try { await pc.addIceCandidate(data.candidate ?? undefined); } catch (e) { if (!p.ignoreOffer) console.warn("[rtc] candidate", e); }
      }
    } catch (e) { console.warn("[rtc] signal error", e); }
  }

  addTrack(track: MediaStreamTrack, stream: MediaStream) {
    this.local.set(track.id, { track, stream });
    for (const p of this.peers.values()) p.senders.set(track.id, p.pc.addTrack(track, stream));
  }
  removeTrack(track: MediaStreamTrack) {
    this.local.delete(track.id);
    for (const p of this.peers.values()) { const s = p.senders.get(track.id); if (s) { try { p.pc.removeTrack(s); } catch { /* closed */ } p.senders.delete(track.id); } }
  }
  removePeer(id: string) { const p = this.peers.get(id); if (p) { p.pc.close(); this.peers.delete(id); } }
  close() { for (const id of [...this.peers.keys()]) this.removePeer(id); this.local.clear(); this.remoteStreams.clear(); }
}
