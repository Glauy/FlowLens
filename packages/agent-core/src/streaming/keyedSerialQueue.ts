/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Keyed serial execution queue.
 *
 * Tasks with the same key run one at a time; different keys may run in
 * parallel. `acquire` is useful for async generators that must hold a lock
 * across multiple yields; `run` is the convenient promise-based wrapper.
 */

export class KeyedSerialQueue {
  private readonly tails = new Map<string, Promise<void>>();

  async acquire(key: string): Promise<() => void> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    let releaseGate!: () => void;
    const gate = new Promise<void>(resolve => {
      releaseGate = resolve;
    });
    const tail = previous.then(
      () => gate,
      () => gate
    );
    this.tails.set(key, tail);

    await previous.catch(() => undefined);

    let released = false;
    return () => {
      if (released) return;
      released = true;
      releaseGate();
      void tail.finally(() => {
        if (this.tails.get(key) === tail) {
          this.tails.delete(key);
        }
      });
    };
  }

  async run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const release = await this.acquire(key);
    try {
      return await task();
    } finally {
      release();
    }
  }

  isBusy(key: string): boolean {
    return this.tails.has(key);
  }
}
