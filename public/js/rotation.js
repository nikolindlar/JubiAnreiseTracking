import { readJson } from "./i18n.js";

// Reception screen: count down and then switch to the next dashboard (anreise/app.py's _rotation.html).
const data = readJson("rotation-data");
const left = document.getElementById("rotate-left");
const bar = document.getElementById("rotate-bar");

if (data && left && bar) {
  const totalMs = data.seconds * 1000;
  const end = Date.now() + totalMs;
  const tick = () => {
    const remainingMs = Math.max(0, end - Date.now());
    left.textContent = String(Math.ceil(remainingMs / 1000));
    bar.style.transform = `scaleX(${1 - remainingMs / totalMs})`;
    if (remainingMs <= 0) {
      location.href = data.nextUrl;
    }
  };
  tick();
  setInterval(tick, 250);
}
