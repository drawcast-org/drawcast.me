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

// A film shows its drawing with one Play, with sound button and nothing else over it. Once started, it has a slim
// bar of its own: play and pause, a seek track, the time, sound and full screen. The bar stays while the film is
// paused and hides while it plays, so it never covers the captions drawn into the film. Only one film plays at a time.
// Without JavaScript, the films keep the browser's own controls.
const zh = document.documentElement.lang.startsWith("zh");
const words = zh
  ? { start: "播放，有声", play: "播放", pause: "暂停", mute: "静音", unmute: "取消静音", full: "全屏", exit: "退出全屏", seek: "进度" }
  : { start: "Play, with sound", play: "Play", pause: "Pause", mute: "Mute", unmute: "Unmute", full: "Full screen", exit: "Exit full screen", seek: "Seek" };
const icons = {
  play: '<path d="M7 4.6v14.8a1 1 0 0 0 1.5.9l12.3-7.4a1 1 0 0 0 0-1.8L8.5 3.7A1 1 0 0 0 7 4.6Z"/>',
  pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
  sound: '<path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/>',
  muted: '<path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="m22 9-6 6M16 9l6 6"/>',
  full: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
  exit: '<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>',
};
const icon = (name, solid) =>
  `<svg class="i-${name}" viewBox="0 0 24 24" aria-hidden="true"${solid ? "" : ' fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'}>${icons[name]}</svg>`;
