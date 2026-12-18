import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildCsv, columnsFor, csvCell, nairobiTimestamp } from "./csv.ts";

describe("admin CSV export", () => {
  it("neutralises spreadsheet formulas in text cells", () => {
    assert.equal(csvCell("=HYPERLINK(\"http://x\")"), "\"'=HYPERLINK(\"\"http://x\"\")\"");
    assert.equal(csvCell("+254712345678"), "'+254712345678");
    assert.equal(csvCell("-1+1"), "'-1+1");
    assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
    assert.equal(csvCell("\tcmd"), "'\tcmd");
    assert.equal(csvCell("  =1+1"), "'  =1+1");
  });

  it("keeps numbers numeric and quotes separators", () => {
    assert.equal(csvCell(-500), "-500");
    assert.equal(csvCell(48000), "48000");
    assert.equal(csvCell("Otieno, Studio"), "\"Otieno, Studio\"");
    assert.equal(csvCell("line one\nline two"), "\"line one\nline two\"");
    assert.equal(csvCell(null), "");
    assert.equal(csvCell(true), "yes");
  });

  it("formats timestamps in Nairobi time", () => {
    assert.equal(nairobiTimestamp("2026-12-15T09:30:00Z"), "2026-12-15 12:30");
    assert.equal(nairobiTimestamp("2026-12-15"), "2026-12-15");
    assert.equal(nairobiTimestamp(null), "");
  });

  it("builds rows in column order with CRLF line endings", () => {
    const rows = [{ reference: "VENUSQ-1", amount_kes: 48000, paid_at: "2026-12-01T21:15:00Z", note: "=cmd" }];
    const columns = columnsFor(rows, [
      { key: "paid_at", label: "Paid (EAT)", kind: "timestamp" },
      { key: "reference", label: "Reference" },
      { key: "amount_kes", label: "Amount (KES)", kind: "number" },
    ]);
    assert.deepEqual(columns.map((column) => column.key), ["paid_at", "reference", "amount_kes", "note"]);
    assert.equal(buildCsv(rows, columns), "Paid (EAT),Reference,Amount (KES),note\r\n2026-12-02 00:15,VENUSQ-1,48000,'=cmd\r\n");
  });
});
