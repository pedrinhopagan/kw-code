import type { ReactNode } from "react";

import { ThreadDetailsControl } from "~/components/chat/ThreadDetailsControl";
import { Kbd } from "~/components/ui/kbd";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { cn } from "~/lib/utils";

export function ThreadAction(props: {
  readonly icon: ReactNode;
  readonly label: string;
  readonly detail: string;
  readonly shortcut?: string;
  readonly tone?: "run" | "send";
  readonly disabled?: boolean;
  readonly onClick: () => void;
  readonly onMiddleClick?: (() => void) | undefined;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="flex min-w-0 flex-1" />}>
        <ThreadDetailsControl
          disabled={props.disabled}
          aria-keyshortcuts={props.shortcut}
          aria-label={props.label}
          onClick={props.onClick}
          onAuxClick={(event) => {
            if (event.button !== 1 || !props.onMiddleClick) return;
            event.preventDefault();
            props.onMiddleClick();
          }}
          multiline
          tone={props.tone ? "primary" : "default"}
          className={props.tone ? "min-h-8" : "min-h-7"}
        >
          <span
            className={cn(
              "flex size-3.5 shrink-0 items-center justify-center text-muted-foreground [&_svg]:size-3.5",
              props.tone === "run" && "text-success",
              props.tone === "send" && "text-info",
            )}
          >
            {props.icon}
          </span>
          <span
            className={cn(
              "min-w-0 flex-1 whitespace-normal wrap-anywhere",
              props.tone && "text-xs font-medium text-foreground",
            )}
          >
            {props.label}
          </span>
          {props.shortcut ? <Kbd aria-hidden>{props.shortcut}</Kbd> : null}
        </ThreadDetailsControl>
      </TooltipTrigger>
      <TooltipPopup side="bottom" sideOffset={6}>
        <span className="block max-w-60">{props.detail}</span>
      </TooltipPopup>
    </Tooltip>
  );
}
