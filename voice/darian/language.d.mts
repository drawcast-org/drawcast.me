/** What src/player/english.ts uses of language.mjs. */
import type { Engine } from "./engine.mjs";

/** The words and marks of `text`; throws when there is nothing to read. */
export function words(text: string): string[];
export class English {
  static open(engine: Engine, lexicon: Uint8Array, config: unknown): Promise<English>;
  tokens(words: string[]): [tokens: number[], stress: number[]];
}
