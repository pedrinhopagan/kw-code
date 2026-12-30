import { msg, useMessages } from "gt-react";
import { MessageSquareIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { requestWorkspaceContentFocus } from "~/lib/workspaceFocus";

export function ChatTab({ active, onShow }: { active: boolean; onShow: () => void }) {
  const m = useMessages();
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={(event) => {
        if (!active) onShow();
        requestWorkspaceContentFocus(event.currentTarget.ownerDocument);
      }}
      className={cn(
        "flex h-9 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring md:max-lg:w-9 md:max-lg:px-0 [-webkit-app-region:no-drag]",
        active
          ? "bg-accent text-foreground"
          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
      )}
    >
      <MessageSquareIcon aria-hidden className="size-4" />
      <span className="md:max-lg:sr-only">{m(msg("Chat"))}</span>
    </button>
  );
}
