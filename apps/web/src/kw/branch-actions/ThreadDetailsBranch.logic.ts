import { PANEL_AGENT } from "../panelAgent";
import { branchAgentAnimationEnv, branchAgentScript } from "./branchAgentTerminal";
import type { BranchModelRuntimes } from "./branchModels.logic";
import type { VcsRef, VcsStatusResult } from "@t3tools/contracts/git";
import type {
  PullRequestBaseComparison,
  PullRequestMergeability,
} from "@t3tools/contracts/pullRequest";

export type ThreadBranchBaseSource = "pr" | "dev" | "default" | "fallback" | "manual";

export interface ResolvedThreadBranchBase {
  readonly baseBranch: string | null;
  readonly baseSource: ThreadBranchBaseSource | null;
  readonly defaultBranch: string | null;
  readonly statusBaseBranch: string | null;
  readonly remoteNames: ReadonlyArray<string>;
}

export interface OpenPullRequestBranchInfo {
  readonly headRef: string;
  readonly baseRef: string;
  readonly mergeability?: PullRequestMergeability | undefined;
  readonly rebaseRequired?: boolean | undefined;
  readonly baseComparison?: PullRequestBaseComparison | undefined;
  readonly behindBy?: number | undefined;
}

export interface BranchStateSummary {
  readonly tone: "error" | "warning" | "success" | "secondary";
  readonly kind: "base-diverged" | "base-up-to-date" | "default-branch" | "remote-diverged";
  readonly baseBranch: string | null;
  readonly conflicting: boolean;
  readonly behindBase: number | null;
  readonly behindBaseUnknownCount: boolean;
  readonly aheadBase: number | null;
  readonly remoteBehind: number;
  readonly remoteAhead: number;
  readonly upstreamLabel: string | null;
  readonly tracksBaseDirectly: boolean;
  readonly hasKnownBehindBase: boolean;
}

export const BRANCH_REFS_CACHE_LIMIT = 100;

function stripKnownRemotePrefix(value: string, remoteNames: ReadonlyArray<string>): string | null {
  const sortedRemotes = [...remoteNames].toSorted((left, right) => right.length - left.length);
  for (const remote of sortedRemotes) {
    const prefix = `${remote}/`;
    if (value.startsWith(prefix) && value.length > prefix.length) {
      return value.slice(prefix.length);
    }
  }
  return null;
}

function collectRemoteNames(refs: ReadonlyArray<VcsRef>): ReadonlyArray<string> {
  const names = new Set<string>();
  for (const ref of refs) {
    if (ref.remoteName) {
      names.add(ref.remoteName);
    }
  }
  return [...names];
}

function normalizeBranchRefName(
  raw: string | null | undefined,
  remoteNames: ReadonlyArray<string> = [],
): string | null {
  const trimmed = raw?.trim() ?? "";
  if (trimmed.length === 0) return null;
  if (trimmed.startsWith("refs/heads/")) {
    const branch = trimmed.slice("refs/heads/".length);
    return branch.length > 0 ? branch : null;
  }
  if (trimmed.startsWith("refs/remotes/")) {
    const withoutPrefix = trimmed.slice("refs/remotes/".length);
    const stripped = stripKnownRemotePrefix(withoutPrefix, remoteNames);
    if (stripped !== null) return stripped;
    const slashIndex = withoutPrefix.indexOf("/");
    if (slashIndex > 0 && slashIndex + 1 < withoutPrefix.length) {
      return withoutPrefix.slice(slashIndex + 1);
    }
    return withoutPrefix.length > 0 ? withoutPrefix : null;
  }
  const stripped = stripKnownRemotePrefix(trimmed, remoteNames);
  if (stripped !== null) return stripped;
  if (remoteNames.length === 0 && trimmed.startsWith("origin/") && trimmed.length > 7) {
    return trimmed.slice(7);
  }
  return trimmed;
}

function normalizePullRequestBaseRef(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim() ?? "";
  if (trimmed.length === 0) return null;
  if (trimmed.startsWith("refs/heads/")) {
    const branch = trimmed.slice("refs/heads/".length);
    return branch.length > 0 ? branch : null;
  }
  return trimmed;
}

function formatUpstreamLabel(upstreamRef: string | undefined): string | null {
  const trimmed = upstreamRef?.trim() ?? "";
  if (trimmed.length === 0) return null;
  if (trimmed.startsWith("refs/remotes/")) {
    const stripped = trimmed.slice("refs/remotes/".length);
    return stripped.length > 0 ? stripped : null;
  }
  if (trimmed.startsWith("refs/heads/")) {
    const stripped = trimmed.slice("refs/heads/".length);
    return stripped.length > 0 ? stripped : null;
  }
  return trimmed;
}

