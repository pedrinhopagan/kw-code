import { findProjectForChangeRequest } from "@t3tools/client-runtime/change-request-links";
import { resolveCheckoutBranch } from "@t3tools/client-runtime/checkout-branch";
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import { selectEnvironmentQueryData } from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { PullRequestRef } from "@t3tools/contracts/pullRequest";
import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react";
import { GitCompareArrowsIcon } from "lucide-react";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { useState, type ReactNode } from "react";

import { useComposerDraftStore, type DraftId } from "~/composerDraftStore";
import { useProject, useProjects, useQuietThreadShell, useServerConfigs } from "~/state/entities";
import { pullRequestEnvironment } from "~/state/pullRequests";
import { useEnvironmentQuery, useEnvironmentQuerySelector } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useEnvironmentScope } from "~/state/session";
import { vcsEnvironment } from "~/state/vcs";
import {
  resolveBranchToolbarPrBranch,
  resolveBranchToolbarValue,
  type EnvMode,
} from "~/components/BranchToolbar.logic";
import {
  resolveDisplayedThreadPr,
  useThreadDisplayedPullRequest,
} from "~/components/ThreadStatusIndicators";
import { Badge } from "~/components/ui/badge";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import {
  BRANCH_REFS_CACHE_LIMIT,
  applyBaseOverride,
  buildBranchBaseOptions,
  resolveBranchActionNeeds,
  findCurrentVcsRef,
  resolveBranchStateSummary,
  resolveThreadBranchBase,
  type BranchAgentAction,
  type BranchAgentRequest,
  type BranchStateSummary,
} from "./ThreadDetailsBranch.logic";
import { ThreadDetailsBranchBasePicker } from "./ThreadDetailsBranchBasePicker";
import { ThreadDetailsBranchModels, useBranchModelChoices } from "./ThreadDetailsBranchModels";
import { resolveBranchModelRuntime, supportsBranchTasks } from "./branchModels.logic";
import { providerInstanceEntriesFor } from "~/providerInstances";
import { ThreadDetailsControl } from "~/components/chat/ThreadDetailsControl";
import { ThreadDetailsSection } from "~/components/chat/ThreadDetailsSection";

interface ThreadDetailsBranchProps {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly projectId: ProjectId;
  readonly gitCwd: string | null;
  readonly worktreePath: string | null;
  readonly envMode: EnvMode;
  readonly draftId?: DraftId | undefined;
  readonly activeThreadBranchOverride?: string | null | undefined;
  readonly onRunBranchAgent?: ((request: BranchAgentRequest) => void) | undefined;
}

function formatStateBadgeLabel(
  summary: BranchStateSummary,
  gt: ReturnType<typeof useGT>,
): string | null {
  if (summary.kind === "default-branch") {
    return gt`branch padrão`;
  }
  if (summary.kind === "base-up-to-date" && summary.baseBranch !== null) {
    return gt`em dia com ${{ base: summary.baseBranch }}`;
  }
  if (summary.kind === "remote-diverged") {
    if (summary.remoteBehind > 0 && summary.remoteAhead > 0) {
      return gt`${{ behind: summary.remoteBehind }} atrás · ${{ ahead: summary.remoteAhead }} à frente no remoto`;
    }
    if (summary.remoteBehind > 0) {
      return gt`${{ behind: summary.remoteBehind }} atrás do remoto`;
    }
    if (summary.remoteAhead > 0) {
      return gt`${{ ahead: summary.remoteAhead }} à frente do remoto`;
    }
    return null;
  }
  if (summary.kind === "base-diverged" && summary.baseBranch !== null) {
    const base = summary.baseBranch;
    const { conflicting, behindBase, behindBaseUnknownCount, aheadBase } = summary;
    if (conflicting && behindBase !== null && aheadBase !== null) {
      return gt`conflito · ${{ behind: behindBase }} atrás de ${{ base }} · ${{ ahead: aheadBase }} à frente`;
    }
    if (conflicting && behindBase !== null) {
      return gt`conflito · ${{ behind: behindBase }} atrás de ${{ base }}`;
    }
    if (conflicting && behindBaseUnknownCount && aheadBase !== null) {
      return gt`conflito · atrás de ${{ base }} · ${{ ahead: aheadBase }} à frente`;
    }
    if (conflicting && behindBaseUnknownCount) {
      return gt`conflito · atrás de ${{ base }}`;
    }
    if (conflicting && aheadBase !== null) {
      return gt`conflito com ${{ base }} · ${{ ahead: aheadBase }} à frente`;
    }
    if (conflicting) {
      return gt`conflito com ${{ base }}`;
    }
    if (behindBase !== null && aheadBase !== null) {
      return gt`${{ behind: behindBase }} atrás de ${{ base }} · ${{ ahead: aheadBase }} à frente`;
    }
    if (behindBase !== null) {
      return gt`${{ behind: behindBase }} atrás de ${{ base }}`;
    }
    if (behindBaseUnknownCount && aheadBase !== null) {
      return gt`atrás de ${{ base }} · ${{ ahead: aheadBase }} à frente`;
    }
    if (behindBaseUnknownCount) {
      return gt`atrás de ${{ base }}`;
    }
    if (aheadBase !== null) {
      return gt`${{ ahead: aheadBase }} à frente de ${{ base }}`;
    }
  }
  return null;
}

