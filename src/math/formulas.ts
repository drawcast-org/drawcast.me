import type { Formula, Script } from "../shared/types.ts";
import type { FormulaCache } from "./typeset.ts";

/** Every formula the script draws, typeset and keyed by its LaTeX. */
export async function typesetFormulas(script: Script, cache?: FormulaCache): Promise<Record<string, Formula>> {
  const actions = script.steps.flatMap((s) => s.do ?? []);
  const specs = [...actions.flatMap((a) => a.add ?? []), ...actions.flatMap((a) => a.update ?? [])];
  const sources = specs.map((spec) => spec.tex).filter((tex): tex is string => !!tex);
  if (!sources.length) return {};
  const { typeset } = await import("../math/typeset.ts");
  return Object.fromEntries(sources.map((tex) => [tex, typeset(tex, cache)]));
}
