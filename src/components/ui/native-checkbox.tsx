import { Check } from "lucide-react";
import { useId, type ComponentProps, type ReactNode } from "react";

import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

type NativeCheckboxProps = Omit<ComponentProps<"input">, "type"> & {
  /** Visible label. The whole row is the click target. */
  label: ReactNode;
  invalid?: boolean;
};

/**
 * The same 22px checkbox as `Checkbox`, built on a real `<input type="checkbox">`
 * with no script behind it, so it works with scripts off and posts `on` when
 * ticked. Use it where a form must submit without JavaScript. The input itself
 * is a see through 44px square (the touch target); the 22px box and the `Check`
 * mark beside it are drawn from its checked, invalid and focus states.
 */
export function NativeCheckbox({
  label,
  invalid,
  className,
  id,
  ...props
}: NativeCheckboxProps) {
  const generated = useId();
  const controlId = id ?? generated;
  return (
    <label
      htmlFor={controlId}
      className="text-body-small text-foreground flex min-h-11 cursor-pointer items-start gap-3 py-2.5 has-[:disabled]:cursor-not-allowed"
    >
      {/* The real input fills a 44px square (the touch target) but is see
          through; the 22px box beside it in the DOM is what is drawn. */}
      <span className="relative -mx-[11px] -mt-3 flex size-11 shrink-0 items-center justify-center">
        <input
          {...props}
          id={controlId}
          type="checkbox"
          data-slot="native-checkbox"
          aria-invalid={invalid || props["aria-invalid"] || undefined}
          className={cn(
            "peer absolute inset-0 m-0 size-11 cursor-pointer appearance-none opacity-0",
            "disabled:cursor-not-allowed",
            className,
          )}
        />
        <span
          aria-hidden="true"
          className={cn(
            "bg-card border-input pointer-events-none flex size-[22px] items-center justify-center rounded-checkbox border-[1.5px]",
            "transition-colors duration-150 [&_svg]:hidden",
            "peer-checked:bg-primary peer-checked:border-primary peer-checked:[&_svg]:block",
            "peer-aria-invalid:border-destructive",
            "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring",
            "peer-disabled:opacity-50",
          )}
        >
          <Icon icon={Check} size={16} className="text-primary-foreground" />
        </span>
      </span>
      <span>{label}</span>
    </label>
  );
}
