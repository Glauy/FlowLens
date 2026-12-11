/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Guards token streaming against agent-native JSON envelopes.
 *
 * Many agent prompts ask the model to return `{"action":"final_answer", ...}`.
 * Streaming those raw tokens to the UI is noisy. The gate buffers until it can
 * decide whether the output is plain text or a JSON-looking envelope:
 *  - plain text  → buffered prefix + all following chunks stream normally
 *  - JSON / fence → everything is held so the caller can render a parsed
 *                   answer once instead of exposing raw JSON tokens
 */

export type StreamingTextGateMode = 'undecided' | 'stream' | 'hold';

export class StreamingTextGate {
  private buffer = '';
  private mode: StreamingTextGateMode = 'undecided';

  /** Returns text that is safe to emit now, or null while buffering. */
  push(delta: string): string | null {
    if (!delta) return null;
    if (this.mode === 'stream') return delta;

    this.buffer += delta;
    const trimmed = this.buffer.trimStart();
    if (!trimmed) return null;

    if (
      trimmed.startsWith('{') ||
      trimmed.startsWith('[') ||
      /^```json[\s\S]*/i.test(trimmed)
    ) {
      this.mode = 'hold';
      return null;
    }

    this.mode = 'stream';
    const output = this.buffer;
    this.buffer = '';
    return output;
  }

  /** Remaining buffered text and the final decision. */
  finish(): { text: string; mode: StreamingTextGateMode } {
    return { text: this.buffer, mode: this.mode };
  }

  get held(): boolean {
    return this.mode === 'hold';
  }
}
