import { useEffect, useRef, useState } from 'react'
import concatWorklet from '@elevenlabs/client/worklets/audioConcatProcessor.js?url&no-inline'
import rawWorklet from '@elevenlabs/client/worklets/rawAudioProcessor.js?url&no-inline'
import { canPay, formatCredits, purse } from '../city/economy'
import * as api from '../lib/api'
import { live, set, use } from '../lib/store'
import { canListen, canSpeak, hush, isQuiet, listen, setQuiet, speak } from '../lib/voice'
import { Frame, NeedAccount, Report, useAction, useLoad } from './Panels'

const agreed = new Set<string>() // prices the User has said yes to, until the page closes
const kept: Record<string, api.Line[]> = {} // each host remembers the conversation until the page closes
type Call = Awaited<ReturnType<typeof import('@elevenlabs/client').Conversation.startSession>>

export function TalkButton({ id }: { id: string }) {
  const { data } = useLoad(api.listHosts), h = data?.find((x) => x.id === id)
  return h ? <p><button onClick={() => set({ panel: 'talk', talk: id })}>Talk to {h.name}, {h.role}</button></p> : null
}

/** Text chat and voice calls with one of the city's AI hosts. */
export function Talk() {
  const me = use((s) => s.me), id = use((s) => s.talk), { data, note } = useLoad(api.listHosts), a = useAction()
  const [lines, setLines] = useState<api.Line[]>(kept[id] ?? []), [text, setText] = useState(''), [state, setState] = useState<'off' | 'joining' | 'on'>('off'), [heard, setHeard] = useState<api.Line[]>([]), [bill, setBill] = useState(''), [, again] = useState(0)
  const [voice, setVoice] = useState<'off' | 'listening' | 'thinking' | 'speaking'>('off'), [hint, setHint] = useState(''), [quiet, setMute] = useState(isQuiet()), talking = useRef(false), ear = useRef<{ stop: () => void } | null>(null), now = useRef(lines)
  const call = useRef<Call | null>(null), gone = useRef(false), end = useRef<HTMLDivElement>(null)
  useEffect(() => { gone.current = false; live.keys.clear(); return () => { gone.current = true; talking.current = false; ear.current?.stop(); hush(); call.current?.endSession().catch(() => {}) } }, [])
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [lines, heard, hint, voice, a.busy, data])
  const host = data?.find((h) => h.id === id)
  if (!me) return <Frame title="City hosts"><NeedAccount to="talk to the city's hosts" /></Frame>
  if (!host) return <Frame title="City hosts">{note ?? <p>This host is away.</p>}</Frame>

  const price = host.price_credits ?? 0, deal = `${id}:${price}`, yes = !price || agreed.has(deal)
  const show = (l: api.Line[]) => { now.current = l; setLines(l) }
  /** Sends one message and gives back the answer. Nothing is kept or charged if it fails. */
  const ask = async (said: string) => {
    const was = now.current, next: api.Line[] = [...was, { role: 'user', content: said }]; show(next); setHeard([]); setBill('')
    try { const r = await api.askHost(id, next.slice(-19), price), all: api.Line[] = [...next, { role: 'assistant', content: r.text }]; kept[id] = all; show(all); if (price) setBill(me.unlimited ? 'Covered by the owner\'s pass. No coins were taken.' : r.spent ? `${formatCredits(r.spent)} deducted. New balance: ${formatCredits(Number(r.balance))}.` : 'No coins were taken.'); return r.text } catch (e) { show(was); throw e }
  }
  const send = () => a.run(async () => { const said = text.trim(); if (!said) return; hush(); setText(''); let r: string; try { r = await ask(said) } catch (e) { setText(said); throw e } if (!gone.current) void speak(r, id) })
  const stop = () => { talking.current = false; ear.current?.stop(); hush() }
  /** A spoken conversation: listen, answer aloud, listen again, until the User stops or says nothing. */
  const converse = () => a.run(async () => {
    talking.current = true
    try {
      if (!now.current.length) { setVoice('speaking'); await speak(host.greeting, id) }
      while (talking.current) {
        setHint(''); setVoice('listening'); const e = listen(setHint); ear.current = e; const said = await e.said; if (!talking.current || !said) break
        setHint(''); setVoice('thinking'); const r = await ask(said); if (!talking.current) break; setVoice('speaking'); await speak(r, id)
      }
    } finally { talking.current = false; if (!gone.current) { setVoice('off'); setHint('') } }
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
    <div className="talk" aria-live="polite"><p>{host.greeting}</p>{[...lines, ...heard].map((l, i) => <p key={i} className={l.role === 'user' ? 'mine' : ''}>{l.content}</p>)}{hint && <p className="mine">{hint}…</p>}{a.busy && state === 'off' && (voice === 'off' || voice === 'thinking') && <p className="dim">Thinking…</p>}<div ref={end} /></div>
    {bill && <p className="dim" role="status">{bill}</p>}
    {!yes ? <div className="sheet"><h3>{formatCredits(price)} for each reply</h3><p>You pay only when {host.name} answers. Your balance: {purse(me)}.</p>{canPay(me, price) ? <button onClick={() => { agreed.add(deal); again((n) => n + 1) }}>Agree and start</button> : <button onClick={() => set({ panel: 'wallet' })}>Open your wallet</button>}</div> : <>
      {state === 'on' ? <p className="row"><span className="live" role="status">On a call with {host.name}</span><button className="quiet" onClick={() => call.current?.endSession()}>End call</button></p>
        : host.voice_ready && <p><button disabled={a.busy} onClick={start}>{state === 'joining' ? 'Connecting…' : `Call ${host.name}`}</button></p>}
      {!host.voice_ready && state === 'off' && canListen() && (voice === 'off' ? <p><button disabled={a.busy} onClick={converse}>Talk out loud with {host.name}{price ? `, ${price} coin${price === 1 ? '' : 's'} a reply` : ''}</button></p>
        : <p className="row"><span className="live" role="status">{voice === 'listening' ? 'Listening. Speak now.' : voice === 'speaking' ? `${host.name} is speaking` : `${host.name} is thinking`}</span><button className="quiet" onClick={stop}>Stop talking</button></p>)}
      {state === 'off' && voice === 'off' && <form onSubmit={(e) => { e.preventDefault(); send() }}><label>Message<textarea rows={2} required maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} /></label><button disabled={a.busy || !text.trim()}>{price ? `Send for ${price} coin${price === 1 ? '' : 's'}` : 'Send'}</button></form>}
      {a.error}</>}
    <p className="dim">{host.name} is an AI and can be wrong. Don't share passwords, PINs or personal details.{!host.voice_ready && canListen() && ' When you talk out loud, your browser turns your voice into text. Chrome sends the sound to Google to do this. Venus City does not keep it.'}</p>{canSpeak() && <label className="tick"><input type="checkbox" checked={!quiet} onChange={(e) => { setQuiet(!e.target.checked); setMute(!e.target.checked) }} /> Hosts speak aloud</label>}<Report kind="host" target={id} what={`something ${host.name} said`} />
    {data!.length > 1 && <label>Talk to someone else<select value={id} disabled={state !== 'off' || voice !== 'off' || a.busy} onChange={(e) => set({ talk: e.target.value })}>{data!.map((h) => <option key={h.id} value={h.id}>{h.name}, {h.role}</option>)}</select></label>}
  </Frame>
}
