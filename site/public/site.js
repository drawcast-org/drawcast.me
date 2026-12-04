// Starts the video with sound, unless the visitor prefers reduced motion, switches between the two videos, and
// copies the connector URL. If the browser blocks sound, the video waits for the visitor to press play. It never
// starts muted.
const video = document.getElementById("video");
const button = document.getElementById("copy");
const prompt = document.getElementById("prompt").textContent;
const status = document.getElementById("status");

// The switch's links point at the video files, so it works without JavaScript. Here it swaps the video in place,
// and #how in the address opens the second one.
const tabs = [...document.querySelectorAll(".videos a")];
function choose(tab) {
  for (const t of tabs) {
    if (t === tab) t.setAttribute("aria-current", "true");
    else t.removeAttribute("aria-current");
  }
  if (video.src === tab.href) return;
  video.poster = tab.dataset.poster;
  video.src = tab.href;
  video.setAttribute("aria-label", tab.dataset.label);
}
for (const tab of tabs) {
  tab.addEventListener("click", (e) => {
    e.preventDefault();
    choose(tab);
    history.replaceState(null, "", tab.dataset.hash ? `#${tab.dataset.hash}` : location.pathname);
    video.play().catch(() => {});
  });
}
const linked = tabs.find((t) => t.dataset.hash && `#${t.dataset.hash}` === location.hash);
if (linked) choose(linked);

if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
  video.play().catch(() => {}); // the browser blocked it, so the visitor can press play
}

const label = button.textContent;
let reset;
button.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(prompt);
  } catch {
    window.prompt(button.dataset.manual, prompt); // copying is blocked, so show the text to copy by hand
    return;
  }
  clearTimeout(reset);
  button.textContent = status.textContent = button.dataset.copied;
  reset = setTimeout(() => {
    button.textContent = label;
    status.textContent = "";
  }, 4000);
});
