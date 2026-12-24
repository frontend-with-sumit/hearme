import { cn } from "@/lib/utils";

/// The "hear" plus "me" wordmark from the Figma header: serif italic, with "me"
/// in the primary green. Brand name, not copy. The booking steps use it now and
/// the landing page will reuse it.
export function Wordmark({ className }: { className?: string }) {
  return (
    <span
      className={cn("text-wordmark font-serif italic", className)}
      translate="no"
    >
      hear<span className="text-primary">me</span>
    </span>
  );
}
