/// Loads Razorpay's checkout script, only when the visitor presses Pay (spec
/// 0009, AC-6). Nothing from Razorpay loads while the first name and the join
/// token are on the page. A script that errors, or does not load within 10
/// seconds, rejects so the page can offer a retry.

export type RazorpayOptions = {
  key: string;
  order_id: string;
  name: string;
  timeout: number;
  theme: { color: string };
  handler: () => void;
  modal: { ondismiss: () => void };
};

export type RazorpayWindow = {
  open: () => void;
  on: (event: "payment.failed", listener: () => void) => void;
};
export type RazorpayConstructor = new (
  options: RazorpayOptions,
) => RazorpayWindow;

export const CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";
export const SCRIPT_TIMEOUT_MS = 10_000;

const present = (): RazorpayConstructor | undefined =>
  (window as unknown as { Razorpay?: RazorpayConstructor }).Razorpay;

// The one load in flight, so two quick presses add one script tag, not two.
let inFlight: Promise<RazorpayConstructor> | undefined;

/// Resolves with the Razorpay constructor, adding the script tag on first use.
export function loadCheckoutScript(): Promise<RazorpayConstructor> {
  const ready = present();
  if (ready) return Promise.resolve(ready);
  inFlight ??= new Promise<RazorpayConstructor>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = CHECKOUT_SRC;
    script.async = true;
    const fail = () => {
      clearTimeout(timer);
      script.remove();
      inFlight = undefined;
      reject(new Error("checkout script did not load"));
    };
    const timer = setTimeout(fail, SCRIPT_TIMEOUT_MS);
    script.onload = () => {
      clearTimeout(timer);
      const loaded = present();
      if (loaded) resolve(loaded);
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  });
  return inFlight;
}
