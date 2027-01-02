import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export class HyprctlError extends Error {
  constructor(
    message: string,
    public readonly args: string[],
    public readonly stderr?: string,
  ) {
    super(message);
    this.name = "HyprctlError";
  }
}

function assertHyprlandEnv(): void {
  if (!process.env.HYPRLAND_INSTANCE_SIGNATURE) {
    throw new HyprctlError(
      "HYPRLAND_INSTANCE_SIGNATURE is not set. This server must run inside a " +
        "Hyprland session (or with that env var forwarded to it).",
      [],
    );
  }
}

/**
 * Run a raw hyprctl command and return trimmed stdout as text.
 * Uses execFile (no shell) so arguments are never subject to shell injection.
 */
export async function runHyprctl(args: string[]): Promise<string> {
  assertHyprlandEnv();
  try {
    const { stdout } = await execFileAsync("hyprctl", args, {
      maxBuffer: 10 * 1024 * 1024,
    });
    return stdout.trim();
  } catch (err: any) {
    throw new HyprctlError(
      `hyprctl ${args.join(" ")} failed: ${err.message}`,
      args,
      err.stderr,
    );
  }
}

/**
 * Run a hyprctl command with -j and parse the JSON result.
 */
export async function runHyprctlJson<T = unknown>(args: string[]): Promise<T> {
  const out = await runHyprctl(["-j", ...args]);
  try {
    return JSON.parse(out) as T;
  } catch (err) {
    throw new HyprctlError(
      `Failed to parse JSON from hyprctl ${args.join(" ")}: ${out.slice(0, 200)}`,
      args,
    );
  }
}

/**
 * Convenience for the OLD (pre-0.55) `hyprctl dispatch <dispatcher> [args]` form.
 * Kept only for reference/fallback; as of Hyprland 0.55 the running binary parses
 * the dispatch argument as a Lua expression regardless of whether your own
 * hyprland.conf/.lua uses hyprlang or Lua, so prefer dispatchLua()/luaCall() below.
 */
export async function dispatchLegacy(dispatcher: string, args: string = ""): Promise<string> {
  const parts = args.length > 0 ? [dispatcher, args] : [dispatcher];
  return runHyprctl(["dispatch", ...parts]);
}

const LUA_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const LUA_RESERVED = new Set([
  "and", "break", "do", "else", "elseif", "end", "false", "for", "function",
  "goto", "if", "in", "local", "nil", "not", "or", "repeat", "return", "then",
  "true", "until", "while",
]);

function luaStringLiteral(s: string): string {
  let out = '"';
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    if (ch === 0x22) {
      out += '\\"';
    } else if (ch === 0x5c) {
      out += "\\\\";
    } else if (ch >= 0xd800 && ch <= 0xdbff) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += s[i] + s[i + 1];
        i++;
      } else {
        throw new HyprctlError(
          `Cannot serialize lone surrogate in Lua string: U+${ch.toString(16).toUpperCase().padStart(4, "0")}`,
          [],
        );
      }
    } else if (ch >= 0xdc00 && ch <= 0xdfff) {
      throw new HyprctlError(
        `Cannot serialize lone surrogate in Lua string: U+${ch.toString(16).toUpperCase().padStart(4, "0")}`,
        [],
      );
    } else if (ch < 0x20 || ch === 0x7f) {
      out += `\\${String(ch).padStart(3, "0")}`;
    } else {
      out += s[i];
    }
  }
  out += '"';
  return out;
}

function luaTableKey(key: string): string {
  if (LUA_IDENTIFIER.test(key) && !LUA_RESERVED.has(key)) return key;
  return `[${luaStringLiteral(key)}]`;
}

/**
 * Serialize a JS value into a Lua literal: strings, numbers, booleans, arrays -> Lua
 * arrays, and plain objects -> Lua tables with bare (unquoted) identifier keys.
 * `undefined` entries in objects are dropped rather than serialized. An object whose
 * only entries are undefined becomes a Lua table with no visible fields.
 */
