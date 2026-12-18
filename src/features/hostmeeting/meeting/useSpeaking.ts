import { useEffect, useRef } from "react";

/** Measures audio levels for a set of streams (id -> stream). Calls `onLevels` ~8x per second. */
export function useSpeaking(streams: Map<string, MediaStream>, onLevels: (levels: Map<string, number>) => void) {
  const ctxRef = useRef<AudioContext | null>(null);
  const nodes = useRef(new Map<string, { stream: MediaStream; src: MediaStreamAudioSourceNode; an: AnalyserNode }>());
  const cb = useRef(onLevels); cb.current = onLevels;

  useEffect(() => {
    if (!ctxRef.current) { try { ctxRef.current = new AudioContext(); } catch { return; } }
    const ctx = ctxRef.current;
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    for (const [id, n] of nodes.current) if (streams.get(id) !== n.stream) { n.src.disconnect(); nodes.current.delete(id); }
    for (const [id, stream] of streams) {
      if (nodes.current.has(id) || stream.getAudioTracks().length === 0) continue;
      try { const src = ctx.createMediaStreamSource(stream); const an = ctx.createAnalyser(); an.fftSize = 512; src.connect(an); nodes.current.set(id, { stream, src, an }); } catch { /* stream without audio */ }
    }
  }, [streams]);

  useEffect(() => {
    const buf = new Uint8Array(512);
    const t = setInterval(() => {
      const ctx = ctxRef.current;
      if (ctx?.state === "suspended") void ctx.resume().catch(() => {});
      const levels = new Map<string, number>();
      for (const [id, n] of nodes.current) {
        n.an.getByteTimeDomainData(buf);
        let sum = 0; for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
        levels.set(id, Math.min(1, Math.sqrt(sum / buf.length) * 6));
      }
      cb.current(levels);
    }, 125);
    return () => clearInterval(t);
  }, []);

  useEffect(() => () => { for (const n of nodes.current.values()) n.src.disconnect(); void ctxRef.current?.close().catch(() => {}); }, []);
}
