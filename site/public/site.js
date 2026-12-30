// The home page: copies the connector URL. A blocked copy never claims to have worked: it shows the address to copy.
const address = "https://drawcast.me/mcp";
const said = document.getElementById("said");
const button = document.querySelector(".copy");
const label = button.textContent;
let reset;
button.addEventListener("click", async () => {
  clearTimeout(reset);
  try {
    await navigator.clipboard.writeText(address);
  } catch {
    said.textContent = `${said.dataset.manual} ${address}`;
    return;
  }
  button.textContent = button.dataset.done;
  said.textContent = said.dataset.copied;
  reset = setTimeout(() => {
    button.textContent = label;
    said.textContent = "";
  }, 6000);
});
