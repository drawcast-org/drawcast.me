/** What an action acts on, for the checker, the timeline and the page alike. */
import type { Action } from "./types.ts";

/** The ids an action draws, changes, removes, points at or sends along. */
export function actionIds(a: Action): string[] {
  const ids = (v: unknown) => [v].flat().filter((x): x is string => typeof x === "string");
  if (a.add) return [a.add].flat().map((spec) => spec.id);
  if (a.update) return [a.update].flat().flatMap((change) => ids(change.id));
  if (a.remove) return ids(a.remove);
  if (a.pulse) return ids(a.pulse);
  if (a.point) return ids(a.point);
  if (a.send) return ids(typeof a.send === "object" && !Array.isArray(a.send) ? a.send.along : a.send);
  if (a.camera && typeof a.camera === "object" && "fit" in a.camera && a.camera.fit !== "all") return a.camera.fit;
  return [];
}
