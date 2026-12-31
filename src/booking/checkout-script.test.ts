import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/// The Razorpay script loader (spec 0009, AC-6): nothing loads until the visitor
/// presses Pay, two quick presses add one script tag, and a script that errors
/// or does not load within 10 seconds rejects so the page can offer a retry.
/// The unit environment is `node`, so `window` and `document` are small fakes.

type FakeScript = {
  src: string;
  async: boolean;
  onload?: () => void;
  onerror?: () => void;
  remove: () => void;
};

let scripts: FakeScript[];
let win: { Razorpay?: unknown };

async function freshLoader() {
  vi.resetModules(); // the loader keeps one load in flight at module level
  return import("./checkout-script");
}

beforeEach(() => {
  vi.useFakeTimers();
  scripts = [];
  win = {};
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", {
    createElement: () => {
      const script: FakeScript = {
        src: "",
        async: false,
        remove: () => {
          scripts = scripts.filter((s) => s !== script);
        },
      };
      return script;
    },
    head: { append: (script: FakeScript) => scripts.push(script) },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("loadCheckoutScript (AC-6)", () => {
  it("adds no script tag until it is called", async () => {
    await freshLoader();

    expect(scripts).toHaveLength(0);
  });

  it("resolves at once, without a script tag, when Razorpay is already there", async () => {
    const { loadCheckoutScript } = await freshLoader();
    const Razorpay = function () {};
    win.Razorpay = Razorpay;

    await expect(loadCheckoutScript()).resolves.toBe(Razorpay);
    expect(scripts).toHaveLength(0);
  });

  it("adds one script tag from Razorpay's address, even for two quick presses", async () => {
    const { loadCheckoutScript, CHECKOUT_SRC } = await freshLoader();

    const first = loadCheckoutScript();
    const second = loadCheckoutScript();

    expect(first).toBe(second);
    expect(scripts).toHaveLength(1);
    expect(scripts[0]?.src).toBe(CHECKOUT_SRC);
    expect(CHECKOUT_SRC).toBe("https://checkout.razorpay.com/v1/checkout.js");
  });

  it("resolves with the constructor once the script has loaded", async () => {
    const { loadCheckoutScript } = await freshLoader();
    const Razorpay = function () {};

    const loading = loadCheckoutScript();
    win.Razorpay = Razorpay;
    scripts[0]?.onload?.();

    await expect(loading).resolves.toBe(Razorpay);
  });

  it("rejects when the script errors, and a retry adds a fresh tag", async () => {
    const { loadCheckoutScript } = await freshLoader();

    const failed = loadCheckoutScript();
    scripts[0]?.onerror?.();
    await expect(failed).rejects.toThrow("checkout script did not load");
    expect(scripts).toHaveLength(0); // the failed tag is removed

    const retry = loadCheckoutScript();
    expect(scripts).toHaveLength(1);
    win.Razorpay = function () {};
    scripts[0]?.onload?.();
    await expect(retry).resolves.toBeTypeOf("function");
  });

  it("rejects when the script does not load within 10 seconds", async () => {
    const { loadCheckoutScript, SCRIPT_TIMEOUT_MS } = await freshLoader();

    const slow = loadCheckoutScript();
    const outcome = expect(slow).rejects.toThrow(
      "checkout script did not load",
    );
    await vi.advanceTimersByTimeAsync(SCRIPT_TIMEOUT_MS);

    await outcome;
    expect(SCRIPT_TIMEOUT_MS).toBe(10_000);
  });

  it("does not time out just before 10 seconds", async () => {
    const { loadCheckoutScript, SCRIPT_TIMEOUT_MS } = await freshLoader();
    const Razorpay = function () {};

    const loading = loadCheckoutScript();
    await vi.advanceTimersByTimeAsync(SCRIPT_TIMEOUT_MS - 1);
    win.Razorpay = Razorpay;
    scripts[0]?.onload?.();

    await expect(loading).resolves.toBe(Razorpay);
  });

  it("rejects when the script loads but Razorpay is still missing", async () => {
    const { loadCheckoutScript } = await freshLoader();

    const loading = loadCheckoutScript();
    scripts[0]?.onload?.();

    await expect(loading).rejects.toThrow("checkout script did not load");
  });
});
