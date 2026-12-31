import { useEffect, useRef, useState } from 'react'
import concatWorklet from '@elevenlabs/client/worklets/audioConcatProcessor.js?url&no-inline'
import rawWorklet from '@elevenlabs/client/worklets/rawAudioProcessor.js?url&no-inline'
import * as api from '../lib/api'
import { live, set, use } from '../lib/store'
import { Frame, NeedAccount, Report, useAction, useLoad } from './Panels'

const kept: Record<string, api.Line[]> = {} // each host remembers the conversation until the page closes
type Call = Awaited<ReturnType<typeof import('@elevenlabs/client').Conversation.startSession>>

export function TalkButton({ id }: { id: string }) {
  const { data } = useLoad(api.listHosts), h = data?.find((x) => x.id === id)
  return h ? <p><button onClick={() => set({ panel: 'talk', talk: id })}>Talk to {h.name}, {h.role}</button></p> : null
}

/** Text chat and voice calls with one of the city's AI hosts. */
export function Talk() {
  const me = use((s) => s.me), id = use((s) => s.talk), { data, note } = useLoad(api.listHosts), a = useAction()
  const [lines, setLines] = useState<api.Line[]>(kept[id] ?? []), [text, setText] = useState(''), [state, setState] = useState<'off' | 'joining' | 'on'>('off'), [heard, setHeard] = useState<api.Line[]>([])
  const call = useRef<Call | null>(null), gone = useRef(false), end = useRef<HTMLDivElement>(null)
  useEffect(() => { gone.current = false; live.keys.clear(); return () => { gone.current = true; call.current?.endSession().catch(() => {}) } }, [])
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [lines, heard, a.busy, data])
  const host = data?.find((h) => h.id === id)
  if (!me) return <Frame title="City hosts"><NeedAccount to="talk to the city's hosts" /></Frame>
  if (!host) return <Frame title="City hosts">{note ?? <p>This host is away.</p>}</Frame>

  const send = () => a.run(async () => {
    const said = text.trim(); if (!said) return
    const next: api.Line[] = [...lines, { role: 'user', content: said }]
    setLines(next); setText(''); setHeard([])
    try { const all: api.Line[] = [...next, { role: 'assistant', content: await api.askHost(id, next.slice(-19)) }]; kept[id] = all; setLines(all) } catch (e) { setLines(lines); setText(said); throw e }
  })
  const start = () => a.run(async () => {
    setState('joining'); setHeard([])
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => { throw new Error('Allow the microphone to talk, or type below.') })
      mic.getTracks().forEach((t) => t.stop())
      const [{ Conversation }, r] = await Promise.all([import('@elevenlabs/client'), api.callHost(id)])
      if (gone.current) return
      const c = await Conversation.startSession({
        signedUrl: r.signed_url, connectionType: 'websocket', dynamicVariables: { city_facts: r.facts },
        workletPaths: { rawAudioProcessor: rawWorklet, audioConcatProcessor: concatWorklet },
        onMessage: (m) => setHeard((h) => [...h, { role: m.role === 'user' ? 'user' : 'assistant', content: m.message }]),
        onDisconnect: () => { call.current = null; setState('off') }, onError: (m) => console.error('Voice call', m),
      })
      if (gone.current) { c.endSession().catch(() => {}); return }
      call.current = c; setState('on')
    } catch (e) { setState('off'); throw e }
  })
  return <Frame title={`${host.name}, ${host.role}`}>
    <div className="talk" aria-live="polite"><p>{host.greeting}</p>{[...lines, ...heard].map((l, i) => <p key={i} className={l.role === 'user' ? 'me' : ''}>{l.content}</p>)}{a.busy && state === 'off' && <p className="dim">Thinking…</p>}<div ref={end} /></div>
    <>
      {state === 'on' ? <p className="row"><span className="live" role="status">On a call with {host.name}</span><button className="quiet" onClick={() => call.current?.endSession()}>End call</button></p>
        : host.voice_ready && <p><button disabled={a.busy} onClick={start}>{state === 'joining' ? 'Connecting…' : `Call ${host.name}`}</button></p>}
      {state === 'off' && <form onSubmit={(e) => { e.preventDefault(); send() }}><label>Message<textarea rows={2} required maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} /></label><button disabled={a.busy || !text.trim()}>Send</button></form>}
      {a.error}</>
    <p className="dim">{host.name} is an AI and can be wrong. Don't share passwords, PINs or personal details.</p><Report kind="host" target={id} what={`something ${host.name} said`} />
    {data!.length > 1 && <label>Talk to someone else<select value={id} disabled={state !== 'off' || a.busy} onChange={(e) => set({ talk: e.target.value })}>{data!.map((h) => <option key={h.id} value={h.id}>{h.name}, {h.role}</option>)}</select></label>}
  </Frame>
}
