import { formatMegabytes } from "./player-data";

/**
 * Formats `loaded / total` MB labels so that while `loaded < total` the displayed loaded string can never
 * round up to the total string (e.g. `180 MB / 180 MB` at 99.99%).
 */
export function formatStoryLoadingByteLabels(loaded: number, total: number): [string, string] {
  if (total < 1048576) {
    return [`${Math.max(0, Math.floor(loaded))} B`, `${Math.max(0, Math.floor(total))} B`];
  }
  const totalLabel = formatMegabytes(total);
  let loadedLabel = formatMegabytes(loaded);
  if (loaded < total && loadedLabel === totalLabel) {
    const step = total >= 100 * 1048576 ? 1048576 : 104857.6;
    const largestStepBelowTotal = Math.max(0, Math.floor((Math.max(0, total - 1)) / step) * step);
    loadedLabel = formatMegabytes(Math.min(loaded, largestStepBelowTotal));
  }
  return [loadedLabel, totalLabel];
}
