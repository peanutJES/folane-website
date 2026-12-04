import { icons } from "./icons.js";
document.documentElement.classList.add(`platform-${window.webbar.platform}`);
const set = (id, icon) => { document.getElementById(id).innerHTML = `<span class="icon">${icons[icon]}</span>`; };
set("back", "back"); set("forward", "forward"); set("reload", "reload"); set("external", "external");
for (const id of ["back", "forward", "reload", "external"]) {
  document.getElementById(id).addEventListener("click", () => window.webbar.command(id));
}
window.webbar.onState((s) => {
  document.getElementById("back").disabled = !s.canGoBack;
  document.getElementById("forward").disabled = !s.canGoForward;
  document.getElementById("bar").classList.toggle("loading", s.loading);
  try { document.getElementById("host").textContent = `${s.title || ""}  ·  ${new URL(s.url).host}`; } catch { /* 무시 */ }
});
