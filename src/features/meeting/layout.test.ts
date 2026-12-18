import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CAPACITY, MAX_CAPACITY, MIN_CAPACITY, clampCapacity, fitGuests, seatLayout } from "./layout.ts";

describe("clampCapacity", () => {
  it("keeps the host-adjustable capacity between 2 and 20", () => {
    assert.equal(clampCapacity(0), MIN_CAPACITY);
    assert.equal(clampCapacity(-5), MIN_CAPACITY);
    assert.equal(clampCapacity(1), MIN_CAPACITY);
    assert.equal(clampCapacity(21), MAX_CAPACITY);
    assert.equal(clampCapacity(500), MAX_CAPACITY);
    assert.equal(clampCapacity(MAX_CAPACITY), 20);
  });

  it("rounds to whole seats and falls back for bad input", () => {
    assert.equal(clampCapacity(7.6), 8);
    assert.equal(clampCapacity(Number.NaN), DEFAULT_CAPACITY);
    assert.equal(clampCapacity(Number.POSITIVE_INFINITY), DEFAULT_CAPACITY);
  });
});

describe("seatLayout", () => {
  it("creates exactly one seat per unit of capacity for every allowed size", () => {
    for (let cap = MIN_CAPACITY; cap <= MAX_CAPACITY; cap++) {
      assert.equal(seatLayout(cap).seats.length, cap, `capacity ${cap}`);
    }
  });

  it("never places two people on the same spot", () => {
    for (let cap = MIN_CAPACITY; cap <= MAX_CAPACITY; cap++) {
      const keys = seatLayout(cap).seats.map((s) => `${s.x.toFixed(3)},${s.z.toFixed(3)}`);
      assert.equal(new Set(keys).size, keys.length, `capacity ${cap}`);
    }
  });

  it("keeps every seat beside the table, not inside it or outside the room", () => {
    for (let cap = MIN_CAPACITY; cap <= MAX_CAPACITY; cap++) {
      const { seats, tableLength } = seatLayout(cap);
      for (const s of seats) {
        assert.ok(Math.abs(s.x) <= tableLength / 2 + 1, `x ${s.x} out of range at ${cap}`);
        assert.ok(Math.abs(s.z) <= 2, `z ${s.z} out of range at ${cap}`);
      }
    }
  });

  it("puts an odd seat at the head of the table", () => {
    const { seats, tableLength } = seatLayout(7);
    const head = seats.filter((s) => s.z === 0);
    assert.equal(head.length, 1);
    assert.ok(head[0].x > tableLength / 2);
  });
});

describe("fitGuests", () => {
  const guests = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `g${i}` }));

  it("keeps everyone when the room still has space", () => {
    const { kept, removed } = fitGuests(guests(5), 12);
    assert.equal(kept.length, 5);
    assert.equal(removed.length, 0);
  });

  it("reserves one seat for the host and removes the latest arrivals first", () => {
    const { kept, removed } = fitGuests(guests(10), 6);
    assert.equal(kept.length, 5);
    assert.deepEqual(removed.map((g) => g.id), ["g5", "g6", "g7", "g8", "g9"]);
  });

  it("handles a capacity of two with a full room", () => {
    const { kept, removed } = fitGuests(guests(3), 2);
    assert.equal(kept.length, 1);
    assert.equal(removed.length, 2);
  });
});
