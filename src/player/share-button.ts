import { MAX_LINK, WATCH_PAGE, packRequest, type LiveRequest } from "./share.ts";

const icon = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
  <path d="m8.6 10.7 6.8-4.4m-6.8 7 6.8 4.4"/>
  <circle cx="6" cy="12" r="3"/><circle cx="18" cy="5" r="3"/><circle cx="18" cy="19" r="3"/>
</svg>`;

/** Binds the controls and returns a setter for the whiteboard currently available to share. */
export function bindShareButton(root: ParentNode, base: () => string) {
  const button = root.querySelector<HTMLButtonElement>(".dc-share")!;
  const feedback = root.querySelector<HTMLDivElement>(".dc-share-feedback")!;
  const status = root.querySelector<HTMLParagraphElement>(".dc-share-status")!;
  button.innerHTML = icon;
  let current: LiveRequest | null = null;
  let revision = 0;

  button.addEventListener("click", async () => {
    if (!current) return;
    const attempt = revision;
    const { script, images, math, output } = current;
    feedback.hidden = true;
    button.title = "Share";
    button.disabled = true;
    const visibility = "Anyone with the link can see this whiteboard.";
    try {
      const url = new URL(WATCH_PAGE, base());
      url.hash = await packRequest({ script, images, math, output });
      if (attempt !== revision) return;
      const link = url.href;
      if (link.length > MAX_LINK) {
        feedback.hidden = false;
        status.textContent = "This share link is too long. Shorten the whiteboard or use smaller images and try again.";
        return;
      }
      try {
        await navigator.clipboard.writeText(link);
        if (attempt !== revision) return;
        feedback.hidden = false;
        status.textContent = `Copied. ${visibility}`;
      } catch {
        if (attempt === revision) button.title = "Could not copy link";
      }
    } catch {
      if (attempt === revision) {
        feedback.hidden = false;
        status.textContent = "Could not create the share link.";
      }
    } finally {
      if (attempt === revision) button.disabled = false;
    }
  });

  return (request: LiveRequest | null) => {
    revision++;
    current = request;
    feedback.hidden = true;
    button.title = "Share";
    button.disabled = !request;
  };
}
