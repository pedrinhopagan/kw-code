import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import { useRouter } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";

import {
  resolveThreadStatusPresentation,
  TopStatusIcon,
} from "~/components/sidebar/SidebarThreadRow";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useDelegatedUnderParent, useProjects, useVisibleThreadShells } from "~/state/entities";
import { revealThreadPopout } from "~/threadPopoutStore";
import { buildThreadRouteParams } from "~/threadRoutes";
import { collectThreadNotices, type ThreadNotice } from "./threadNotices.logic";

export function ThreadNotices() {
  const gt = useGT();
  const m = useMessages();
  const router = useRouter();
  const projects = useProjects();
  const now = `${useNowMinute()}:00Z`;
  const notices = collectThreadNotices(useVisibleThreadShells(), useDelegatedUnderParent(), now);

  const open = ({ thread }: ThreadNotice) => {
    const threadRef = scopeThreadRef(thread.environmentId, thread.id);
    if (revealThreadPopout(threadRef)) return;
    void window.desktopBridge?.revealWindow();
    void router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(threadRef),
    });
  };

  return (
    <section className="min-w-0">
      <h2 className="flex items-baseline gap-2 border-b border-border/70 pb-2.5 text-base font-semibold">
        {gt`Notificações`}
        {notices.length > 0 ? (
          <span className="text-xs font-medium text-muted-foreground">{notices.length}</span>
        ) : null}
      </h2>
      {notices.length === 0 ? (
        <p className="py-3 text-sm text-muted-foreground">{gt`Nada esperando por você.`}</p>
      ) : (
        <ul>
          {notices.map((notice) => {
            const { thread } = notice;
            const status = resolveThreadStatusPresentation(gt, {
              status: notice.status,
              goal: false,
              woke: false,
              unread: notice.unread,
            });
            const project = projects.find(
              (candidate) =>
                candidate.environmentId === thread.environmentId &&
                candidate.id === thread.projectId,
            );
            return (
              <li
                key={scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))}
                className="border-b border-border/70 last:border-b-0"
              >
                <button
                  type="button"
                  className="flex w-full min-w-0 cursor-pointer items-start gap-3 rounded-md px-2 py-2.5 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  onClick={() => open(notice)}
                >
                  {status ? (
                    <span className="flex h-5 items-center">
                      <TopStatusIcon icon={status.icon} className={`size-4 ${status.className}`} />
                    </span>
                  ) : null}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{thread.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {[status?.label, project?.title].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs leading-5 text-muted-foreground tabular-nums">
                    {formatRelativeTimeLabel(notice.at, m, Date.parse(now))}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
