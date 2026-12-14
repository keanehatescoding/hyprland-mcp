/**
 * Geometry helpers shared by the screenshot tools.
 *
 * Pure functions (no hyprctl calls) so they can be unit tested in isolation.
 */

/**
 * Build the `grim -g` geometry string for a window from `hyprctl -j activewindow`
 * output: `<x>,<y> <w>x<h>`.
 *
 * Returns `null` when the payload doesn't describe a real window. This is what
 * `hyprctl -j activewindow` returns (`{}`) when nothing is focused — e.g. on an
 * empty workspace — so callers must not destructure `at`/`size` unconditionally.
 * Missing, short, or non-numeric `at`/`size` arrays are treated the same way.
 */
export function windowGeometry(win: unknown): string | null {
  if (win === null || typeof win !== "object") return null;

  const { at, size } = win as { at?: unknown; size?: unknown };
  if (!Array.isArray(at) || !Array.isArray(size) || at.length < 2 || size.length < 2) {
    return null;
  }

  const [x, y] = at;
  const [w, h] = size;
  if (![x, y, w, h].every((n) => typeof n === "number" && Number.isFinite(n))) {
    return null;
  }

  return `${x},${y} ${w}x${h}`;
}
