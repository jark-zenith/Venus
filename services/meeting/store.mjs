import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { join } from "node:path";

/** Small JSON-file store. Writes are atomic (write temp + rename) and debounced. */
export function createStore(dir, name = "meetings.json") {
  const file = dir ? join(dir, name) : null;
  let data = { meetings: {}, attendance: {} };
  if (dir && existsSync(file)) {
    try { data = { ...data, ...JSON.parse(readFileSync(file, "utf8")) }; } catch { console.warn(`[store] ${file} unreadable; starting empty`); }
  }
  let timer = null;
  const flush = () => {
    timer = null;
    if (!dir) return;
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, JSON.stringify(data));
    renameSync(tmp, file);
  };
  return {
    data,
    save() { if (!timer) timer = setTimeout(flush, 150); },
    flush() { if (timer) clearTimeout(timer); flush(); },
  };
}
