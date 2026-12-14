import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { windowGeometry } from "../geometry.js";

describe("windowGeometry", () => {
  test("formats a real activewindow payload as a grim -g geometry", () => {
    assert.equal(windowGeometry({ at: [100, 200], size: [800, 600] }), "100,200 800x600");
  });

  test("keeps negative coordinates and zero-valued sizes", () => {
    assert.equal(windowGeometry({ at: [-10, 0], size: [0, 0] }), "-10,0 0x0");
  });

  test("returns null when nothing is focused (`hyprctl -j activewindow` returns {})", () => {
    assert.equal(windowGeometry({}), null);
  });

  test("returns null for empty or non-object payloads", () => {
    assert.equal(windowGeometry(null), null);
    assert.equal(windowGeometry(undefined), null);
    assert.equal(windowGeometry(""), null);
    assert.equal(windowGeometry(42), null);
  });

  test("returns null when at/size are missing, too short, or non-numeric", () => {
    assert.equal(windowGeometry({ at: [1, 2] }), null);
    assert.equal(windowGeometry({ size: [1, 2] }), null);
    assert.equal(windowGeometry({ at: [1], size: [1, 2] }), null);
    assert.equal(windowGeometry({ at: [1, 2], size: ["1", 2] }), null);
    assert.equal(windowGeometry({ at: [1, Number.NaN], size: [1, 2] }), null);
    assert.equal(windowGeometry({ at: [1, Number.POSITIVE_INFINITY], size: [1, 2] }), null);
  });
});
