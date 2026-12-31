import { useEffect, useState } from "react";
import { Container } from "@/components/ui/layout";

const NEW_YEAR_EAT = Date.UTC(2027, 0, 1, 0, 0, 0) - 3 * 60 * 60 * 1000;
const EVENT_URL = "https://www.claudekenya.org/events/nairobi-claude-impact-lab-season-finale-my1lnmnu";
const POSTER_URL = "https://wqjtoljjntwvtxfbyfgw.supabase.co/storage/v1/object/public/cck-bucket/events/1798119048897-season-finale-2026-12.png";

interface CountdownParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  complete: boolean;
}

function getCountdown(now = Date.now()): CountdownParts {
  const remaining = Math.max(0, NEW_YEAR_EAT - now);
  const totalSeconds = Math.floor(remaining / 1000);
  return {
    days: Math.floor(totalSeconds / 86_400),
    hours: Math.floor((totalSeconds % 86_400) / 3_600),
    minutes: Math.floor((totalSeconds % 3_600) / 60),
    seconds: totalSeconds % 60,
    complete: remaining === 0,
  };
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

const UNITS: ReadonlyArray<{ key: keyof Omit<CountdownParts, "complete">; label: string }> = [
  { key: "days", label: "Days" },
  { key: "hours", label: "Hours" },
  { key: "minutes", label: "Minutes" },
  { key: "seconds", label: "Seconds" },
];

const SCHEDULE = [
  { time: "4:00 PM", title: "Doors open", detail: "Arrive, settle in and get ready to build." },
  { time: "5:00 PM", title: "Build night begins", detail: "Start your solo Claude-powered project." },
  { time: "Before midnight", title: "Top 15 pitches", detail: "Two-minute demos, judging and the winner announcement." },
  { time: "12:00 AM", title: "Welcome 2027", detail: "Celebrate the new year together." },
  { time: "8:00 AM", title: "Doors close", detail: "The overnight build night wraps up." },
];

export default function VenusCityCountdownPage() {
  const [countdown, setCountdown] = useState<CountdownParts>(() => getCountdown());

  useEffect(() => {
    const timer = window.setInterval(() => setCountdown(getCountdown()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <main className="min-h-[calc(100svh-68px)] bg-[#fffdf9] text-[#201b18]">
      <section className="relative overflow-hidden border-b border-[#eaded5] bg-[#fffaf5]">
        <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-32 size-[28rem] rounded-full bg-[#e47b5c]/10 blur-3xl" />
        <Container className="relative py-10 sm:py-14 lg:py-20">
          <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
            <a href={EVENT_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-3 text-sm font-semibold tracking-tight text-[#34231d]">
              <span className="grid size-10 place-items-center rounded-full bg-[#e47b5c] text-white" aria-hidden="true">
                <svg viewBox="0 0 40 40" className="size-7" fill="none">
                  <path d="M20 3v34M3 20h34M8 8l24 24M32 8 8 32M13 4l14 32M27 4 13 36M4 13l32 14M4 27 36 13" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
                </svg>
              </span>
              <span><span className="block text-[10px] font-bold uppercase tracking-[.24em] text-[#a65b43]">Claude Community Kenya</span><span className="text-lg">Nairobi Impact Lab</span></span>
            </a>
            <span className="inline-flex items-center gap-2 rounded-full border border-[#d9a18d] bg-white px-3 py-2 text-[11px] font-bold uppercase tracking-[.18em] text-[#a64f36]">
              <span className="size-2 animate-pulse rounded-full bg-[#d66e50]" />
              Build night · 31 Dec
            </span>
          </div>

          <div className="grid items-center gap-10 lg:grid-cols-[1.05fr_.95fr] lg:gap-16">
            <div>
              <p className="text-xs font-bold uppercase tracking-[.28em] text-[#a65b43]">The last build night of 2026</p>
              <h1 className="mt-4 max-w-3xl font-serif text-5xl leading-[.98] tracking-[-.045em] text-[#1d1916] sm:text-6xl lg:text-7xl">
                Build something that takes you into <span className="text-[#d66e50]">2027.</span>
              </h1>
              <p className="mt-6 max-w-xl text-base leading-8 text-[#62564f] sm:text-lg">
                One night. One personal problem. One thing built with Claude to make your next year better.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <a href={EVENT_URL} target="_blank" rel="noreferrer" className="inline-flex min-h-12 items-center justify-center rounded-full bg-[#d66e50] px-6 text-sm font-bold text-white transition hover:bg-[#b9553b]">
                  View event details <span aria-hidden="true" className="ml-2">↗</span>
                </a>
                <span className="text-sm font-medium text-[#76675f]">Free entry · Any Claude plan</span>
              </div>
              <div className="mt-10 grid max-w-xl grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border border-[#eaded5] bg-white p-4">
                  <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#a65b43]">Date</p>
                  <p className="mt-2 text-lg font-semibold">31 Dec 2026</p>
                </div>
                <div className="rounded-2xl border border-[#eaded5] bg-white p-4">
                  <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#a65b43]">Time</p>
                  <p className="mt-2 text-lg font-semibold">5 PM – 8 AM</p>
                </div>
                <div className="col-span-2 rounded-2xl border border-[#eaded5] bg-white p-4 sm:col-span-1">
                  <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#a65b43]">Location</p>
                  <p className="mt-2 text-lg font-semibold">Nairobi, Kenya</p>
                </div>
              </div>
            </div>

            <div className="relative mx-auto w-full max-w-[520px]">
              <div className="absolute -inset-3 rotate-2 rounded-[2rem] bg-[#e47b5c]/15" aria-hidden="true" />
              <div className="relative overflow-hidden rounded-[1.7rem] border border-[#e8d7cd] bg-white p-2 shadow-[0_24px_70px_rgba(77,48,34,.13)]">
                <img src={POSTER_URL} alt="Claude Community Kenya — Nairobi Impact Lab: New Year's Eve Build Night, 31 December" className="aspect-square w-full rounded-[1.25rem] object-cover" />
                <div className="flex items-center justify-between gap-3 px-3 py-4 sm:px-5">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[.2em] text-[#a65b43]">Nairobi · Hackathon</p>
                    <p className="mt-1 font-serif text-xl">Season Finale</p>
                  </div>
                  <span className="rounded-full bg-[#fff1eb] px-3 py-2 text-xs font-bold text-[#a64f36]">FREE</span>
                </div>
              </div>
            </div>
          </div>
        </Container>
      </section>

      <Container className="py-12 sm:py-16">
        <section aria-labelledby="countdown-title" className="overflow-hidden rounded-[2rem] bg-[#211c19] px-5 py-8 text-white sm:px-10 sm:py-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[.28em] text-[#efad98]">The midnight moment</p>
              <h2 id="countdown-title" className="mt-2 font-serif text-3xl sm:text-4xl">Hello, 2027.</h2>
              <p className="mt-2 text-sm text-[#d6c9c2]">Counting down to midnight · East Africa Time (UTC+3)</p>
            </div>
            <p className="text-xs font-semibold uppercase tracking-[.2em] text-[#efad98]">Nairobi · 31 Dec → 1 Jan</p>
          </div>
          <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4" role="group" aria-label="Countdown to midnight on 1 January 2027, East Africa Time">
            {UNITS.map(({ key, label }) => (
              <div key={key} className="rounded-2xl border border-white/15 bg-white/[.06] px-3 py-5 text-center sm:py-7">
                <div className="font-mono text-5xl font-semibold tabular-nums tracking-[-.07em] text-white sm:text-6xl">{pad(countdown[key])}</div>
                <div className="mt-2 text-[10px] font-bold uppercase tracking-[.24em] text-[#efad98]">{label}</div>
              </div>
            ))}
          </div>
          <p className="mt-6 text-center text-sm font-medium text-[#f0d8ce]" aria-live="polite">
            {countdown.complete ? "Happy New Year 2027 — the next chapter begins." : "The winner is named before midnight. Then we welcome 2027 together."}
          </p>
          <p className="mt-4 text-center text-sm text-[#d6c9c2]">
            Approved Venus City tester?{" "}
            <a href="/venus-city/world" className="font-semibold text-white underline underline-offset-4 hover:text-[#efad98]">
              Sign in
            </a>
          </p>
        </section>

        <section className="mt-14 grid gap-10 lg:grid-cols-[.85fr_1.15fr]">
          <div>
            <p className="text-xs font-bold uppercase tracking-[.25em] text-[#a65b43]">Your build brief</p>
            <h2 className="mt-3 font-serif text-4xl tracking-[-.035em]">Bring a problem. Leave with a build.</h2>
            <p className="mt-4 leading-7 text-[#62564f]">This is a solo build night. Bring your laptop, charger and one problem that has been bothering you. Build the solution yourself with Claude.</p>
            <div className="mt-6 rounded-2xl border border-[#eaded5] bg-[#fffaf5] p-5">
              <p className="text-xs font-bold uppercase tracking-[.2em] text-[#a65b43]">What to expect</p>
              <ul className="mt-4 space-y-3 text-sm leading-6 text-[#514740]">
                <li><span className="mr-2 text-[#d66e50]">✳</span>Solo projects — no teams.</li>
                <li><span className="mr-2 text-[#d66e50]">✳</span>Nyama choma while you build.</li>
                <li><span className="mr-2 text-[#d66e50]">✳</span>Any Claude plan works, including Free.</li>
                <li><span className="mr-2 text-[#d66e50]">✳</span>Winner receives one month of Claude Max.</li>
              </ul>
            </div>
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-[.25em] text-[#a65b43]">The night, roughly</p>
            <div className="mt-4 divide-y divide-[#eee2da] border-y border-[#eee2da]">
              {SCHEDULE.map((item) => (
                <div key={item.time} className="grid gap-2 py-4 sm:grid-cols-[130px_1fr] sm:gap-5">
                  <p className="text-xs font-bold uppercase tracking-[.12em] text-[#a65b43]">{item.time}</p>
                  <div><h3 className="font-semibold text-[#28211d]">{item.title}</h3><p className="mt-1 text-sm leading-6 text-[#75675f]">{item.detail}</p></div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="mt-14 rounded-[1.75rem] border border-[#eaded5] bg-[#fffaf5] p-6 sm:p-8">
          <div className="grid gap-6 md:grid-cols-[1fr_auto] md:items-center">
            <div>
              <p className="text-xs font-bold uppercase tracking-[.24em] text-[#a65b43]">Where to find the build night</p>
              <h2 className="mt-2 font-serif text-3xl">Hackhouse Africa</h2>
              <p className="mt-2 text-sm leading-6 text-[#62564f]">124 Manyani East Road, Nairobi · Thursday 31 December, 5 PM to Friday 1 January, 8 AM EAT.</p>
              <p className="mt-3 text-sm font-semibold text-[#a64f36]">Entry is free. Event spots are approved from registrations.</p>
            </div>
            <a href={EVENT_URL} target="_blank" rel="noreferrer" className="inline-flex min-h-12 items-center justify-center rounded-full border border-[#d8a18e] px-6 text-sm font-bold text-[#a64f36] transition hover:bg-[#f8e8e0]">Event page ↗</a>
          </div>
        </section>
        <p className="mt-10 text-center text-xs text-[#94847a]">Claude is a trademark of Anthropic PBC. Claude Community Kenya is an independent, volunteer-run community.</p>
      </Container>
    </main>
  );
}