const clock = (s) => {
  const t = Math.max(0, Math.floor(s || 0));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

const films = [...document.querySelectorAll(".film video")];
for (const film of films) {
  const stage = film.parentElement;
  film.controls = false;
  stage.classList.add("player");
  stage.dataset.state = "paused";
  stage.tabIndex = 0;
  stage.setAttribute("role", "group");
  stage.setAttribute("aria-label", film.getAttribute("aria-label"));
  stage.setAttribute("aria-keyshortcuts", "Space K J L ArrowLeft ArrowRight ArrowUp ArrowDown Home End M F");
  stage.insertAdjacentHTML("beforeend", `
    <span class="wash" aria-hidden="true"></span>
    <span class="ring" aria-hidden="true"></span>
    <button class="big" type="button">${icon("play", true)}<span>${words.start}</span></button>
    <div class="bar" inert>
      <button class="toggle" type="button" aria-label="${words.play}" title="${words.play} (Space)">${icon("play", true)}${icon("pause", true)}</button>
      <input class="seek" type="range" min="0" max="0" step="0.1" value="0" aria-label="${words.seek}">
      <span class="time">0:00 / 0:00</span>
      <button class="sound" type="button" aria-label="${words.mute}" title="${words.mute} (M)">${icon("sound")}${icon("muted")}</button>
      <button class="full" type="button" aria-label="${words.full}" title="${words.full} (F)">${icon("full")}${icon("exit")}</button>
    </div>`);
  const big = stage.querySelector(".big");
  const ring = stage.querySelector(".ring");
  const bar = stage.querySelector(".bar");
  const toggle = bar.querySelector(".toggle");
  const seek = bar.querySelector(".seek");
  const time = bar.querySelector(".time");
  const sound = bar.querySelector(".sound");
  const full = bar.querySelector(".full");

  const show = () => {
    const at = clock(film.currentTime), of = clock(film.duration);
    time.textContent = `${at} / ${of}`;
    seek.value = film.currentTime;
    seek.setAttribute("aria-valuetext", `${at} / ${of}`);
    seek.style.setProperty("--p", `${film.duration ? (film.currentTime / film.duration) * 100 : 0}%`);
  };
  let frame;
  const follow = () => { show(); frame = requestAnimationFrame(follow); };

  const flash = () => {
    if (calm) return;
    ring.animate([{ opacity: 0.5, transform: "scale(1)" }, { opacity: 0, transform: "scale(1.6)" }], { duration: 450, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
  };
  const flip = () => {
    flash();
    if (film.paused || film.ended) film.play().catch(() => {});
    else film.pause();
  };

  // The bar wakes on a mouse move and sleeps two seconds after the last one, or when the mouse leaves. A finger wakes
  // it each time it lifts. A finger also leaves each time it lifts, just before its click, so only a mouse leaving
  // puts the bar to sleep.
  let sleep;
  const wake = () => {
    stage.classList.add("awake");
    clearTimeout(sleep);
    sleep = setTimeout(() => stage.classList.remove("awake"), 2000);
  };
  stage.addEventListener("pointermove", (event) => { if (event.pointerType === "mouse") wake(); });
  stage.addEventListener("pointerup", (event) => { if (event.pointerType !== "mouse") wake(); });
  stage.addEventListener("pointerleave", (event) => {
    if (event.pointerType !== "mouse") return;
    clearTimeout(sleep);
    stage.classList.remove("awake");
  });

  // A click or a tap on the film plays or pauses it. A double-click goes full screen, but two quick taps only pause
  // and play again: a phone would otherwise jump to full screen whenever a tap seemed slow to answer.
  let touch = false;
  film.addEventListener("pointerdown", (event) => { touch = event.pointerType !== "mouse"; });
  film.addEventListener("click", () => {
    stage.focus({ preventScroll: true });
    flip();
  });
  film.addEventListener("dblclick", () => { if (!touch) full.click(); });
  big.addEventListener("click", () => {
    if (document.activeElement === big) stage.focus({ preventScroll: true });
    flip();
  });
  toggle.addEventListener("click", flip);

  film.addEventListener("play", () => {
    for (const other of films) if (other !== film) other.pause();
    stage.classList.add("begun");
    stage.dataset.state = "playing";
    big.inert = true;
    bar.inert = false;
    big.setAttribute("aria-label", words.play);
    toggle.setAttribute("aria-label", words.pause);
    toggle.title = `${words.pause} (Space)`;
    cancelAnimationFrame(frame);
    follow();
  });
  film.addEventListener("pause", () => {
    stage.dataset.state = "paused";
    big.inert = false;
    toggle.setAttribute("aria-label", words.play);
    toggle.title = `${words.play} (Space)`;
    cancelAnimationFrame(frame);
    show();
  });
  film.addEventListener("loadedmetadata", () => { seek.max = film.duration; show(); });
  film.addEventListener("seeked", show);

  seek.addEventListener("input", () => { film.currentTime = Number(seek.value); show(); wake(); });

  sound.addEventListener("click", () => { film.muted = !film.muted; });
  film.addEventListener("volumechange", () => {
    stage.classList.toggle("muted", film.muted);
    const label = film.muted ? words.unmute : words.mute;
    sound.setAttribute("aria-label", label);
    sound.title = `${label} (M)`;
  });

  // An iPhone can only show the video itself full screen, so it falls back to that.
  full.addEventListener("click", () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (stage.requestFullscreen) stage.requestFullscreen().catch(() => {});
    else if (film.webkitEnterFullscreen) film.webkitEnterFullscreen();
  });
  document.addEventListener("fullscreenchange", () => {
    const on = document.fullscreenElement === stage;
    const label = on ? words.exit : words.full;
    full.setAttribute("aria-label", label);
    full.title = `${label} (F)`;
  });

  // The whole film takes the keyboard, like a video site. A focused button keeps Space and Enter for itself.
  const jump = (to) => {
    film.currentTime = Math.min(Math.max(to, 0), film.duration || 0);
    show();
    wake();
  };
  stage.addEventListener("keydown", (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const onButton = event.target.closest("button");
    const begun = stage.classList.contains("begun");
    if (key === " " || key === "k" || (key === "Enter" && !onButton)) {
      if (onButton && key !== "k") return;
      flip();
      wake();
    } else if (!begun) return;
    else if (key === "ArrowLeft" || key === "j") jump(film.currentTime - (key === "j" ? 10 : 5));
    else if (key === "ArrowRight" || key === "l") jump(film.currentTime + (key === "l" ? 10 : 5));
    else if (key === "Home" || key === "0") jump(0);
    else if (key === "End") jump(film.duration);
    else if (/^[1-9]$/.test(key)) jump((film.duration || 0) * Number(key) / 10);
    else if (key === "ArrowUp" || key === "ArrowDown") {
      film.volume = Math.min(Math.max(film.volume + (key === "ArrowUp" ? 0.1 : -0.1), 0), 1);
      film.muted = film.volume === 0;
      wake();
    } else if (key === "m") sound.click();
    else if (key === "f") full.click();
    else return;
    event.preventDefault();
  });
}
