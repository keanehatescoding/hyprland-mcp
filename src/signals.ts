import { constants } from "node:os";

/**
 * Resolve a POSIX signal name (case-insensitive), numeric string, or numeric value
 * to the signal number used by Hyprland's `window.signal` dispatcher.
 *
 * Names come from Node's OS constants rather than a hand-maintained table: the
 * hardcoded map previously said SIGUSR2 was 11, but 11 is SIGSEGV on Linux (and
 * SIGUSR2 is 12), so `send_window_signal("SIGUSR2")` crashed the target window's
 * process instead of notifying it.
 */
export function signalToNumber(signal: string | number): number | null {
  if (typeof signal === "number") {
    if (Number.isInteger(signal) && signal > 0 && signal < 64) return signal;
    return null;
  }
  const upper = signal.trim().toUpperCase();
  const named = (constants.signals as Record<string, number | undefined>)[upper];
  if (named !== undefined) return named;

  const num = Number(upper.replace(/^SIG/, ""));
  if (Number.isInteger(num) && num > 0 && num < 64) return num;
  return null;
}
