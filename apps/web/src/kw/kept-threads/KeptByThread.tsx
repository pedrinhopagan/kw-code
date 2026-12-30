import { type ContextType, type ReactNode, use, useState } from "react";

import { BackgroundThreadContext, HiddenThreadContext } from "~/components/chat/backgroundThread";
import { ChatCanvasTimelineContext } from "~/components/chat/ChatCanvasContext";
import { WorkspaceMutationIdContext } from "~/components/chat/ChatMarkdownMedia";
import { ThreadFindTimelineContext } from "~/components/chat/ThreadFindProvider";
import { useClientSettings } from "~/hooks/useSettings";
import { HandoffModelPickContext } from "~/kw/handoff-model-pick/handoffModelPickContext";
import { cn } from "~/lib/utils";

import { createHolder, KeptAwayContext } from "./keptAway";

interface Slot {
  readonly id: number;
  readonly threadKey: string;
}

interface Slots {
  readonly mounted: ReadonlyArray<Slot>;
  readonly recent: ReadonlyArray<number>;
}

function showThread({ mounted, recent }: Slots, threadKey: string, limit: number): Slots {
  const shown = mounted.find((slot) => slot.threadKey === threadKey);
  if (shown) {
    return { mounted, recent: [shown.id, ...recent.filter((id) => id !== shown.id)] };
  }
  if (mounted.length < limit) {
    const id = mounted.length;
    return { mounted: [...mounted, { id, threadKey }], recent: [id, ...recent] };
  }
  const id = recent.at(-1)!;
  return {
    mounted: mounted.map((slot) => (slot.id === id ? { id, threadKey } : slot)),
    recent: [id, ...recent.slice(0, -1)],
  };
}

interface ShownThread {
  readonly children: ReactNode;
  readonly canvas: ContextType<typeof ChatCanvasTimelineContext>;
  readonly find: ContextType<typeof ThreadFindTimelineContext>;
  readonly workspaceMutationId: ContextType<typeof WorkspaceMutationIdContext>;
  readonly pickModel: ContextType<typeof HandoffModelPickContext>;
}

function pauseMedia(slot: HTMLElement | null) {
  for (const media of slot?.querySelectorAll<HTMLMediaElement>("audio, video") ?? []) media.pause();
}

const KEPT_THREADS = 5;
const NO_SLOTS: Slots = { mounted: [], recent: [] };

export function KeptByThread(props: {
  readonly threadKey: string;
  readonly embedded: boolean;
  readonly children: ReactNode;
}) {
  const { threadKey, embedded, children } = props;
  const reopensAtLastMessage = useClientSettings(
    (settings) => settings.openThreadsAtLastUserMessage,
  );
  const limit = embedded || reopensAtLastMessage ? 1 : KEPT_THREADS;
  const [slots, setSlots] = useState(() => showThread(NO_SLOTS, threadKey, limit));
  let current = slots;
  if (slots.mounted.find((slot) => slot.id === slots.recent[0])?.threadKey !== threadKey) {
    current = showThread(slots, threadKey, limit);
    setSlots(current);
  }
  return (
    <div className="relative min-h-0 flex-1">
      {current.mounted.map((slot) => {
        const away = slot.id !== current.recent[0];
        return (
          <div
            key={slot.id}
            ref={away ? pauseMedia : null}
            data-workspace-unavailable={away ? "true" : undefined}
            className={cn("absolute inset-0", away && "-z-1 [content-visibility:hidden]")}
          >
            <KeptThread away={away}>{children}</KeptThread>
          </div>
        );
      })}
    </div>
  );
}

function KeptThread({ away, children }: { readonly away: boolean; readonly children: ReactNode }) {
  const background = use(BackgroundThreadContext);
  const hidden = use(HiddenThreadContext);
  const [hold] = useState(createHolder<ShownThread>);
  const shown = hold(away, {
    children,
    canvas: use(ChatCanvasTimelineContext),
    find: use(ThreadFindTimelineContext),
    workspaceMutationId: use(WorkspaceMutationIdContext),
    pickModel: use(HandoffModelPickContext),
  });
  return (
    <KeptAwayContext value={away}>
      <BackgroundThreadContext value={background || away}>
        <HiddenThreadContext value={hidden || away}>
          <ChatCanvasTimelineContext value={shown.canvas}>
            <ThreadFindTimelineContext value={away && shown.find?.findOpen ? null : shown.find}>
              <WorkspaceMutationIdContext value={shown.workspaceMutationId}>
                <HandoffModelPickContext value={shown.pickModel}>
                  {shown.children}
                </HandoffModelPickContext>
              </WorkspaceMutationIdContext>
            </ThreadFindTimelineContext>
          </ChatCanvasTimelineContext>
        </HiddenThreadContext>
      </BackgroundThreadContext>
    </KeptAwayContext>
  );
}
