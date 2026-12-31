import { useEffect, useState } from "react";
import { Container } from "@/components/ui/layout";

const NEW_YEAR_EAT = Date.UTC(2027, 0, 1, 0, 0, 0) - 3 * 60 * 60 * 1000;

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

export default function VenusCityCountdownPage() {
  const [countdown, setCountdown] = useState<CountdownParts>(() => getCountdown());

  useEffect(() => {
    const timer = window.setInterval(() => setCountdown(getCountdown()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <main className="relative isolate min-h-[calc(100svh-68px)] overflow-hidden bg-[#050b18] text-white">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-32 top-[-10rem] size-[28rem] rounded-full bg-[#1555a8]/25 blur-[110px]" />
        <div className="absolute -right-28 bottom-[-12rem] size-[32rem] rounded-full bg-[#8b5cf6]/20 blur-[120px]" />
        <div className="absolute inset-0 opacity-[0.12]" style={{ backgroundImage: "linear-gradient(rgba(148,190,255,.24) 1px, transparent 1px), linear-gradient(90deg, rgba(148,190,255,.24) 1px, transparent 1px)", backgroundSize: "52px 52px" }} />
      </div>
      <Container className="relative flex min-h-[calc(100svh-68px)] items-center justify-center py-16 sm:py-24">
        <section className="mx-auto w-full max-w-5xl text-center">
          <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-[#7ba8e8]/30 bg-[#102443]/70 px-4 py-2 text-xs font-bold uppercase tracking-[0.24em] text-[#b8d4ff]">
            <span className="size-2 animate-pulse rounded-full bg-[#73b5ff]" />
            Venus City · The next chapter
          </div>
          <p className="mt-8 text-xs font-semibold uppercase tracking-[0.42em] text-[#8caedb]">Earth 3000 presents</p>
          <h1 className="mt-4 text-5xl font-black tracking-[-0.06em] text-white sm:text-7xl lg:text-8xl">
            VENUS <span className="bg-gradient-to-r from-[#9bc7ff] via-white to-[#c8a7ff] bg-clip-text text-transparent">CITY</span>
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-8 text-[#b8c8df] sm:text-lg">
            A new world is approaching. The countdown to a new year, a new horizon, and the beginning of Venus City.
          </p>
          <div className="mx-auto mt-12 grid max-w-4xl grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-5" role="group" aria-label="Countdown to midnight on 1 January 2027, East Africa Time">
            {UNITS.map(({ key, label }) => (
              <div key={key} className="rounded-2xl border border-[#6c91c6]/30 bg-[#0b1930]/80 px-3 py-6 shadow-[0_18px_60px_rgba(0,0,0,.24)] backdrop-blur sm:rounded-3xl sm:px-5 sm:py-9">
                <div className="font-mono text-5xl font-semibold tabular-nums tracking-[-0.06em] text-white sm:text-6xl lg:text-7xl" aria-hidden="true">
                  {pad(countdown[key])}
                </div>
                <div className="mt-3 text-[10px] font-bold uppercase tracking-[0.28em] text-[#8eadd8] sm:text-xs">{label}</div>
              </div>
            ))}
          </div>
          <p className="mt-8 text-sm font-medium text-[#b8c8df]" aria-live="polite">
            {countdown.complete ? "Happy New Year 2027 — the next chapter begins." : "Counting down to 1 January 2027 · 12:00 AM EAT (UTC+3)"}
          </p>
          <div className="mx-auto mt-10 h-px max-w-xs bg-gradient-to-r from-transparent via-[#789acb]/70 to-transparent" />
          <p className="mt-6 text-xs uppercase tracking-[0.22em] text-[#7892b7]">A world in the making · Powered by Venus</p>
          <p className="mt-5 text-sm text-[#8caedb]">
            Approved tester?{" "}
            <a href="/venus-city/world" className="font-semibold text-[#b8d4ff] underline underline-offset-4 hover:text-white">
              Sign in to Venus City
            </a>
          </p>
        </section>
      </Container>
    </main>
  );
}
