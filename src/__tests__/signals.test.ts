import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { signalToNumber } from "../signals.js";

describe("signalToNumber", () => {
  test("maps common signal names to their Linux numbers", () => {
    assert.equal(signalToNumber("SIGHUP"), 1);
    assert.equal(signalToNumber("SIGKILL"), 9);
    assert.equal(signalToNumber("SIGTERM"), 15);
    assert.equal(signalToNumber("SIGCHLD"), 17);
  });

  test("SIGUSR1 is 10 and SIGUSR2 is 12 (11 is SIGSEGV, not SIGUSR2)", () => {
    assert.equal(signalToNumber("SIGUSR1"), 10);
    assert.equal(signalToNumber("SIGUSR2"), 12);
    assert.equal(signalToNumber("SIGSEGV"), 11);
  });

  test("accepts lowercase names and bare numeric strings", () => {
    assert.equal(signalToNumber("sigusr2"), 12);
    assert.equal(signalToNumber("9"), 9);
    assert.equal(signalToNumber("15"), 15);
  });

  test("accepts numeric signal values", () => {
    assert.equal(signalToNumber(9), 9);
    assert.equal(signalToNumber(15), 15);
    assert.equal(signalToNumber(10), 10);
    assert.equal(signalToNumber(12), 12);
  });

  test("rejects unknown names, non-positive, out-of-range and fractional numbers", () => {
    assert.equal(signalToNumber("SIGFAKE"), null);
    assert.equal(signalToNumber("SIG"), null);
    assert.equal(signalToNumber("0"), null);
    assert.equal(signalToNumber("-1"), null);
    assert.equal(signalToNumber("9.5"), null);
    assert.equal(signalToNumber("64"), null);
    assert.equal(signalToNumber(0), null);
    assert.equal(signalToNumber(-1), null);
    assert.equal(signalToNumber(1.5), null);
    assert.equal(signalToNumber(64), null);
    assert.equal(signalToNumber(Number.NaN), null);
    assert.equal(signalToNumber(Number.POSITIVE_INFINITY), null);
  });
});