function resolveDefaultBranchName(input: {
  readonly refs: ReadonlyArray<VcsRef>;
  readonly status: VcsStatusResult | null;
}): string | null {
  const localDefault = input.refs.find((ref) => ref.isDefault && !ref.isRemote);
  if (localDefault) return localDefault.name;
  const anyDefault = input.refs.find((ref) => ref.isDefault);
  if (anyDefault) {
    if (
      anyDefault.isRemote &&
      anyDefault.remoteName &&
      anyDefault.name.startsWith(`${anyDefault.remoteName}/`)
    ) {
      const stripped = anyDefault.name.slice(anyDefault.remoteName.length + 1);
      if (stripped.length > 0) return stripped;
    }
    return anyDefault.name;
  }
  if (input.status?.isDefaultRef && input.status.refName) {
    return input.status.refName;
  }
  return null;
}

export function resolveThreadBranchBase(input: {
  readonly prBaseRef: string | null | undefined;
  readonly refs: ReadonlyArray<VcsRef>;
  readonly status: VcsStatusResult | null;
}): ResolvedThreadBranchBase {
  const remoteNames = collectRemoteNames(input.refs);
  const defaultBranch = resolveDefaultBranchName({ refs: input.refs, status: input.status });
  const statusBaseBranch = normalizeBranchRefName(
    input.status?.branchChanges?.baseRef,
    remoteNames,
  );
  const prBase = normalizePullRequestBaseRef(input.prBaseRef);

  const hasDev = input.refs.some((ref) => normalizeBranchRefName(ref.name, remoteNames) === "dev");
  const baseBranch = prBase ?? (hasDev ? "dev" : (defaultBranch ?? statusBaseBranch));
  return {
    baseBranch,
    baseSource:
      prBase !== null
        ? "pr"
        : hasDev
          ? "dev"
          : defaultBranch !== null
            ? "default"
            : statusBaseBranch !== null
              ? "fallback"
              : null,
    defaultBranch,
    statusBaseBranch,
    remoteNames,
  };
}

export function resolveBranchStateSummary(input: {
  readonly branchName: string | null;
  readonly base: ResolvedThreadBranchBase;
  readonly status: VcsStatusResult | null;
  readonly currentRef: VcsRef | null;
  readonly openPr: OpenPullRequestBranchInfo | null;
}): BranchStateSummary | null {
  const { branchName, base, status, currentRef, openPr } = input;
  if (!branchName || !status || !status.isRepo) return null;

  const { baseBranch, baseSource, remoteNames } = base;
  const upstreamLabel = formatUpstreamLabel(currentRef?.upstreamRef);
  const upstreamBranch = normalizeBranchRefName(currentRef?.upstreamRef, remoteNames);
  const isOnBase = baseBranch !== null && branchName === baseBranch;

  if (isOnBase) {
    if (status.hasUpstream && (status.behindCount > 0 || status.aheadCount > 0)) {
      return {
        tone: status.behindCount > 0 ? "warning" : "secondary",
        kind: "remote-diverged",
        baseBranch,
        conflicting: false,
        behindBase: null,
        behindBaseUnknownCount: false,
        aheadBase: null,
        remoteBehind: status.behindCount,
        remoteAhead: status.aheadCount,
        upstreamLabel,
        tracksBaseDirectly: true,
        hasKnownBehindBase: true,
      };
    }
    if (status.isDefaultRef || baseSource === "default") {
      return {
        tone: "secondary",
        kind: "default-branch",
        baseBranch,
        conflicting: false,
        behindBase: null,
        behindBaseUnknownCount: false,
        aheadBase: null,
        remoteBehind: 0,
        remoteAhead: 0,
        upstreamLabel,
        tracksBaseDirectly: status.hasUpstream,
        hasKnownBehindBase: status.hasUpstream,
      };
    }
    return null;
  }

  if (baseBranch !== null) {
    const prMatchesBranch =
      openPr !== null && openPr.headRef === branchName && openPr.baseRef === baseBranch;
    const tracksBaseDirectly =
      status.hasUpstream && upstreamBranch !== null && upstreamBranch === baseBranch;
    const baseMatchesStatusBase = baseCountsApply(base);
    const conflicting = prMatchesBranch && openPr.mergeability === "conflicting";
    const behindBase =
      prMatchesBranch &&
      openPr.baseComparison === "behind" &&
      typeof openPr.behindBy === "number" &&
      openPr.behindBy > 0
        ? openPr.behindBy
        : tracksBaseDirectly && status.behindCount > 0
          ? status.behindCount
          : null;
    const behindBaseUnknownCount =
      behindBase === null &&
      prMatchesBranch &&
      (openPr.baseComparison === "behind" || openPr.rebaseRequired === true);
    const hasKnownBehindBase =
      tracksBaseDirectly ||
      (prMatchesBranch &&
        (openPr.baseComparison === "behind" ||
          openPr.baseComparison === "up-to-date" ||
          openPr.rebaseRequired === true));
    const rawAheadBase = tracksBaseDirectly
      ? status.aheadCount
      : baseMatchesStatusBase
        ? (status.aheadOfDefaultCount ?? (!status.hasUpstream ? status.aheadCount : null))
        : null;
    const aheadBase = rawAheadBase !== null && rawAheadBase > 0 ? rawAheadBase : null;
    const remoteBehind = !tracksBaseDirectly && status.hasUpstream ? status.behindCount : 0;
    const remoteAhead = !tracksBaseDirectly && status.hasUpstream ? status.aheadCount : 0;

    if (conflicting || behindBase !== null || behindBaseUnknownCount || aheadBase !== null) {
      return {
        tone: conflicting
          ? "error"
          : behindBase !== null || behindBaseUnknownCount
            ? "warning"
            : "secondary",
        kind: "base-diverged",
        baseBranch,
        conflicting,
        behindBase,
        behindBaseUnknownCount,
        aheadBase,
        remoteBehind,
        remoteAhead,
        upstreamLabel,
        tracksBaseDirectly,
        hasKnownBehindBase,
      };
    }
    if (
      (prMatchesBranch && openPr.baseComparison === "up-to-date") ||
      (tracksBaseDirectly && status.behindCount === 0 && status.aheadCount === 0)
    ) {
      return {
        tone: "success",
        kind: "base-up-to-date",
        baseBranch,
        conflicting: false,
        behindBase: 0,
        behindBaseUnknownCount: false,
        aheadBase: 0,
        remoteBehind,
        remoteAhead,
        upstreamLabel,
        tracksBaseDirectly,
        hasKnownBehindBase: true,
      };
    }
    if (remoteBehind > 0 || remoteAhead > 0) {
      return {
        tone: remoteBehind > 0 ? "warning" : "secondary",
        kind: "remote-diverged",
        baseBranch,
        conflicting: false,
        behindBase: null,
        behindBaseUnknownCount: false,
        aheadBase: null,
        remoteBehind,
        remoteAhead,
        upstreamLabel,
        tracksBaseDirectly: false,
        hasKnownBehindBase,
      };
    }
    return null;
  }

  if (status.hasUpstream && (status.behindCount > 0 || status.aheadCount > 0)) {
    return {
      tone: status.behindCount > 0 ? "warning" : "secondary",
      kind: "remote-diverged",
      baseBranch: null,
      conflicting: false,
      behindBase: null,
      behindBaseUnknownCount: false,
      aheadBase: null,
      remoteBehind: status.behindCount,
      remoteAhead: status.aheadCount,
      upstreamLabel,
      tracksBaseDirectly: false,
      hasKnownBehindBase: false,
    };
  }
  return null;
}

