import type { Track } from "./audio";
import { setTimeout as delay } from "node:timers/promises";
type Loader = (track: Track, signal: AbortSignal) => Promise<Buffer>;
type Slot = {
  track: Track;
  controller: AbortController;
  promise: Promise<Buffer>;
};
export class AudioBuffer {
  private next?: Slot;
  constructor(private load: Loader) {}
  private async fetch(t: Track, signal: AbortSignal) {
    try {
      return await this.load(t, signal);
    } catch (e) {
      const err = e as NodeJS.ErrnoException;
      if (
        t.local ||
        signal.aborted ||
        !(
          /^(EAI_AGAIN|ECONNRESET|ETIMEDOUT)$/.test(err.code ?? "") ||
          /^Нет соединения с/.test(err.message)
        )
      )
        throw e;
      await delay(800, undefined, { signal });
      return this.load(t, signal);
    }
  }
  prepare(track?: Track) {
    if (this.next?.track === track) return;
    this.next?.controller.abort();
    this.next = undefined;
    if (!track) return;
    const controller = new AbortController();
    const promise = this.fetch(track, controller.signal);
    this.next = { track, controller, promise };
    void promise.catch(() => {
      if (this.next?.controller === controller) this.next = undefined;
    });
  }
  async take(t: Track, signal: AbortSignal) {
    const slot = this.next;
    if (!slot || slot.track !== t) return this.fetch(t, signal);
    this.next = undefined;
    const cancel = () => slot.controller.abort();
    signal.addEventListener("abort", cancel, { once: true });
    try {
      return await slot.promise;
    } finally {
      signal.removeEventListener("abort", cancel);
    }
  }
}
