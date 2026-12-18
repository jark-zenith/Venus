/**
 * CSV export helpers. Cells that a spreadsheet could execute as a formula
 * (leading =, +, -, @, tab or carriage return) are prefixed with an
 * apostrophe; numbers stay numeric. Pure apart from downloadCsv().
 */

export interface CsvColumn {
  key: string;
  label: string;
  kind?: "text" | "number" | "timestamp";
}

const FORMULA_START = /^[=+\-@\t\r]/;
const FORMULA_AFTER_SPACE = /^\s+[=+\-@]/;

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "yes" : "no";
  let text = typeof value === "object" ? JSON.stringify(value) : String(value);
  if (FORMULA_START.test(text) || FORMULA_AFTER_SPACE.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text) || /^\s|\s$/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

const nairobiParts = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Nairobi",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "2026-12-15 14:05" in Nairobi time, or the original text if it is not a timestamp. */
export function nairobiTimestamp(value: unknown): string {
  if (typeof value !== "string" || !value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || !/T|\s\d{2}:/.test(value)) return value;
  const parts = Object.fromEntries(nairobiParts.formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

export function buildCsv(rows: ReadonlyArray<Record<string, unknown>>, columns: ReadonlyArray<CsvColumn>): string {
  const header = columns.map((column) => csvCell(column.label)).join(",");
  const lines = rows.map((row) =>
    columns
      .map((column) => {
        const value = row[column.key];
        if (column.kind === "timestamp") return csvCell(nairobiTimestamp(value));
        if (column.kind === "number") return csvCell(typeof value === "number" ? value : value === null || value === undefined ? "" : Number(value));
        return csvCell(value);
      })
      .join(","),
  );
  return [header, ...lines].join("\r\n") + "\r\n";
}

/** Columns for known keys first (in order), then any extra keys the rows carry. */
export function columnsFor(rows: ReadonlyArray<Record<string, unknown>>, known: ReadonlyArray<CsvColumn>): CsvColumn[] {
  const seen = new Set(known.map((column) => column.key));
  const extra: CsvColumn[] = [];
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!seen.has(key)) {
        seen.add(key);
        extra.push({ key, label: key.replace(/_/g, " ") });
      }
    }
  }
  return [...known, ...extra];
}

export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.replace(/[^a-z0-9._-]+/gi, "-");
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
