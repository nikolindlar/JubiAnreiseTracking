// uPlot draws on a canvas and can't read CSS, so colors and sizes come from the computed styles.

/**
 * Resolves a Bootstrap CSS variable to a color the canvas accepts. Bootstrap 6 defines most variables
 * as light-dark()/color-mix() expressions; read as raw text the canvas rejects those and silently
 * keeps black, so the variable is resolved through an element instead.
 */
export function themeColor(name) {
  const probe = document.createElement("span");
  probe.style.color = `var(${name})`;
  document.body.append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}

/** A length in root em as pixels, so charts grow with the reception screen's larger type. */
export function rem(value) {
  return value * parseFloat(getComputedStyle(document.documentElement).fontSize);
}

/** The size uPlot should draw at: whatever the container's CSS gives it. */
export function chartSize(container) {
  return { width: container.clientWidth, height: container.clientHeight };
}

/**
 * A uPlot plugin that writes values onto the chart, because nobody can hover a reception screen.
 * `labels(u)` returns `{ x, y, text, strong }` in canvas pixels (`u.valToPos(value, scale, true)`);
 * each text is centred just above its point. `strong` marks the one value that matters (e.g. the
 * current month), the rest stay muted.
 */
export function valueLabels(labels) {
  const muted = themeColor("--bs-fg-2");
  const strong = themeColor("--bs-fg-body");
  const family = getComputedStyle(document.body).fontFamily;
  return {
    hooks: {
      draw: [
        (u) => {
          // uPlot draws at device resolution, so the canvas pixel sizes scale with it
          const ratio = window.devicePixelRatio || 1;
          const size = Math.round(rem(0.75) * ratio);
          const { ctx } = u;
          ctx.save();
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          for (const label of labels(u)) {
            ctx.font = `${label.strong ? 600 : 400} ${size}px ${family}`;
            ctx.fillStyle = label.strong ? strong : muted;
            ctx.fillText(label.text, label.x, label.y - rem(0.375) * ratio);
          }
          ctx.restore();
        },
      ],
    },
  };
}

/**
 * A uPlot axis with label, tick and grid colors that suit the current color mode. `size` is the room
 * for the tick labels in rem (height of an x axis, width of a y axis).
 */
export function themedAxis({ size = 2, ...axis }) {
  const grid = themeColor("--bs-border-muted");
  const font = `${Math.round(rem(0.75))}px ${getComputedStyle(document.body).fontFamily}`;
  return {
    stroke: themeColor("--bs-fg-2"),
    font,
    labelFont: font,
    size: rem(size),
    labelSize: rem(1.5),
    grid: { stroke: grid, width: 1 },
    ticks: { stroke: grid, width: 1 },
    ...axis,
  };
}
