// Starts the home page video without sound, unless the visitor prefers reduced motion, and copies the prompt.
// Videos on the examples page wait for the visitor.
const video = document.getElementById("video");
const button = document.getElementById("copy");
const prompt = document.getElementById("prompt").textContent;
const status = document.getElementById("status");

if (video && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
  video.muted = true;
  video.play().catch(() => {}); // the browser said no, so the controls are there to start it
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