export function ThreadDetailsBranch({
  environmentId,
  threadId,
  projectId,
  gitCwd,
  worktreePath,
  envMode,
  draftId,
  activeThreadBranchOverride,
  onRunBranchAgent,
}: ThreadDetailsBranchProps) {
  const gt = useGT();
  const threadRef = scopeThreadRef(environmentId, threadId);
  const project = useProject(scopeProjectRef(environmentId, projectId));
  const projects = useProjects();
  const serverConfig = useServerConfigs().get(environmentId);
  const serverThread = useQuietThreadShell(threadRef);
  const draftThread = useComposerDraftStore((store) =>
    draftId ? store.getDraftSession(draftId) : store.getDraftThreadByRef(threadRef),
  );
  const canOperateThread = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);

  const statusQuery = useEnvironmentQuery(
    gitCwd === null
      ? null
      : vcsEnvironment.status({
          environmentId,
          input: { cwd: gitCwd },
        }),
  );
  const status = statusQuery.data;

  const refsQuery = useEnvironmentQuery(
    gitCwd === null || status?.isRepo === false
      ? null
      : vcsEnvironment.listRefs({
          environmentId,
          input: { cwd: gitCwd, limit: BRANCH_REFS_CACHE_LIMIT },
        }),
  );
  const refs = refsQuery.data?.refs ?? [];

  const activeThreadBranch =
    activeThreadBranchOverride !== undefined
      ? activeThreadBranchOverride
      : (serverThread?.branch ?? draftThread?.branch ?? null);
  const resolvedBranch = resolveBranchToolbarValue({
    envMode,
    activeWorktreePath: worktreePath,
    activeThreadBranch,
    currentGitBranch: resolveCheckoutBranch(
      status,
      refs.find((refName) => refName.current)?.name ?? activeThreadBranch,
    ),
  });

  const branchPrBranch = resolveBranchToolbarPrBranch({
    activeThreadBranch,
    resolvedActiveBranch: resolvedBranch,
  });
  const branchPr = resolveDisplayedThreadPr({
    threadBranch: branchPrBranch,
    gitStatus: status,
    pullRequests: serverThread?.pullRequests,
  });
  const displayedPr = useThreadDisplayedPullRequest(
    environmentId,
    serverThread,
    branchPr,
    status?.sourceControlProvider,
  );

  const parsedPrLink =
    displayedPr.currentLink === null
      ? undefined
      : sourceControlClients.parseChangeRequestUrl(displayedPr.currentLink.url)?.link;
  const prProject =
    parsedPrLink === undefined ||
    (project !== null && findProjectForChangeRequest([project], parsedPrLink))
      ? project
      : (findProjectForChangeRequest(
          projects.filter((candidate) => candidate.environmentId === environmentId),
          parsedPrLink,
        ) ?? project);
  const repository = sourceControlClients.repositorySelector(prProject?.repositoryIdentity);
  const supportsPullRequests = serverConfig?.environment.capabilities.pullRequests === true;
  const prIsOpen = displayedPr.pr?.state === "open";
  const prReference: PullRequestRef | null =
    supportsPullRequests && prProject !== null && displayedPr.number !== undefined && prIsOpen
      ? displayedPr.currentLink
        ? {
            host: displayedPr.currentLink.host,
            repository: displayedPr.currentLink.repository,
            number: displayedPr.currentLink.number,
            projectId: prProject.id as ProjectId,
          }
        : repository !== null
          ? {
              projectId: prProject.id as ProjectId,
              repository,
              number: displayedPr.number,
            }
          : null
      : null;

  const prDetailAtom =
    prReference === null
      ? null
      : pullRequestEnvironment.detail({
          environmentId,
          input: { ...prReference, allowStale: false },
        });
  const prDetail = useEnvironmentQuerySelector(prDetailAtom, selectEnvironmentQueryData);
  const [baseOverride, setBaseOverride] = useBranchBaseOverride(`${environmentId}:${threadId}`);
  const providers = useAtomValue(serverEnvironment.providersValueAtom(environmentId));
  const [modelChoices, setModelChoice] = useBranchModelChoices(environmentId);

  if (gitCwd === null || status?.isRepo === false) return null;
  if (status === null && resolvedBranch === null) return null;

  const snapshot = displayedPr.currentLink?.snapshot ?? null;
  const prBaseRef = prDetail?.baseBranch ?? displayedPr.pr?.baseRef ?? snapshot?.baseBranch ?? null;
  const autoBase = resolveThreadBranchBase({ prBaseRef, refs, status });
  const base = applyBaseOverride(autoBase, baseOverride);
  const baseBranch = base.baseBranch;

  const currentRef = findCurrentVcsRef(refs, resolvedBranch);

  const openPrState = prDetail?.state ?? displayedPr.pr?.state ?? snapshot?.state;
  const openPrHead = prDetail?.headBranch ?? displayedPr.pr?.headRef ?? snapshot?.headBranch;
  const openPrBase = prDetail?.baseBranch ?? displayedPr.pr?.baseRef ?? snapshot?.baseBranch;
  const openPr =
    openPrState === "open" && openPrHead && openPrBase
      ? {
          headRef: openPrHead,
          baseRef: openPrBase,
          mergeability: prDetail?.mergeability ?? snapshot?.mergeability,
          rebaseRequired: prDetail?.rebaseRequired ?? snapshot?.rebaseRequired,
          baseComparison: prDetail?.baseComparison,
          behindBy: prDetail?.behindBy,
        }
      : null;

  const summary = resolveBranchStateSummary({
    branchName: resolvedBranch,
    base,
    status,
    currentRef,
    openPr,
  });
  const badgeLabel = summary === null ? null : formatStateBadgeLabel(summary, gt);
  const needs = resolveBranchActionNeeds({ base, summary, status });
  const baseOptions = buildBranchBaseOptions({
    refs,
    currentBranch: resolvedBranch,
    remoteNames: base.remoteNames,
  });

  const isOnBase = resolvedBranch !== null && baseBranch !== null && resolvedBranch === baseBranch;
  const actionsDisabled =
    baseBranch === null ||
    resolvedBranch === null ||
    isOnBase ||
    !canOperateThread ||
    onRunBranchAgent === undefined;

  const disabledReason =
    resolvedBranch === null
      ? gt`HEAD destacado: selecione uma branch antes.`
      : isOnBase && baseBranch !== null
        ? gt`Esta conversa já está na branch ${{ base: baseBranch }}.`
        : !canOperateThread
          ? gt`Sem permissão para enviar mensagens nesta conversa.`
          : onRunBranchAgent === undefined
            ? gt`Terminal indisponível nesta conversa.`
            : null;

  const modelEntries =
    serverConfig === undefined
      ? []
      : providerInstanceEntriesFor(providers ?? [], serverConfig.settings, projectId).filter(
          supportsBranchTasks,
        );

  const runBranchAgent = (action: BranchAgentAction) => {
    if (baseBranch === null || resolvedBranch === null || serverConfig === undefined) return;
    onRunBranchAgent?.({
      action,
      branch: resolvedBranch,
      baseBranch,
      pullRequestUrl: openPr === null ? null : (displayedPr.currentLink?.url ?? null),
      models: {
        commit: resolveBranchModelRuntime(modelChoices.commit, modelEntries, serverConfig.settings),
        conflict: resolveBranchModelRuntime(
          modelChoices.conflict,
          modelEntries,
          serverConfig.settings,
        ),
      },
    });
  };

  const pullLabel = "Pull";
  const pushLabel = "Push";
  const showPull = needs.pull === "yes";
  const showPush = needs.push === "yes";

  return (
    <ThreadDetailsSection
      headingId="thread-details-branch-heading"
      title={gt`Branch`}
      showHeading={false}
      data-thread-details-compact-rows
    >
      <div className="flex flex-col">
        {(summary !== null && badgeLabel !== null) || showPull || showPush ? (
          <div className="flex min-w-0 items-center gap-1.5 px-2.5">
            {summary !== null && badgeLabel !== null ? (
              <Badge variant={summary.tone} className="min-w-0 shrink">
                <SharedTooltipTrigger
                  render={<span className="truncate tabular-nums" />}
                  label={badgeLabel}
                >
                  {badgeLabel}
                </SharedTooltipTrigger>
              </Badge>
            ) : null}
            {showPull || showPush ? (
              <ThreadDetailsBranchModels
                environmentId={environmentId}
                entries={modelEntries}
                choices={modelChoices}
                onChange={setModelChoice}
              />
            ) : null}
          </div>
        ) : null}

        {baseBranch !== null && (showPull || showPush || base.baseSource === "manual") ? (
          <div className="mt-2 flex min-w-0 items-center gap-1.5 px-2.5">
            <ThreadDetailsBranchBasePicker
              baseBranch={baseBranch}
              autoBaseBranch={autoBase.baseBranch}
              prBaseBranch={openPr?.baseRef ?? null}
              options={baseOptions}
              disabled={baseOptions.length === 0}
              onSelect={setBaseOverride}
            />
            {showPull ? (
              <BranchActionButton
                label={pullLabel}
                icon={<GitCompareArrowsIcon className="size-3 shrink-0" aria-hidden />}
                disabled={actionsDisabled}
                onClick={() => runBranchAgent("pull-base")}
                detail={
                  disabledReason ??
                  gt`Traz ${{ base: baseBranch }} para esta branch com git no terminal; a IA só entra se houver conflito.`
                }
                title={gt`Pull de ${{ base: baseBranch }}`}
              />
            ) : null}
            {showPush ? (
              <BranchActionButton
                label={pushLabel}
                icon={<PullRequestGlyph.merged className="size-3 shrink-0" aria-hidden />}
                disabled={actionsDisabled}
                onClick={() => runBranchAgent("push-base")}
                detail={
                  disabledReason ??
                  gt`Faz commit, atualiza e integra em ${{ base: baseBranch }} com git; a IA só escreve a mensagem do commit e resolve conflitos. Se der certo, move a thread para Concluídas e avisa.`
                }
                title={gt`Push para ${{ base: baseBranch }}`}
              />
            ) : null}
          </div>
        ) : null}
      </div>
    </ThreadDetailsSection>
  );
}

