const button = document.getElementById("copy");
const prompt = document.getElementById("prompt").textContent;
const status = document.getElementById("status");

const story = document.querySelector(".story");
const steps = [...story.querySelectorAll(".beat-copy")];
steps.forEach((step, index) => step.parentElement.style.setProperty("--step", index + 1));
story.classList.add("guided");

// The paragraph nearest the viewport center owns the drawing, in either scroll direction.
let current = null;
let scheduled = false;
function updateDrawing() {
  scheduled = false;
  const center = window.innerHeight / 2;
  let nearest = steps[0];
  let distance = Infinity;
  for (const step of steps) {
    const box = step.getBoundingClientRect();
    const offset = Math.abs(box.top + box.height / 2 - center);
    if (offset < distance) {
      distance = offset;
      nearest = step;
    }
  }
  if (nearest === current) return;
  current?.parentElement.classList.remove("current");
  nearest.parentElement.classList.add("current");
  current = nearest;
}
function scheduleDrawing() {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(updateDrawing);
}
updateDrawing();
window.addEventListener("scroll", scheduleDrawing, { passive: true });
window.addEventListener("resize", scheduleDrawing);
document.fonts.ready.then(scheduleDrawing);

const replyLength = document.getElementById("reply-length");
const paceChart = document.getElementById("pace-chart");
function updatePace() {
  const words = replyLength.valueAsNumber;
  const label = words + " words";
  document.getElementById("word-count").value = label;
  document.getElementById("chart-title").textContent = label;
  const descriptions = [];
  for (const [series, rate, y, mode] of [["silent", 238, 136, "silent reading"], ["aloud", 183, 217, "reading aloud"]]) {
    const seconds = Math.round(words * 60 / rate);
    const minutes = Math.floor(seconds / 60);
    const remainder = seconds % 60;
    document.getElementById(series + "-time").textContent = minutes + ":" + String(remainder).padStart(2, "0");
    // Both bars use the longest available duration (1,000 words read aloud) as their full width.
    const end = 35 + 445 * (words / rate) / (replyLength.max / 183);
    document.getElementById(series + "-bar").setAttribute("d", "M35 " + y + " H" + end);
    descriptions.push(mode + ", " + minutes + " min " + remainder + " sec");
  }
  const summary = label + ". Estimated " + descriptions.join(". Estimated ") + ".";
  paceChart.setAttribute("aria-label", summary);
  replyLength.setAttribute("aria-valuetext", summary);
}
replyLength.closest("label").hidden = false;
replyLength.addEventListener("input", updatePace);
updatePace();

const films = document.querySelectorAll("video");
for (const film of films) {
  film.addEventListener("play", () => {
    for (const other of films) {
      if (other !== film && !other.paused) other.pause();
    }
  });
}

const label = button.querySelector("span");
const idleLabel = label.textContent;
let reset;
button.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(prompt);
  } catch {
    window.prompt(button.dataset.manual, prompt); // copying is blocked, so show the text to copy by hand
    return;
  }
  clearTimeout(reset);
  button.classList.add("copied");
  label.textContent = "Paste in your agent";
  status.textContent = "Install prompt copied. Paste it into your coding agent.";
  reset = setTimeout(() => {
    button.classList.remove("copied");
    label.textContent = idleLabel;
    status.textContent = "";
  }, 4000);
});
