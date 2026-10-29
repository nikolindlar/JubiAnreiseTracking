// A mode's icon field: space-separated Bootstrap Icons names ("bus-front train-front"), or, for values entered
// before icons were names (e.g. an emoji), the text itself. Keep in sync with modeIcon in views/partials/ui.njk.

const ICON_NAMES = /^[a-z0-9-]+( [a-z0-9-]+)*$/;

/** A decorative <span class="mode-icon"> for the given icon field. */
export function modeIcon(value) {
  const el = document.createElement("span");
  el.className = "mode-icon";
  el.setAttribute("aria-hidden", "true");
  if (ICON_NAMES.test(value)) {
    for (const name of value.split(" ")) {
      const glyph = document.createElement("i");
      glyph.className = `bi bi-${name}`;
      el.append(glyph);
    }
  } else {
    el.textContent = value;
  }
  return el;
}
