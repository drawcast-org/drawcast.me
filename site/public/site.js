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
