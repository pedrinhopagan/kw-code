import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { part, plural, useGT, useMessages } from "gt-react";
import {
  ActivityIcon,
  ArrowDownToLineIcon,
  BotIcon,
  ChevronDownIcon,
  ClockIcon,
  HistoryIcon,
} from "lucide-react";
import {
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";

import { useNowMinute } from "~/hooks/useNowMinute";
import { revealTimelineMessage } from "~/speech/readAloudHighlight";
import { usePrimarySettings } from "~/hooks/useSettings";
import { useOpenPrLink } from "~/lib/openPullRequestLink";
import { cn } from "~/lib/utils";
import {
  useAssistantMessageText,
  useQuietThreadShell,
  useThreadHistory,
  useTimelineVisibleTurnItems,
} from "~/state/entities";
import { formatUpcomingTimestamp } from "~/timestampFormat";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import {
  useLinkedPullRequestStatus,
  useLinkedThreadPullRequest,
} from "~/components/ThreadStatusIndicators";
import { Badge } from "~/components/ui/badge";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import {
  collectThreadPullRequestChips,
  formatCompactRelativeTime,
  deriveBackgroundWorkSummary,
  deriveThreadGoalSummary,
  findLatestAssistantTurnItem,
  resolveActiveSnoozedUntil,
  resolvePullRequestDisplayState,
  type GoalTextBlock,
  type ThreadRequestEntry,
  type ThreadBackgroundWorkSummary,
  type ThreadPullRequestChipSource,
  type ThreadPullRequestDisplayState,
} from "./threadDetailsGoal.logic";
import type { ThreadDetailsVisibility } from "~/components/chat/threadDetailsItems";
import { ThreadDetailsSection } from "~/components/chat/ThreadDetailsSection";

const MAX_COLLAPSED_PR_CHIPS = 2;

const CHIP_LAYOUT_CLASS = "min-w-0 max-w-full shrink";

const MERGED_BADGE_STYLE = { "--label": "var(--color-violet-500)" } as CSSProperties;

const ROW_INTERACTIVE_CLASS =
  "group/goal-row flex w-full min-w-0 cursor-pointer items-start gap-1.5 rounded-lg px-2.5 py-0.5 text-left outline-none transition-colors hover:bg-black/[0.035] active:bg-black/[0.05] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring dark:hover:bg-white/[0.08] dark:active:bg-white/[0.11]";

const PR_BADGE_VARIANT: Record<
  ThreadPullRequestDisplayState,
  "success" | "label" | "error" | "secondary"
> = {
  open: "success",
  merged: "label",
  closed: "error",
  draft: "secondary",
  unknown: "secondary",
};

function PullRequestChipContent({
  number,
  url,
  state,
  isDraft,
  baseRef,
  title,
  onOpen,
}: {
  readonly number: number;
  readonly url: string;
  readonly state: "open" | "closed" | "merged" | undefined;
  readonly isDraft: boolean | undefined;
  readonly baseRef: string | undefined;
  readonly title: string | undefined;
  readonly onOpen: (event: ReactMouseEvent<HTMLElement>, url: string) => void;
}) {
  const gt = useGT();
  const displayState = resolvePullRequestDisplayState(state, isDraft);
  const variant = PR_BADGE_VARIANT[displayState];
  const Icon =
    displayState === "merged"
      ? PullRequestGlyph.merged
      : displayState === "closed"
        ? PullRequestGlyph.closed
        : displayState === "draft"
          ? PullRequestGlyph.draft
          : PullRequestGlyph.pullRequest;

  const stateLabel = (() => {
    switch (displayState) {
      case "merged":
        return gt`mergeado`;
      case "closed":
        return gt`fechado`;
      case "draft":
        return gt`rascunho`;
      case "open":
        return gt`aberto`;
      case "unknown":
        return null;
    }
  })();

  const trimmedBase = baseRef?.trim() || null;
  const trimmedTitle = title?.trim() || null;
  const ariaLabel =
    trimmedBase !== null && stateLabel !== null
      ? gt`Abrir PR #${{ number }} para ${{ base: trimmedBase }}, ${{ state: stateLabel }}`
      : stateLabel !== null
        ? gt`Abrir PR #${{ number }}, ${{ state: stateLabel }}`
        : gt`Abrir PR #${{ number }}`;

  const button = (
    <Badge
      variant={variant}
      className={CHIP_LAYOUT_CLASS}
      {...(displayState === "merged" ? { style: MERGED_BADGE_STYLE } : {})}
      render={
        <button type="button" aria-label={ariaLabel} onClick={(event) => onOpen(event, url)} />
      }
    >
      <Icon aria-hidden className="size-3 shrink-0" />
      <span className="shrink-0 tabular-nums">{gt`PR #${{ number }}`}</span>
      {trimmedBase !== null ? (
        <span className="min-w-0 truncate opacity-85">
          <span aria-hidden>{"→ "}</span>
          {trimmedBase}
        </span>
      ) : null}
      {stateLabel !== null ? (
        <span className="shrink-0 opacity-85">
          <span aria-hidden>{"· "}</span>
          {stateLabel}
        </span>
      ) : null}
    </Badge>
  );

  if (trimmedTitle === null && trimmedBase === null) return button;

  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex min-w-0 max-w-full" />}>
        {button}
      </TooltipTrigger>
      <TooltipPopup side="left" sideOffset={16} className="max-w-64">
        <div className="flex flex-col gap-0.5">
          <span className="font-medium text-foreground">
            {trimmedTitle !== null
              ? gt`PR #${{ number }}: ${{ title: trimmedTitle }}`
              : gt`PR #${{ number }}`}
          </span>
          {trimmedBase !== null ? (
            <span className="text-muted-foreground">{gt`Base: ${{ base: trimmedBase }}`}</span>
          ) : null}
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}

function LinkedPullRequestChip({
  environmentId,
  projectId,
  source,
  onOpen,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | null;
  readonly source: ThreadPullRequestChipSource;
  readonly onOpen: (event: ReactMouseEvent<HTMLElement>, url: string) => void;
}) {
  const linked = useLinkedPullRequestStatus(environmentId, projectId, source.link);
  const fallback = useLinkedThreadPullRequest(
    source.link === null ? environmentId : null,
    source.fallback,
    source.link === null,
    undefined,
    source.fallback,
    projectId ?? undefined,
  );
  const pr = linked?.pr ?? fallback?.pr ?? null;
  return (
    <PullRequestChipContent
      number={source.number}
      url={source.url}
      state={pr?.state}
      isDraft={pr?.isDraft}
      baseRef={pr?.baseRef}
      title={pr?.title}
      onOpen={onOpen}
    />
  );
}

function BackgroundWorkChip({ summary }: { readonly summary: ThreadBackgroundWorkSummary }) {
  const gt = useGT();
  const Icon = summary.subagentCount > 0 ? BotIcon : ActivityIcon;

  const label =
    summary.subagentCount > 0 && summary.otherTaskCount > 0
      ? gt`${plural(
          { subagents: summary.subagentCount },
          {
            one: part`${{ subagents: summary.subagentCount }} agente`,
            other: part`${{ subagents: summary.subagentCount }} agentes`,
          },
        )} · ${plural(
          { tasks: summary.otherTaskCount },
          {
            one: part`${{ tasks: summary.otherTaskCount }} tarefa`,
            other: part`${{ tasks: summary.otherTaskCount }} tarefas`,
          },
        )}`
      : summary.subagentCount > 0
        ? gt`${plural(
            { count: summary.subagentCount },
            {
              one: part`${{ count: summary.subagentCount }} agente ativo`,
              other: part`${{ count: summary.subagentCount }} agentes ativos`,
            },
          )}`
        : gt`${plural(
            { count: summary.otherTaskCount },
            {
              one: part`${{ count: summary.otherTaskCount }} tarefa ativa`,
              other: part`${{ count: summary.otherTaskCount }} tarefas ativas`,
            },
          )}`;

  const badge = (
    <Badge variant="secondary" className={CHIP_LAYOUT_CLASS}>
      <Icon aria-hidden className="size-3 shrink-0" />
      <span className="truncate tabular-nums">{label}</span>
    </Badge>
  );

  if (summary.items.length === 0) return badge;

  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex min-w-0 max-w-full" />}>
        {badge}
      </TooltipTrigger>
      <TooltipPopup side="left" sideOffset={16} className="max-w-64">
        <div className="flex flex-col gap-0.5">
          {summary.items.map((item) => (
            <span key={item.id} className="truncate text-foreground">
              {item.label}
            </span>
          ))}
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}

function RequestTimelineRow({
  request,
  index,
  total,
  nowMs,
  onJump,
  revealOnMount = false,
}: {
  readonly request: ThreadRequestEntry;
  readonly index: number;
  readonly total: number;
  readonly nowMs: number;
  readonly onJump: (messageId: string) => void;
  readonly revealOnMount?: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const isFirst = index === 0;
  const isLast = index === total - 1;
  const when = formatCompactRelativeTime(request.at, nowMs, m);
  return (
    <li
      className="h-6"
      ref={
        revealOnMount
          ? (row) => {
              const list = row?.parentElement;
              if (list) list.scrollTop = list.scrollHeight;
            }
          : undefined
      }
    >
      <button
        type="button"
        aria-label={gt`Ir para o pedido ${{ position: index + 1 }}`}
        onClick={() => onJump(request.messageId)}
        className="group/request flex h-full w-full min-w-0 cursor-pointer items-center gap-2 rounded-md pe-1.5 text-left outline-none transition-colors hover:bg-black/[0.035] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring dark:hover:bg-white/[0.08]"
      >
        <span aria-hidden className="relative flex h-full w-4 shrink-0 justify-center">
          <span
            className={cn(
              "absolute w-px bg-foreground/15",
              isFirst ? "top-1/2" : "top-0",
              isLast ? "bottom-1/2" : "bottom-0",
            )}
          />
          <span
            className={cn(
              "relative my-auto size-1.5 rounded-full",
              isLast
                ? "bg-info ring-3 ring-info/20"
                : isFirst
                  ? "bg-foreground/60"
                  : "bg-muted-foreground/50 group-hover/request:bg-foreground/70",
            )}
          />
        </span>
        <span
          className={cn(
            "min-w-0 flex-1 truncate text-xs/snug",
            isLast
              ? "text-foreground/85"
              : "text-muted-foreground group-hover/request:text-foreground/80",
          )}
        >
          {request.text}
        </span>
        {when !== null ? (
          <span className="shrink-0 text-2xs text-muted-foreground/70 tabular-nums">{when}</span>
        ) : null}
      </button>
    </li>
  );
}

function RequestTimeline({
  requests,
  nowMs,
  onJump,
}: {
  readonly requests: ReadonlyArray<ThreadRequestEntry>;
  readonly nowMs: number;
  readonly onJump: (messageId: string) => void;
}) {
  const gt = useGT();
  const [first, ...rest] = requests;
  if (!first) return null;
  return (
    <div className="flex flex-col px-2">
      <div className="flex items-center justify-between px-0.5 pb-0.5 text-2xs font-medium text-muted-foreground/80">
        <span>{gt`Pedidos`}</span>
        <span className="tabular-nums">{requests.length}</span>
      </div>
      <ol>
        <RequestTimelineRow
          request={first}
          index={0}
          total={requests.length}
          nowMs={nowMs}
          onJump={onJump}
        />
      </ol>
      <ol className="max-h-15 overflow-y-auto overscroll-contain">
        {rest.map((request, offset) => (
          <RequestTimelineRow
            key={request.messageId}
            request={request}
            index={offset + 1}
            total={requests.length}
            nowMs={nowMs}
            onJump={onJump}
            revealOnMount={offset === rest.length - 1}
          />
        ))}
      </ol>
    </div>
  );
}

function GoalJumpText({
  block,
  textClassName,
  prefix,
  label,
  onJump,
}: {
  readonly block: GoalTextBlock;
  readonly textClassName: string;
  readonly prefix: ReactNode;
  readonly label: string;
  readonly onJump: () => void;
}) {
  return (
    <button type="button" aria-label={label} onClick={onJump} className={ROW_INTERACTIVE_CLASS}>
      <span className={cn("line-clamp-1 min-w-0 flex-1 wrap-anywhere", textClassName)}>
        {prefix}
        {block.preview}
      </span>
      <ArrowDownToLineIcon
        aria-hidden
        className="mt-0.5 size-3 shrink-0 text-muted-foreground/60 group-hover/goal-row:text-foreground/80"
      />
    </button>
  );
}

function ExpandableGoalText({
  block,
  expanded,
  onToggle,
  clampClass,
  textClassName,
  prefix,
  trailingIndicator,
  expandLabel,
  collapseLabel,
}: {
  readonly block: GoalTextBlock;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly clampClass: "line-clamp-1" | "line-clamp-2";
  readonly textClassName: string;
  readonly prefix?: ReactNode;
  readonly trailingIndicator?: ReactNode;
  readonly expandLabel: string;
  readonly collapseLabel: string;
}) {
  const body = expanded ? (
    <span
      className={cn(
        "block max-h-40 min-w-0 flex-1 overflow-y-auto whitespace-pre-line wrap-anywhere",
        textClassName,
      )}
    >
      {prefix}
      {block.full}
    </span>
  ) : (
    <span className={cn("min-w-0 flex-1 wrap-anywhere", clampClass, textClassName)}>
      {prefix}
      {block.preview}
    </span>
  );

  if (!block.expandable) {
    return (
      <div className="flex min-w-0 items-start gap-1.5 px-2.5 py-0.5">
        {body}
        {trailingIndicator}
      </div>
    );
  }

  return (
    <div className="flex min-w-0 items-start gap-0.5">
      <button
        type="button"
        aria-expanded={expanded}
        aria-label={expanded ? collapseLabel : expandLabel}
        onClick={onToggle}
        className={cn(ROW_INTERACTIVE_CLASS, "flex-1")}
      >
        {body}
        <ChevronDownIcon
          aria-hidden
          className={cn(
            "mt-0.5 size-3 shrink-0 text-muted-foreground/60 transition-transform duration-150 group-hover/goal-row:text-foreground/80 motion-reduce:transition-none",
            expanded && "rotate-180",
          )}
        />
      </button>
      {trailingIndicator ? (
        <span className="mt-1 me-1.5 flex shrink-0 items-center">{trailingIndicator}</span>
      ) : null}
    </div>
  );
}

interface ExpandedState {
  readonly key: string;
  readonly objective: boolean;
  readonly latestRequest: boolean;
  readonly lastReply: boolean;
  readonly allPrs: boolean;
}

const DEFAULT_EXPANDED = {
  objective: false,
  latestRequest: false,
  lastReply: false,
  allPrs: false,
};

export function ThreadDetailsGoal({
  threadRef,
  visible,
  density,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly visible: ThreadDetailsVisibility;
  readonly density: "full" | "compact" | "essential";
}) {
  const gt = useGT();
  const m = useMessages();
  const thread = useQuietThreadShell(threadRef);
  const showSecondaryRows = density !== "essential";
  const timelineRef =
    visible.objective || (showSecondaryRows && (visible.requests || visible.lastReply))
      ? threadRef
      : null;
  const visibleTurnItems = useTimelineVisibleTurnItems(timelineRef);
  const history = useThreadHistory(timelineRef);
  const latestAssistant =
    visible.lastReply && showSecondaryRows ? findLatestAssistantTurnItem(visibleTurnItems) : null;
  const liveAssistantText = useAssistantMessageText(
    latestAssistant?.streaming ? threadRef : null,
    latestAssistant?.id,
  );
  const openPrLink = useOpenPrLink(threadRef);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const nowMinute = useNowMinute();
  const nowIso = `${nowMinute}:00Z`;
  const nowMs = Date.parse(nowIso);

  const threadKey = `${threadRef.environmentId}:${threadRef.threadId}`;
  const [expandedState, setExpandedState] = useState<ExpandedState>({
    key: threadKey,
    ...DEFAULT_EXPANDED,
  });
  const expanded =
    expandedState.key === threadKey ? expandedState : { key: threadKey, ...DEFAULT_EXPANDED };
  const toggleField = (field: keyof typeof DEFAULT_EXPANDED) => {
    setExpandedState((current) => {
      const base = current.key === threadKey ? current : { key: threadKey, ...DEFAULT_EXPANDED };
      return { ...base, [field]: !base[field] };
    });
  };

  const jumpToMessage = (messageId: string | null) => {
    if (messageId === null || !revealTimelineMessage(`${threadKey}:${messageId}`)) return;
    window.setTimeout(() => {
      document
        .querySelector(`[data-timeline-row-id="${CSS.escape(messageId)}"]`)
        ?.animate(
          [
            { backgroundColor: "color-mix(in oklab, var(--info) 22%, transparent)" },
            { backgroundColor: "transparent" },
          ],
          { duration: 1400, easing: "ease-out" },
        );
    }, 450);
  };

  const latestVisible = thread?.source?.latestVisibleMessage;
  const summary = deriveThreadGoalSummary({
    visibleTurnItems,
    hasMoreHistory: history.hasMoreHistory,
    liveAssistantText,
    liveAssistantItemId: latestAssistant?.id,
    threadTitle: thread?.title,
    providerGoalObjective: thread?.goal?.objective,
    latestVisibleAssistantText: latestVisible?.role === "assistant" ? latestVisible.text : null,
  });

  const statusThread = visible.threadStatus ? thread : null;
  const prChips = collectThreadPullRequestChips(statusThread);
  const backgroundWork = deriveBackgroundWorkSummary(statusThread);
  const snoozedUntil = resolveActiveSnoozedUntil(statusThread, nowIso);
  const snoozeLabel =
    snoozedUntil !== null
      ? formatUpcomingTimestamp(snoozedUntil, timestampFormat, nowMs, undefined, m)
      : "";

  const objective = visible.objective ? summary.objective : null;
  const hasChips = prChips.length > 0 || backgroundWork !== null || snoozeLabel.length > 0;
  const showRequests = visible.requests && showSecondaryRows && summary.requests.length > 1;
  const showLastReply =
    visible.lastReply && showSecondaryRows && summary.lastAssistantReply !== null;

  if (objective === null && !hasChips && !showRequests && !showLastReply) {
    return null;
  }

  const visiblePrChips = expanded.allPrs ? prChips : prChips.slice(0, MAX_COLLAPSED_PR_CHIPS);
  const hiddenPrCount = prChips.length - visiblePrChips.length;
  const objectiveClamp =
    density === "essential" || (showRequests && showLastReply) ? "line-clamp-1" : "line-clamp-2";

  const partialHistoryHint =
    summary.objectiveSource === "oldest_loaded" ? (
      <Tooltip>
        <TooltipTrigger
          render={
            <span
              className="inline-flex shrink-0 items-center text-muted-foreground/65"
              aria-label={gt`Histórico anterior ainda não carregado`}
            />
          }
        >
          <HistoryIcon aria-hidden className="size-3" />
        </TooltipTrigger>
        <TooltipPopup side="left" sideOffset={16} className="max-w-56">
          {gt`Histórico anterior ainda não carregado. Mostrando a primeira mensagem visível.`}
        </TooltipPopup>
      </Tooltip>
    ) : null;

  return (
    <ThreadDetailsSection
      data-thread-details-goal
      headingId="thread-details-goal-heading"
      title={gt`Resumo da conversa`}
      showHeading={false}
      separated={false}
    >
      <div className="flex flex-col gap-1">
        {objective !== null ? (
          <ExpandableGoalText
            block={objective}
            expanded={expanded.objective}
            onToggle={() => toggleField("objective")}
            clampClass={objectiveClamp}
            textClassName="text-xs/snug font-medium text-foreground/90"
            trailingIndicator={partialHistoryHint}
            expandLabel={gt`Expandir objetivo`}
            collapseLabel={gt`Recolher objetivo`}
          />
        ) : null}

        {hasChips ? (
          <div className="flex flex-wrap items-center gap-1 px-2.5 py-0.5">
            {visiblePrChips.map((source) => (
              <LinkedPullRequestChip
                key={source.key}
                environmentId={threadRef.environmentId}
                projectId={thread?.projectId ?? null}
                source={source}
                onOpen={openPrLink}
              />
            ))}
            {hiddenPrCount > 0 ? (
              <Badge
                variant="secondary"
                className={CHIP_LAYOUT_CLASS}
                render={
                  <button
                    type="button"
                    aria-expanded={false}
                    aria-label={gt`Mostrar mais ${plural(
                      { count: hiddenPrCount },
                      {
                        one: part`${{ count: hiddenPrCount }} PR`,
                        other: part`${{ count: hiddenPrCount }} PRs`,
                      },
                    )}`}
                    onClick={() => toggleField("allPrs")}
                  />
                }
              >
                <span className="tabular-nums">
                  {gt`+${plural(
                    { count: hiddenPrCount },
                    {
                      one: part`${{ count: hiddenPrCount }} PR`,
                      other: part`${{ count: hiddenPrCount }} PRs`,
                    },
                  )}`}
                </span>
              </Badge>
            ) : expanded.allPrs && prChips.length > MAX_COLLAPSED_PR_CHIPS ? (
              <Badge
                variant="secondary"
                className={CHIP_LAYOUT_CLASS}
                render={
                  <button
                    type="button"
                    aria-expanded={true}
                    onClick={() => toggleField("allPrs")}
                  />
                }
              >
                {gt`Menos`}
              </Badge>
            ) : null}
            {backgroundWork !== null ? <BackgroundWorkChip summary={backgroundWork} /> : null}
            {snoozeLabel.length > 0 ? (
              <Badge variant="secondary" className={CHIP_LAYOUT_CLASS}>
                <ClockIcon aria-hidden className="size-3 shrink-0" />
                <span className="truncate tabular-nums">
                  {gt`Adiada até ${{ time: snoozeLabel }}`}
                </span>
              </Badge>
            ) : null}
          </div>
        ) : null}

        {showRequests ? (
          <RequestTimeline requests={summary.requests} nowMs={nowMs} onJump={jumpToMessage} />
        ) : null}

        {showLastReply &&
        summary.lastAssistantReply !== null &&
        summary.lastAssistantReplyMessageId !== null ? (
          <GoalJumpText
            block={summary.lastAssistantReply}
            textClassName="text-xs/snug text-muted-foreground"
            prefix={
              <span className="font-medium text-muted-foreground/80">{gt`Onde paramos:`} </span>
            }
            label={gt`Ir para a última resposta`}
            onJump={() => jumpToMessage(summary.lastAssistantReplyMessageId)}
          />
        ) : showLastReply && summary.lastAssistantReply !== null ? (
          <ExpandableGoalText
            block={summary.lastAssistantReply}
            expanded={expanded.lastReply}
            onToggle={() => toggleField("lastReply")}
            clampClass="line-clamp-1"
            textClassName="text-xs/snug text-muted-foreground"
            prefix={
              <span className="font-medium text-muted-foreground/80">{gt`Onde paramos:`} </span>
            }
            expandLabel={gt`Expandir última resposta`}
            collapseLabel={gt`Recolher última resposta`}
          />
        ) : null}
      </div>
    </ThreadDetailsSection>
  );
}
