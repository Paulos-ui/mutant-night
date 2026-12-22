import { setTimeout as sleep } from "node:timers/promises";

const MIN = 60_000;

/** Pause before the next try, by how many tries in a row have failed across the whole night. */
export const BACKOFF_MS = [0.5 * MIN, 5 * MIN, 15 * MIN, 30 * MIN, 60 * MIN];
const TRIES_PER_MUTANT = 3;

/**
 * Wrap the per-mutant handler so one bad mutant can't end the night.
 *
 * A mutant that keeps throwing is set aside for a person and the night moves on. When
 * different mutants fail one after another the trouble is the machine or the network, so
 * the pauses keep growing instead of burning through the list. Once BACKOFF_MS is used up
 * the error is rethrown: the night stops at that mutant and `resume` starts there.
 *
 * @param {(key: string) => Promise<object>} handle
 * @param {{ log: {event: Function}, recover: (key: string) => Promise<void>, setAside: (key: string, err: Error) => object, wait?: (ms: number) => Promise<void> }} deps
 */
export function keepGoing(handle, { log, recover, setAside, wait = sleep }) {
  let failedInARow = 0;
  return async (key) => {
    for (let attempt = 1; ; attempt++) {
      try {
        const rec = await handle(key);
        failedInARow = 0;
        return rec;
      } catch (err) {
        failedInARow++;
        log.event("mutant.error", { key, attempt, error: String(err?.stack ?? err).slice(0, 2000) });
        console.error(`mutant ${key} failed (try ${attempt}): ${err?.message ?? err}`);
        await recover(key);
        if (failedInARow > BACKOFF_MS.length) throw err;
        if (attempt >= TRIES_PER_MUTANT) {
          log.event("mutant.set-aside", { key, attempts: attempt });
          return setAside(key, err);
        }
        const ms = BACKOFF_MS[failedInARow - 1];
        log.event("night.wait", { key, seconds: ms / 1000 });
        await wait(ms);
      }
    }
  };
}
