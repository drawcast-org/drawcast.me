// The home page: copies the connector URL, draws the hand-drawn strokes as they scroll into view, previews the
// thirteen short films, and keeps two films from talking at once. Nothing here plays a film with sound by itself.
const address = "https://drawcast.me/mcp";
const said = document.getElementById("said");
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

// Each control keeps its own label and puts it back after four seconds. A blocked copy never claims to have worked:
// it selects the address on the page and says to copy it by hand.
let quiet;
function say(text, ms) {
  clearTimeout(quiet);
  said.textContent = text;
  quiet = setTimeout(() => { said.textContent = ""; }, ms);
}
for (const button of document.querySelectorAll("[data-copy]")) {
  const label = button.textContent;
  let reset;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(address);
    } catch {
      const shown = document.querySelector(".address");
      getSelection().selectAllChildren(shown);
      say(`${said.dataset.manual} ${address}`, 12000);
      return;
    }
    clearTimeout(reset);
    button.style.minWidth = `${button.offsetWidth}px`; // the shorter word must not make the control jump
    button.textContent = button.dataset.done;
    say(said.dataset.copied, 4000);
    reset = setTimeout(() => { button.textContent = label; }, 4000);
  });
}

// Strokes draw themselves once, when their part of the page is first seen.
const marked = document.querySelectorAll("[data-seen]");
if (calm || !("IntersectionObserver" in window)) {
  for (const part of marked) part.classList.add("seen");
} else {
  const watch = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add("seen");
      watch.unobserve(entry.target);
    }
  }, { threshold: 0.3 });
  for (const part of marked) watch.observe(part);
}

// A tile previews its film without sound: while the pointer is over it, or switched on and off by a press. Its
// film only loads then.
const tiles = [...document.querySelectorAll(".tile")];
function preview(tile, on) {
  const video = tile.querySelector("video");
  tile.setAttribute("aria-pressed", String(on));
  if (!on) { video.pause(); return; }
  for (const other of tiles) if (other !== tile && other.getAttribute("aria-pressed") === "true") preview(other, false);
  if (!video.src) video.src = tile.dataset.film;
  video.play().catch(() => {});
}
const hovers = !calm && matchMedia("(hover: hover)").matches;
for (const tile of tiles) {
  tile.addEventListener("click", (event) => {
    if (hovers && event.detail > 0) return; // a mouse is already over it, so its preview is already playing
    preview(tile, tile.getAttribute("aria-pressed") !== "true");
  });
  if (!hovers) continue;
  tile.addEventListener("pointerenter", () => preview(tile, true));
  tile.addEventListener("pointerleave", () => preview(tile, false));
}

// A film shows its drawing with a play button and nothing over it. The browser's own controls come when it starts.
// Only one film with sound plays at a time.
const films = document.querySelectorAll(".film video");
for (const film of films) {
  const play = film.nextElementSibling;
  film.controls = false;
  play.hidden = false;
  const start = () => { play.hidden = true; film.controls = true; };
  play.addEventListener("click", () => { start(); film.play().catch(() => {}); });
  film.addEventListener("play", start);
  film.addEventListener("play", () => {
    for (const other of films) if (other !== film) other.pause();
  });
}
