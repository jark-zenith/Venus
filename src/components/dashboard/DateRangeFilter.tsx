import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { Segmented } from "@/components/ui/layout";
import { customRange, nairobiDay, presetRange, RANGE_PRESETS, rangeFromStored, type DateRange, type RangePreset } from "./date-range";

const STORAGE_KEY = "venus_admin_range_v1";
const listeners = new Set<(range: DateRange) => void>();

function readStored(): DateRange {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    return rangeFromStored(raw ? JSON.parse(raw) : null);
  } catch {
    return presetRange("30d");
  }
}

/** Dashboard date range shared by every analytics page in this browser tab. */
export function useDateRange(): [DateRange, (range: DateRange) => void] {
  const [range, setRangeState] = useState<DateRange>(readStored);

  useEffect(() => {
    listeners.add(setRangeState);
    return () => {
      listeners.delete(setRangeState);
    };
  }, []);

  const setRange = useCallback((next: DateRange) => {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ preset: next.preset, fromDay: next.fromDay, toDay: next.toDay }));
    } catch {
      // Storage may be unavailable; the range still applies to this page.
    }
    listeners.forEach((listener) => listener(next));
  }, []);

  return [range, setRange];
}

/**
 * The one filter row above a dashboard: presets first, custom range behind
 * the last option. Every chart, tile and table below uses the same range.
 */
export function DateRangeFilter({ range, onChange }: { range: DateRange; onChange: (range: DateRange) => void }) {
  const [mode, setMode] = useState<RangePreset>(range.preset);
  const [fromDay, setFromDay] = useState(range.fromDay);
  const [toDay, setToDay] = useState(range.toDay);
  const [error, setError] = useState<string | null>(null);
  const today = nairobiDay();

  useEffect(() => {
    setMode(range.preset);
    setFromDay(range.fromDay);
    setToDay(range.toDay);
  }, [range.preset, range.fromDay, range.toDay]);

  const choose = (preset: RangePreset) => {
    setMode(preset);
    setError(null);
    if (preset !== "custom") onChange(presetRange(preset));
  };

  const apply = () => {
    const next = customRange(fromDay, toDay);
    if (typeof next === "string") {
      setError(next);
      return;
    }
    setError(null);
    onChange(next);
  };

  return (
    <div className="flex flex-wrap items-end gap-3">
      <Segmented label="Date range" value={mode} options={RANGE_PRESETS} onChange={choose} />
      {mode === "custom" ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            apply();
          }}
        >
          <label className="grid gap-1 text-xs font-semibold text-mut">
            From
            <Input type="date" className="h-9 w-[160px] text-sm" value={fromDay} max={today} onChange={(event) => setFromDay(event.target.value)} required />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-mut">
            To
            <Input type="date" className="h-9 w-[160px] text-sm" value={toDay} max={today} onChange={(event) => setToDay(event.target.value)} required />
          </label>
          <Button type="submit" size="sm" variant="secondary">
            Apply
          </Button>
        </form>
      ) : null}
      <p className="w-full text-xs text-mut sm:w-auto sm:pb-2" aria-live="polite">
        {error ? <span className="font-medium text-er">{error}</span> : <>Showing {range.preset === "custom" ? range.label : range.label.toLowerCase()} · Nairobi time (EAT)</>}
      </p>
    </div>
  );
}
