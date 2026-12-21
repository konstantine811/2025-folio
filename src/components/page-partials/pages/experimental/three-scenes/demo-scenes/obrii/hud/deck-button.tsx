import { Link } from "react-router";
import "./deck-button.css";
import { forwardRef, type ComponentPropsWithoutRef } from "react";
import { labsButtonStyle } from "@/components/ui-abc/buttons/labs-button-style";
import { QuadCorners } from "@/components/ui-abc/shapes/quad-corners";

type Props = ComponentPropsWithoutRef<"button"> & { selected?: boolean };

// Keep the corners attached to the control even in a modal, with pointer lock,
// or when tabbing. A native button also preserves the click's pointer type.
export const DeckButton = forwardRef<HTMLButtonElement, Props>(function DeckButton(
  { selected = false, children, className, ...props }, ref,
) {
  const filled = selected || props["aria-pressed"] === true;
  return (
    <button type="button" ref={ref} {...props}
      className={labsButtonStyle(filled, "obrii-button " + (className ?? ""))} data-filled={filled}>
      {children}
      <i aria-hidden="true" className="obrii-corners"><QuadCorners /></i>
    </button>
  );
});

export function DeckLink({ children, className, ...props }: ComponentPropsWithoutRef<typeof Link>) {
  return (
    <Link {...props} className={labsButtonStyle(false, "obrii-button " + (className ?? ""))} data-filled="false">
      {children}
      <i aria-hidden="true" className="obrii-corners"><QuadCorners /></i>
    </Link>
  );
}
