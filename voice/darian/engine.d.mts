/** What src/player/english.ts uses of engine.mjs. */
export interface RenderOptions {
  profile: number[];
  style: number;
  seed: number;
}
export class Engine {
  constructor(wasm: Uint8Array, metadata: { peaks: number[] });
  info: unknown;
  weights(data: Uint8Array, bits: number, layout: [string, number][]): void;
  render(tokens: number[], stress: number[], options: RenderOptions): Float32Array;
}