export function toLuaValue(value: unknown): string {
  if (value === undefined || value === null) return "nil";
  if (typeof value === "string") return luaStringLiteral(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new HyprctlError(`Cannot serialize non-finite number to Lua: ${String(value)}`, []);
    }
    return String(value);
  }
  if (typeof value === "boolean") return value ? "true" : "false";
  if (Array.isArray(value)) return `{ ${value.map(toLuaValue).join(", ")} }`;
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).filter(
      ([, v]) => v !== undefined,
    );
    return `{ ${entries.map(([k, v]) => `${luaTableKey(k)} = ${toLuaValue(v)}`).join(", ")} }`;
  }
  throw new HyprctlError(`Cannot serialize value to Lua: ${String(value)}`, []);
}

/** Returns true when the given value is a plain object whose own enumerable entries
 *  are all undefined (so toLuaValue would produce an empty `{ ... }` table). */
function isEmptyAfterUndefinedFilter(value: unknown): boolean {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.values(value as Record<string, unknown>).every((v) => v === undefined);
}

/**
 * Build a Lua dispatcher call expression, e.g. luaCall("hl.dsp.window.move", { workspace: 3 })
 * -> 'hl.dsp.window.move({ workspace = 3 })'. If `arg` is an object whose every
 * value is undefined (or null), it is treated as a no-arg call so the result is
 * `path()` rather than the noisy `path({  })`.
 */
export function luaCall(path: string, arg?: unknown): string {
  if (arg === undefined) return `${path}()`;
  if (isEmptyAfterUndefinedFilter(arg)) return `${path}()`;
  return `${path}(${toLuaValue(arg)})`;
}

/**
 * Run a dispatcher via Hyprland 0.55+'s Lua dispatch mechanism:
 * `hyprctl dispatch '<lua expression>'`. The expression must evaluate to a
 * dispatcher table, i.e. something built from hl.dsp.* — see luaCall().
 */
export async function dispatchLua(expr: string): Promise<string> {
  return runHyprctl(["dispatch", expr]);
}

/**
 * Run arbitrary Lua via `hyprctl eval '<lua>'` — for hl.* calls that are NOT
 * dispatchers (e.g. hl.notification.create, hl.config, plain statements like a
 * for-loop). Unlike dispatchLua(), the string is executed as-is rather than being
 * wrapped in hl.dispatch(...), so it does NOT need to evaluate to a dispatcher
 * table. Confirmed via the Hyprland wiki's "Using hyprctl" page:
 * `hyprctl eval 'hl.dispatch(hl.dsp.focus({ workspace = "3" }))'` — i.e.
 * `hyprctl dispatch X` is sugar for `hyprctl eval 'hl.dispatch(X)'`.
 */
export async function evalLua(expr: string): Promise<string> {
  return runHyprctl(["eval", expr]);
}

// ---- Shared type shapes (subset of hyprctl -j output actually used) ----

export interface HyprWindow {
  address: string;
  mapped: boolean;
  hidden: boolean;
  at: [number, number];
  size: [number, number];
  workspace: { id: number; name: string };
  floating: boolean;
  monitor: number;
  class: string;
  title: string;
  initialClass: string;
  initialTitle: string;
  pid: number;
  xwayland: boolean;
  pinned: boolean;
  fullscreen: number;
  fullscreenClient: number;
}

export interface HyprWorkspace {
  id: number;
  name: string;
  monitor: string;
  monitorID: number;
  windows: number;
  hasfullscreen: boolean;
  lastwindow: string;
  lastwindowtitle: string;
}

export interface HyprMonitor {
  id: number;
  name: string;
  description: string;
  width: number;
  height: number;
  refreshRate: number;
  x: number;
  y: number;
  activeWorkspace: { id: number; name: string };
  reserved: [number, number, number, number];
  scale: number;
  transform: number;
  focused: boolean;
  dpmsStatus: boolean;
  vrr: boolean;
}

export interface HyprBind {
  locked: boolean;
  mouse: boolean;
  release: boolean;
  repeat: boolean;
  modmask: number;
  submap: string;
  key: string;
  keycode: number;
  catch_all: boolean;
  dispatcher: string;
  arg: string;
}