function baseCountsApply(base: ResolvedThreadBranchBase): boolean {
  return base.baseBranch === base.defaultBranch || base.baseBranch === base.statusBaseBranch;
}

export function applyBaseOverride(
  base: ResolvedThreadBranchBase,
  override: string | null,
): ResolvedThreadBranchBase {
  if (override === null || override === base.baseBranch) return base;
  return { ...base, baseBranch: override, baseSource: "manual" };
}

export type BranchActionNeed = "yes" | "no" | "unknown";

export interface BranchActionNeeds {
  readonly pull: BranchActionNeed;
  readonly push: BranchActionNeed;
}

export function resolveBranchActionNeeds(input: {
  readonly base: ResolvedThreadBranchBase;
  readonly summary: BranchStateSummary | null;
  readonly status: VcsStatusResult | null;
}): BranchActionNeeds {
  const { base, summary, status } = input;
  const aheadKnown = summary?.tracksBaseDirectly === true || baseCountsApply(base);
  const push: BranchActionNeed =
    status?.hasWorkingTreeChanges === true || (summary?.aheadBase ?? 0) > 0
      ? "yes"
      : aheadKnown && status !== null
        ? "no"
        : "unknown";
  const pull: BranchActionNeed =
    (summary?.behindBase ?? 0) > 0 ||
    summary?.behindBaseUnknownCount === true ||
    summary?.conflicting === true
      ? "yes"
      : summary?.hasKnownBehindBase === true
        ? "no"
        : "unknown";
  return { pull, push };
}

export interface BranchBaseOption {
  readonly name: string;
  readonly remoteOnly: boolean;
  readonly isDefault: boolean;
}

