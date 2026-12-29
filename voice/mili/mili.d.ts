/* tslint:disable */
/* eslint-disable */

export class Mili {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Samples of one frame.
     */
    hop(): number;
    /**
     * Adds the voice model in the GGUF file written where `reserve` pointed, and gives its place among those that are loaded.
     * `reserve` and `wasm_memory` are chibi-tts's exports.
     */
    load_voice(): number;
    /**
     * Adds the polyphone and pause model; without it the frontend reads by its rules alone.
     */
    load_yomi(gguf: Uint8Array | number[]): void;
    constructor();
    /**
     * The sentences of `text` as JSON: `[{symbols, tones, pinyin, symbol_spans}]`.
     */
    read(text: string): string;
    sample_rate(): number;
    /**
     * Speaks one sentence that `read` gave, with voice `who` of the model that `load_voice` called `model`.
     */
    speak(symbols: string[], tones: Uint8Array | number[], model: number, who: number, speed: number, pitch_shift: number, seed: number): Speech;
}

/**
 * One spoken sentence: its audio, and what the model chose for every token and frame.
 */
export class Speech {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    audio(): Float32Array;
    /**
     * Frames of each token.
     */
    durations(): Uint32Array;
    /**
     * Pitch of each frame in Hz, 0 where the frame is unvoiced.
     */
    f0(): Float32Array;
}

export class Synthesizer {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * The frames of each token in the last call.
     */
    durations(): Uint32Array;
    /**
     * The model in the GGUF file written where `reserve` pointed.
     */
    static from_reserved(): Synthesizer;
    /**
     * The samples of a frame.
     */
    hop(): number;
    /**
     * The most ids an utterance may have, edge tokens included.
     */
    max_tokens(): number;
    /**
     * Values of the pitch mark the model reads.
     */
    pitch_values(): number;
    sample_rate(): number;
    /**
     * The input symbols in id order, for js/frontend.js's reader.
     */
    symbols(): string[];
    /**
     * Audio at the model's sample rate. `noise` and `phase_white`, when not empty, replace the generated noise and the
     * white noise of the phase noise, for comparing with PyTorch. `timing` changes the frames of the tokens between their
     * prediction, at `speed`, and the rest of the model; what it throws, this throws. It must not call this Synthesizer.
     */
    synthesize(ids: Uint32Array | number[], stress: Uint32Array | number[], voice: number, speed: number, pitch_shift: number, pitch_range: number, seed: number, noise: Float32Array | number[], phase_white: Float32Array | number[], timing?: ((frames: Uint32Array) => Uint32Array) | null): Float32Array;
    /**
     * The voices' names, by the index `synthesize` takes.
     */
    voices(): string[];
}

/**
 * Tokenize mode.
 */
export enum TokenizeMode {
    /**
     * Default mode.
     */
    Default = 0,
    /**
     * Search mode.
     */
    Search = 1,
}

export function heap(): Float64Array;

export function reserve(length: number): number;

export function reset_peak(): void;

export function wasm_memory(): any;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_mili_free: (a: number, b: number) => void;
    readonly __wbg_speech_free: (a: number, b: number) => void;
    readonly __wbg_synthesizer_free: (a: number, b: number) => void;
    readonly heap: () => [number, number];
    readonly mili_hop: (a: number) => number;
    readonly mili_load_voice: (a: number) => [number, number, number];
    readonly mili_load_yomi: (a: number, b: number, c: number) => [number, number];
    readonly mili_new: () => number;
    readonly mili_read: (a: number, b: number, c: number) => [number, number, number, number];
    readonly mili_sample_rate: (a: number) => number;
    readonly mili_speak: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number) => [number, number, number];
    readonly reserve: (a: number) => [number, number, number];
    readonly reset_peak: () => void;
    readonly speech_audio: (a: number) => [number, number];
    readonly speech_durations: (a: number) => [number, number];
    readonly speech_f0: (a: number) => [number, number];
    readonly synthesizer_durations: (a: number) => [number, number];
    readonly synthesizer_from_reserved: () => [number, number, number];
    readonly synthesizer_hop: (a: number) => number;
    readonly synthesizer_max_tokens: (a: number) => number;
    readonly synthesizer_pitch_values: (a: number) => number;
    readonly synthesizer_sample_rate: (a: number) => number;
    readonly synthesizer_symbols: (a: number) => [number, number];
    readonly synthesizer_synthesize: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number, n: number, o: number) => [number, number, number, number];
    readonly synthesizer_voices: (a: number) => [number, number];
    readonly wasm_memory: () => any;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __externref_drop_slice: (a: number, b: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
