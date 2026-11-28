// Starts the video without sound, unless the visitor prefers reduced motion, and copies the prompt.
const video = document.getElementById("video");
const button = document.getElementById("copy");
const prompt = document.getElementById("prompt").textContent;
const status = document.getElementById("status");

if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
  video.muted = true;
  video.play().catch(() => {}); // the browser said no, so the controls are there to start it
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
