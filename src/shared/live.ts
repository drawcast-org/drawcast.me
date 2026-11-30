/** What the live server tells the live page, as JSON over Server-Sent Events. */
import type { Formula, Script, Step, StepAudio } from "./types.ts";

export interface LiveStep {
  /** the step written out in full, as the player takes it */
  step: Step;
  /** when its words are spoken: measured from its recording, or estimated; null for a silent step */
  timing: StepAudio | null;
  /** where the page fetches the step's recording, as WAV; null when it has none */
  sound: string | null;
}

export interface LiveMessage {
  /** Changes whenever the stream starts over. A page that has played another session reloads. */
  session: string;
  /** the stream's name, for the page's title */
  name: string;
  header: Pick<Script, "title" | "canvas" | "captions">;
  /** the index of the first of `steps` in the stream: the steps before it were sent already */
  from: number;
  steps: LiveStep[];
  /** image source -> data URL, for the images these steps draw */
  images: Record<string, string>;
  /** LaTeX -> formula, for the formulas these steps draw */
  math: Record<string, Formula>;
  /** what keeps the stream from going on, for whoever runs it; null when nothing does */
  problem: string | null;
}
