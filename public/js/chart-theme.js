// uPlot draws on a canvas and can't read CSS, so colors come from the computed Bootstrap variables.

/** Resolves a Bootstrap CSS variable to its computed value. */
export function themeColor(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** A uPlot axis with label, tick and grid colors that suit the current color mode. */
export function themedAxis(axis) {
  const border = themeColor("--bs-border-color");
  return {
    stroke: themeColor("--bs-fg-2"),
    grid: { stroke: border, width: 1 },
    ticks: { stroke: border, width: 1 },
    ...axis,
  };
}
