import { test } from "node:test";
import assert from "node:assert/strict";
import { withRetry } from "../src/lib/retry.ts";

test("returns the result at once when the first try works", async () => {
  let calls = 0;
  const v = await withRetry(async () => (++calls, "ok"), { tries: 3, delayMs: 0 });
  assert.equal(v, "ok");
  assert.equal(calls, 1);
});

test("tries again after a failure and returns the first success", async () => {
  let calls = 0;
  const v = await withRetry(
    async () => {
      if (++calls < 3) throw new Error("network");
      return "ok";
    },
    { tries: 3, delayMs: 0 },
  );
  assert.equal(v, "ok");
  assert.equal(calls, 3);
});

test("gives up after the last try and throws the last error", async () => {
  let calls = 0;
  await assert.rejects(
    withRetry(
      async () => {
        calls++;
        throw new Error(`fail ${calls}`);
      },
      { tries: 3, delayMs: 0 },
    ),
    /fail 3/,
  );
  assert.equal(calls, 3);
});

test("waits longer after each failure", async () => {
  const waits: number[] = [];
  await assert.rejects(
    withRetry(async () => { throw new Error("x"); }, { tries: 3, delayMs: 100, sleep: async (ms) => void waits.push(ms) }),
  );
  assert.deepEqual(waits, [100, 200]);
});

test("a supabase style error object counts as a failure too", async () => {
  let calls = 0;
  const v = await withRetry(
    async () => {
      calls++;
      return calls < 2 ? { data: null, error: { message: "timeout" } } : { data: [1], error: null };
    },
    { tries: 3, delayMs: 0, failed: (r) => !!r.error },
  );
  assert.deepEqual(v.data, [1]);
  assert.equal(calls, 2);
});
