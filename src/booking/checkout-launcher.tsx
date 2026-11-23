"use client";

import { useRouter } from "next/navigation";
import Script from "next/script";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

/// Razorpay Standard Checkout launcher (spec 0004, AC-5). Opens the modal for
/// the server created Order with a `timeout` equal to the seconds left on the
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

const CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

export type CheckoutLauncherProps = {
  joinToken: string;
  orderId: string;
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
  const autoOpened = useRef(false);

  const openCheckout = useCallback(() => {
    const Razorpay = (window as unknown as { Razorpay?: RazorpayConstructor })
      .Razorpay;
    const secondsLeft = Math.floor(
      (new Date(holdExpiresAt).getTime() - Date.now()) / 1000,
    );
    // Razorpay requires a timeout of at least 60 seconds; a shorter hold just ends first.
    if (!Razorpay || secondsLeft <= 0) {
      router.refresh();
      return;
    }
    setOpen(true);
    new Razorpay({
      key: keyId,
      order_id: orderId,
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
      openCheckout();
    }
  }, [ready, autoOpen, openCheckout]);

  return (
    <>
      <Script
        src={CHECKOUT_SRC}
        strategy="afterInteractive"
        onReady={() => setReady(true)}
      />
      <Button size="lg" onClick={openCheckout} disabled={!ready} loading={open}>
        Complete payment
      </Button>
    </>
  );
}
