import { scriptHeading } from "./heading.ts";
import { MAX_LINK, unpackRequest } from "./share.ts";
import { playerStyles } from "./styles.ts";

const styles = document.createElement("style");
styles.textContent = playerStyles;
document.head.prepend(styles);
Object.assign(window, { EXCALIDRAW_ASSET_PATH: "/player/" });

const { play, showWatchError } = await import("./live.ts");

// Pasting another watch link into this tab changes only the fragment.
window.addEventListener("hashchange", () => location.reload());
const fragment = location.hash.slice(1);
if (!fragment) {
  showWatchError("This Drawcast link is missing its whiteboard. Ask the sender to copy the full share link.");
} else {
  try {
    if (location.href.length > MAX_LINK) throw new Error("Link is too long");
    const { script, images, math, output } = await unpackRequest(fragment);
    if (
      script.drawcast !== 1 ||
      !Number.isSafeInteger(output.width) || output.width <= 0 ||
      !Number.isSafeInteger(output.height) || output.height <= 0 ||
      !images || !math
    ) throw new Error("Invalid whiteboard");
    const heading = scriptHeading(script);
    if (heading) {
      document.getElementById("title")!.textContent = heading;
      document.title = `${heading} | Drawcast`;
    }
    await play({ script, images, math, output });
  } catch {
    showWatchError("This Drawcast link is invalid or incomplete. Ask the sender to copy the full share link again.");
  }
}