function BranchActionButton(props: {
  readonly label: string;
  readonly title: string;
  readonly detail: string;
  readonly icon: ReactNode;
  readonly disabled: boolean;
  readonly onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="flex min-w-0 flex-1" />}>
        <ThreadDetailsControl
          part="meta"
          disabled={props.disabled}
          tone="primary"
          className="h-6 w-full min-w-0 justify-center"
          aria-label={props.title}
          onClick={props.onClick}
        >
          {props.icon}
          <span className="truncate">{props.label}</span>
        </ThreadDetailsControl>
      </TooltipTrigger>
      <TooltipPopup side="bottom" sideOffset={6}>
        <div className="flex max-w-60 flex-col gap-0.5">
          <span className="text-foreground">{props.title}</span>
          <span className="text-muted-foreground">{props.detail}</span>
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}

const BRANCH_BASE_STORAGE_PREFIX = "t3.branchBase.";

function readBranchBaseOverride(key: string): string | null {
  try {
    return window.localStorage.getItem(BRANCH_BASE_STORAGE_PREFIX + key);
  } catch {
    return null;
  }
}

function useBranchBaseOverride(key: string): [string | null, (branch: string | null) => void] {
  const [state, setState] = useState(() => ({ key, value: readBranchBaseOverride(key) }));
  const value = state.key === key ? state.value : readBranchBaseOverride(key);
  const update = (branch: string | null) => {
    setState({ key, value: branch });
    try {
      if (branch === null) window.localStorage.removeItem(BRANCH_BASE_STORAGE_PREFIX + key);
      else window.localStorage.setItem(BRANCH_BASE_STORAGE_PREFIX + key, branch);
    } catch {
      return;
    }
  };
  return [value, update];
}
