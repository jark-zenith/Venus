// The browser's own voice and hearing. They let every host speak before the ElevenLabs voices are switched on, and need no key.
const KEY = 'venus-city-quiet', MEN = ['deon-industries', 'kito-exchange', 'artir-networks']
let muted = typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1'
export const isQuiet = () => muted
export function setQuiet(q: boolean) { muted = q; try { localStorage.setItem(KEY, q ? '1' : '0') } catch { /* private window */ } if (q) hush() }

const synth = () => (typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null)
export const canSpeak = () => !!synth()
type Sound = Pick<SpeechSynthesisVoice, 'name' | 'lang' | 'localService'>
const WOMAN = /female|woman|zira|samantha|aria|jenny|sonia|libby|hazel|susan|karen|moira|tessa|fiona|victoria|asilia|google uk english female|google us english/i, MAN = /\bmale|\bman\b|david|mark|daniel|george|ryan|guy|alex\b|fred|chilemba|google uk english male/i
/** The best English voice this device has: Kenyan first, then natural-sounding ones, and a man's or woman's to suit the host. */
export function pickVoice<T extends Sound>(all: T[], host: string): T | null {
  const man = MEN.includes(host), score = (v: T) => (/^en[-_]KE/i.test(v.lang) ? 5 : /^en[-_](GB|ZA|NG)/i.test(v.lang) ? 2 : 0) + (/natural|neural|premium|enhanced|google/i.test(v.name) ? 4 : 0) + ((man ? MAN : WOMAN).test(v.name) ? 6 : (man ? WOMAN : MAN).test(v.name) ? -6 : 0)
  return all.filter((v) => /^en/i.test(v.lang)).sort((a, b) => score(b) - score(a))[0] ?? null
}
/** Long answers are read a sentence at a time, because some browsers stop a long one halfway. */
export const sentences = (t: string) => (t.match(/[^.!?\n]+[.!?]*["')\]]*\s*/g) ?? []).map((s) => s.trim()).filter(Boolean)
let busy = false
/** True while a host is reading aloud, so the city can be quieter. */
export const speaking = () => busy
let turn = 0, stopNow = () => {}
export function hush() { turn++; busy = false; stopNow(); stopNow = () => {}; synth()?.cancel() }
/** The device's voices. Browsers fill the list a moment after the page opens; some devices have none. */
const voices = (s: SpeechSynthesis) => new Promise<SpeechSynthesisVoice[]>((ok) => { const now = s.getVoices(); if (now.length) { ok(now); return } const end = () => { clearTimeout(id); s.removeEventListener?.('voiceschanged', end); ok(s.getVoices()) }, id = setTimeout(end, 1500); s.addEventListener?.('voiceschanged', end) })
/** Reads text aloud and resolves when it ends, is stopped, or cannot start. */
export async function speak(text: string, host = '') {
  const s = synth(); hush(); if (!s || muted) return; const mine = turn, all = await voices(s); if (!all.length || mine !== turn) return; busy = true
  for (const line of sentences(text)) {
    if (mine !== turn) return
    await new Promise<void>((done) => {
      const u = new SpeechSynthesisUtterance(line), v = pickVoice(all, host); if (v) { u.voice = v; u.lang = v.lang } else u.lang = 'en-GB'; u.rate = 1; u.pitch = MEN.includes(host) ? 0.95 : 1.05
      const guard = setTimeout(() => { s.cancel(); done() }, 4000 + line.length * 130), end = () => { clearTimeout(guard); done() }; u.onend = u.onerror = end; stopNow = end; s.speak(u)
    })
  }
  if (mine === turn) busy = false
}

const Ear = () => (typeof window === 'undefined' ? undefined : (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition)
export const canListen = () => !!Ear()
/** Listens for one thing said. Gives an empty text if nothing was said or it was stopped. */
export function listen(heard: (t: string) => void): { said: Promise<string>; stop: () => void } {
  const r = new (Ear())(); r.lang = /^(en|sw)/i.test(navigator.language) ? navigator.language : 'en-GB'; r.interimResults = true; r.maxAlternatives = 1; let text = '', off = false
  const said = new Promise<string>((ok, no) => {
    r.onresult = (e: any) => { text = Array.from(e.results as ArrayLike<any>, (x) => x[0].transcript).join(' ').trim(); heard(text) }
    r.onerror = (e: any) => { if (off || e.error === 'no-speech' || e.error === 'aborted') return; no(new Error(/not-allowed|service-not-allowed|audio-capture/.test(e.error) ? 'Allow the microphone to talk, or type below.' : 'This browser could not hear you. Please type below.')) }
    r.onend = () => ok(off ? '' : text.slice(0, 1000)); r.start()
  })
  return { said, stop: () => { off = true; r.abort() } }
}
