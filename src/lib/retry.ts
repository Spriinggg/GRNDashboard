// Tries a request again when it fails, waiting a little longer each time. A request that fails once because of a slow or dropped
// connection should not leave a page with half its days. It imports nothing, so it can be tested on its own (tests/retry.test.ts).

export async function withRetry<T>(
  run: () => Promise<T>,
  opts: { tries?: number; delayMs?: number; sleep?: (ms: number) => Promise<void>; failed?: (result: T) => boolean } = {},
): Promise<T> {
  const tries = Math.max(1, opts.tries ?? 3);
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      const result = await run();
      // A result that carries an error (the Supabase client returns one instead of throwing) counts as a failure.
      if (!opts.failed?.(result)) return result;
      last = result;
      if (i === tries - 1) return result; // the caller reads the error from the last result
    } catch (e) {
      last = e;
      if (i === tries - 1) throw e;
    }
    await sleep((opts.delayMs ?? 400) * 2 ** i);
  }
  throw last;
}
