import { type ReactNode, useLayoutEffect, useRef } from "react";
import { cn } from "~/lib/utils";
import { trackPickerCursor } from "./trackPickerCursor";

const CURRENT_CHOICES = cn(
  "[&_[data-current-account]_button]:bg-primary/10! dark:[&_[data-current-account]_button]:bg-primary/20!",
  "[&_[role=option][data-selected]]:bg-primary/10! dark:[&_[role=option][data-selected]]:bg-primary/20!",
  "[&_[data-effort-level][aria-checked=true]]:bg-primary/10! dark:[&_[data-effort-level][aria-checked=true]]:bg-primary/20!",
);
const CURSOR_REPLACES_FOCUS_FILL = cn(
  "[&_[data-model-picker-provider]:not([data-current-account])_button:focus-visible:not(:hover)]:bg-transparent!",
  "[&_[role=option][data-highlighted]:not([data-selected],:hover)]:bg-transparent!",
  "[&_[data-effort-row]:focus-visible:not([aria-checked=true],:hover)]:bg-transparent!",
);

export function PickerCursorScope(props: { className: string; children: ReactNode }) {
  const scopeRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- follows DOM focus, highlight and scroll to place the cursor without rendering
  useLayoutEffect(() => {
    if (scopeRef.current && cursorRef.current)
      return trackPickerCursor(scopeRef.current, cursorRef.current);
  }, []);
  return (
    <div
      ref={scopeRef}
      data-picker-scope
      className={cn(
        "relative isolate",
        CURRENT_CHOICES,
        CURSOR_REPLACES_FOCUS_FILL,
        props.className,
      )}
    >
      <div
        ref={cursorRef}
        aria-hidden="true"
        data-picker-cursor
        className="pointer-events-none absolute top-0 left-0 -z-10 bg-primary/30 opacity-0 dark:bg-primary/45 inset-ring-1 inset-ring-primary/70 transition-[translate,width,height,opacity] duration-240 ease-out data-still:transition-none motion-reduce:transition-none"
      />
      {props.children}
    </div>
  );
}
