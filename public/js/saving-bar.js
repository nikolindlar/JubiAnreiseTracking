/**
 * One bar for "we caused this much instead of that much": the neutral part is what was emitted, the
 * green part what was saved, the full width the comparison value. Green means "saved" on every
 * dashboard, the same green as the figure above the bar.
 *
 * `emittedHtml` and `baselineHtml` caption the two ends (translated, numbers already formatted);
 * `label` is the whole statement in one sentence for screen readers. Without a comparison value
 * (nothing recorded yet) only the empty track is shown.
 */
export function renderSaving(container, { emitted, baseline, emittedHtml, baselineHtml, label }) {
  const bar = document.createElement("div");
  bar.className = "saving-bar";
  if (!(baseline > 0)) {
    bar.setAttribute("aria-hidden", "true");
    container.replaceChildren(bar);
    return;
  }
  bar.setAttribute("role", "img");
  bar.setAttribute("aria-label", label);
  const segments = [
    ["emitted", Math.min(Math.max(emitted, 0), baseline)],
    ["saved", Math.max(baseline - emitted, 0)],
  ];
  for (const [name, value] of segments) {
    if (value > 0) {
      const segment = document.createElement("span");
      segment.className = `saving-seg saving-${name}`;
      segment.style.flexGrow = String(value);
      bar.append(segment);
    }
  }

  const captions = document.createElement("p");
  captions.className = "saving-captions";
  const emittedCaption = document.createElement("span");
  emittedCaption.innerHTML = emittedHtml;
  const baselineCaption = document.createElement("span");
  baselineCaption.className = "saving-total";
  baselineCaption.innerHTML = baselineHtml;
  captions.append(emittedCaption, baselineCaption);

  container.replaceChildren(bar, captions);
}