export function buildBranchBaseOptions(input: {
  readonly refs: ReadonlyArray<VcsRef>;
  readonly currentBranch: string | null;
  readonly remoteNames: ReadonlyArray<string>;
}): ReadonlyArray<BranchBaseOption> {
  const options = new Map<string, BranchBaseOption>();
  for (const ref of input.refs) {
    if (ref.isRemote) continue;
    if (ref.name === input.currentBranch) continue;
    options.set(ref.name, { name: ref.name, remoteOnly: false, isDefault: ref.isDefault });
  }
  for (const ref of input.refs) {
    if (!ref.isRemote) continue;
    const name = normalizeBranchRefName(ref.name, input.remoteNames);
    if (name === null || name === "HEAD" || name === input.currentBranch || options.has(name)) {
      continue;
    }
    options.set(name, { name, remoteOnly: true, isDefault: ref.isDefault });
  }
  return [...options.values()].toSorted(
    (left, right) =>
      Number(right.isDefault) - Number(left.isDefault) ||
      Number(left.remoteOnly) - Number(right.remoteOnly) ||
      left.name.localeCompare(right.name),
  );
}

export function filterBranchBaseOptions(
  options: ReadonlyArray<BranchBaseOption>,
  query: string,
): ReadonlyArray<BranchBaseOption> {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return options;
  return options.filter((option) => option.name.toLowerCase().includes(needle));
}

export function findCurrentVcsRef(
  refs: ReadonlyArray<VcsRef>,
  branchName: string | null,
): VcsRef | null {
  if (branchName === null) return null;
  return (
    refs.find((entry) => !entry.isRemote && entry.name === branchName) ??
    refs.find((entry) => entry.current) ??
    null
  );
}

export type BranchAgentAction = "pull-base" | "push-base";

export interface BranchAgentRequest {
  readonly action: BranchAgentAction;
  readonly branch: string;
  readonly baseBranch: string;
  readonly pullRequestUrl: string | null;
  readonly models: BranchModelRuntimes;
}

const COMMIT_MESSAGE_RULES =
  "Escreva a mensagem de commit do diff recebido no padrão dos commits recentes do repositório. Responda só com a mensagem, sem cercas de código, sem comentários e sem coautoria.";

const CONFLICT_RULES =
  "Resolva cada conflito pela intenção dos dois lados: antes de editar um arquivo, leia o que cada lado mudou nele desde o ancestral comum (git log -p de cada lado, só para esse arquivo). Não junte os dois lados às cegas nem duplique lógica. Depois rode git add nesses arquivos e conclua com git commit --no-edit. Não faça push, não troque de branch e não use reset --hard. Se algum conflito não tiver resolução segura, rode git merge --abort e explique o motivo em uma linha.";

export function branchAgentCommand(action: BranchAgentAction): string {
  return `${action === "push-base" ? "exec " : ""}sh -c "$T3_PANEL_AGENT; $T3_BRANCH_AGENT_SCRIPT"`;
}

export function branchAgentEnv(
  request: BranchAgentRequest,
  waitForAgent: boolean,
): Record<string, string> {
  return {
    T3_BRANCH_AGENT_WAIT: waitForAgent ? "1" : "",
    T3_PANEL_AGENT: PANEL_AGENT,
    T3_BRANCH_AGENT_SCRIPT: branchAgentScript({ severeConflictFiles: 3, severeConflictBlocks: 8 }),
    T3_BRANCH_AGENT_COMMIT_RULES: COMMIT_MESSAGE_RULES,
    T3_BRANCH_AGENT_CONFLICT_RULES: CONFLICT_RULES,
    ...branchAgentAnimationEnv(),
    T3_BRANCH_AGENT_ACTION: request.action,
    T3_BRANCH_AGENT_BRANCH: request.branch,
    T3_BRANCH_AGENT_BASE: request.baseBranch,
    T3_BRANCH_AGENT_PR_URL: request.pullRequestUrl ?? "",
    T3_BRANCH_AGENT_COMMIT_EFFORT: request.models.commit.effort,
    T3_BRANCH_AGENT_COMMIT_INSTANCE: request.models.commit.instanceId,
    T3_BRANCH_AGENT_COMMIT_BIN: request.models.commit.binary,
    T3_BRANCH_AGENT_COMMIT_DRIVER: request.models.commit.driver,
    T3_BRANCH_AGENT_COMMIT_MODEL: request.models.commit.model,
    T3_BRANCH_AGENT_COMMIT_HOME: request.models.commit.home,
    T3_BRANCH_AGENT_CONFLICT_EFFORT: request.models.conflict.effort,
    T3_BRANCH_AGENT_CONFLICT_INSTANCE: request.models.conflict.instanceId,
    T3_BRANCH_AGENT_CONFLICT_BIN: request.models.conflict.binary,
    T3_BRANCH_AGENT_CONFLICT_DRIVER: request.models.conflict.driver,
    T3_BRANCH_AGENT_CONFLICT_MODEL: request.models.conflict.model,
    T3_BRANCH_AGENT_CONFLICT_HOME: request.models.conflict.home,
  };
}
