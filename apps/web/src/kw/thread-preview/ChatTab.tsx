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
        "flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs [-webkit-app-region:no-drag]",
        active
          ? "bg-accent text-foreground"
          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
      )}
    >
      <MessageSquareIcon aria-hidden className="size-3" />
      {m(msg("Chat"))}
    </button>
  );
}
