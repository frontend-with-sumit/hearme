"use client";

import { useRouter } from "next/navigation";
import Script from "next/script";
import { useCallback, useEffect, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { startPaymentAction } from "./actions";

/// Razorpay Standard Checkout launcher (spec 0004, AC-5). Opens the modal for
/// the Order (created on arrival when there is none yet, spec 0008 AC-7) with a `timeout` equal to the seconds left on the
/// hold, so the modal cannot outlive the hold. The success callback only
/// navigates to ?paid=1: it never confirms anything, the webhook does.

type RazorpayOptions = {
  key: string;
  order_id: string;
  name: string;
  timeout: number;
  theme: { color: string };
  handler: () => void;
  modal: { ondismiss: () => void };
};
type RazorpayConstructor = new (options: RazorpayOptions) => {
  open: () => void;
};

// Razorpay needs a literal colour, so read the --primary token at click time.
const primaryColor = (): string =>
  getComputedStyle(document.documentElement)
    .getPropertyValue("--primary")
    .trim() || "currentColor";

// Draft copy, moved into src/legal/content/snippets.ts with the consent version
// bump in build slice 3 (spec 0008, AC-11).
const PAY_RETRY_MESSAGE =
  "We could not start the payment. Your time is still held, so please try again in a moment.";
const PAY_RETRY_BUTTON = "Try again";

const CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

export type CheckoutLauncherProps = {
  joinToken: string;
  /// The existing order, or undefined when the pay page must create it first.
  orderId: string | undefined;
  keyId: string;
  /// ISO time the hold ends; the modal timeout is computed from it on click.
  holdExpiresAt: string;
  /// Open the modal as soon as the script is ready (arriving with ?pay=1).
  autoOpen: boolean;
};

export function CheckoutLauncher({
  joinToken,
  orderId,
  keyId,
  holdExpiresAt,
  autoOpen,
}: CheckoutLauncherProps) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const autoOpened = useRef(false);

  const openCheckout = useCallback(async () => {
    const Razorpay = (window as unknown as { Razorpay?: RazorpayConstructor })
      .Razorpay;
    const secondsLeft = Math.floor(
      (new Date(holdExpiresAt).getTime() - Date.now()) / 1000,
    );
    // A hold that has already run out cannot be paid for: refresh to show that.
    if (!Razorpay || secondsLeft <= 0) {
      router.refresh();
      return;
    }
    setOpen(true);
    setFailed(false);
    // The order is created here the first time, then reused (spec 0008, AC-7).
    const order = orderId
      ? orderId
      : await startPaymentAction(joinToken).then((result) =>
          result.ok ? result.value.orderId : undefined,
        );
    if (!order) {
      setOpen(false);
      setFailed(true);
      // A hold that ended meanwhile shows its status; otherwise offer a retry.
      router.refresh();
      return;
    }
    new Razorpay({
      key: keyId,
      order_id: order,
      name: "HearMe",
      timeout: secondsLeft,
      theme: { color: primaryColor() },
      handler: () => router.replace(`/booking/${joinToken}?paid=1`),
      modal: { ondismiss: () => setOpen(false) },
    }).open();
  }, [holdExpiresAt, joinToken, keyId, orderId, router]);

  useEffect(() => {
    if (ready && autoOpen && !autoOpened.current) {
      autoOpened.current = true;
      void openCheckout();
    }
  }, [ready, autoOpen, openCheckout]);

  return (
    <>
      <Script
        src={CHECKOUT_SRC}
        strategy="afterInteractive"
        onReady={() => setReady(true)}
      />
      {failed ? <Alert tone="warning">{PAY_RETRY_MESSAGE}</Alert> : undefined}
      <Button
        size="lg"
        onClick={() => void openCheckout()}
        disabled={!ready}
        loading={open}
      >
        {failed ? PAY_RETRY_BUTTON : "Complete payment"}
      </Button>
    </>
  );
}
