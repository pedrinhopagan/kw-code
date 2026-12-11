import { branchAgentAnimationEnv, branchAgentScript } from "./branchAgentTerminal";
import type {
  PullRequestBaseComparison,
  PullRequestMergeability,
  VcsRef,
  VcsStatusResult,
} from "@t3tools/contracts";

export type ThreadBranchBaseSource = "pr" | "default" | "fallback" | "manual";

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

export function collectRemoteNames(refs: ReadonlyArray<VcsRef>): ReadonlyArray<string> {
  const names = new Set<string>();
  for (const ref of refs) {
    if (ref.remoteName) {
      names.add(ref.remoteName);
    }
  }
  return [...names];
}

export function normalizeBranchRefName(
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

export function formatUpstreamLabel(upstreamRef: string | undefined): string | null {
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

export function resolveDefaultBranchName(input: {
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

  if (prBase !== null) {
    return {
      baseBranch: prBase,
      baseSource: "pr",
      defaultBranch,
      statusBaseBranch,
      remoteNames,
    };
  }
  if (defaultBranch !== null) {
    return {
      baseBranch: defaultBranch,
      baseSource: "default",
      defaultBranch,
      statusBaseBranch,
      remoteNames,
    };
  }
  if (statusBaseBranch !== null) {
    return {
      baseBranch: statusBaseBranch,
      baseSource: "fallback",
      defaultBranch,
      statusBaseBranch,
      remoteNames,
    };
  }
  return {
    baseBranch: null,
    baseSource: null,
    defaultBranch: null,
    statusBaseBranch: null,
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
  return (
    (base.baseSource !== "pr" && base.baseSource !== "manual") ||
    base.baseBranch === base.defaultBranch ||
    base.baseBranch === base.statusBaseBranch
  );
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
  readonly prompt: string;
  readonly conflictPrompt: string;
}

export type BranchAgentRole = "fast" | "conflict";

const BRANCH_AGENT_PROMPT_ENV = "T3_BRANCH_AGENT_PROMPT";

const BRANCH_AGENT_CONFLICT_PROMPT_ENV = "T3_BRANCH_AGENT_CONFLICT_PROMPT";

const BRANCH_AGENT_RESULT_OK = "RESULTADO: OK";

const BRANCH_AGENT_RESULT_CONFLICT = "RESULTADO: CONFLITO";

const BRANCH_AGENT_CODEX = "codex exec -s danger-full-access --ephemeral -c service_tier=default";

export function branchAgentCommand(action: BranchAgentAction): string {
  return `${action === "push-base" ? "exec " : ""}sh -c "$T3_BRANCH_AGENT_SCRIPT"`;
}

export function branchAgentEnv(request: BranchAgentRequest): Record<string, string> {
  return {
    [BRANCH_AGENT_PROMPT_ENV]: request.prompt,
    [BRANCH_AGENT_CONFLICT_PROMPT_ENV]: request.conflictPrompt,
    T3_BRANCH_AGENT_SCRIPT: branchAgentScript({
      fastAgent: `${BRANCH_AGENT_CODEX} -m gpt-6.1-terra -c model_reasoning_effort=low`,
      conflictAgent: `${BRANCH_AGENT_CODEX} -m gpt-6.2-sol`,
      promptEnv: BRANCH_AGENT_PROMPT_ENV,
      conflictPromptEnv: BRANCH_AGENT_CONFLICT_PROMPT_ENV,
      resultOk: BRANCH_AGENT_RESULT_OK,
      resultConflict: BRANCH_AGENT_RESULT_CONFLICT,
      severeConflictFiles: 3,
      severeConflictBlocks: 8,
    }),
    ...branchAgentAnimationEnv(),
    T3_BRANCH_AGENT_ACTION: request.action,
    T3_BRANCH_AGENT_BRANCH: request.branch,
    T3_BRANCH_AGENT_BASE: request.baseBranch,
  };
}

export interface BranchAgentContext {
  readonly action: BranchAgentAction;
  readonly cwd: string;
  readonly branch: string;
  readonly baseBranch: string;
  readonly baseSource: ThreadBranchBaseSource | null;
  readonly summary: BranchStateSummary | null;
  readonly status: VcsStatusResult | null;
  readonly upstreamLabel: string | null;
  readonly pullRequestUrl: string | null;
}

function describeBaseSource(source: ThreadBranchBaseSource | null): string {
  if (source === "pr") return "base do PR aberto";
  if (source === "default") return "branch padrão do repositório";
  if (source === "manual") return "escolhida pelo usuário";
  return "inferida do histórico";
}

function describeBaseDistance(summary: BranchStateSummary | null, base: string): string {
  if (summary === null) return `distância até ${base} desconhecida`;
  const behind =
    summary.behindBase !== null
      ? `${summary.behindBase} commits atrás`
      : summary.behindBaseUnknownCount
        ? "atrás (quantidade desconhecida)"
        : summary.hasKnownBehindBase
          ? "nada atrás"
          : "não sei se está atrás";
  const ahead =
    summary.aheadBase !== null ? `${summary.aheadBase} commits à frente` : "nenhum commit à frente";
  return `${behind}, ${ahead}`;
}

function describeWorkingTree(status: VcsStatusResult | null): string {
  if (status === null) return "desconhecidas";
  if (!status.hasWorkingTreeChanges) return "nenhuma";
  const tree = status.workingTree;
  const count = tree.fileCount ?? tree.files.length;
  return `${count} arquivos (+${tree.insertions} -${tree.deletions})`;
}

function branchAgentState(context: BranchAgentContext): ReadonlyArray<string> {
  const { summary, baseBranch: base } = context;
  const lines = [
    `- Pasta: ${context.cwd}`,
    `- Branch atual: ${context.branch} (upstream: ${context.upstreamLabel ?? "nenhum"})`,
    `- Base: ${base} (${describeBaseSource(context.baseSource)})`,
    `- Em relação a ${base}: ${describeBaseDistance(summary, base)}`,
    `- Alterações não commitadas: ${describeWorkingTree(context.status)}`,
  ];
  if (summary !== null && (summary.remoteAhead > 0 || summary.remoteBehind > 0)) {
    lines.push(
      `- Em relação ao upstream: ${summary.remoteAhead} à frente, ${summary.remoteBehind} atrás`,
    );
  }
  if (summary?.conflicting) lines.push(`- O PR aponta conflito com ${base}`);
  if (context.pullRequestUrl !== null) lines.push(`- PR aberto: ${context.pullRequestUrl}`);
  return lines;
}

function branchAgentConflictStep(context: BranchAgentContext, role: BranchAgentRole): string {
  if (role === "conflict") {
    return "Resolva cada conflito pela intenção dos dois lados: antes de editar um arquivo, leia o que cada lado mudou nele desde o ancestral comum (git log -p de cada lado, só para esse arquivo). Não junte os dois lados às cegas nem duplique lógica. Se algum conflito não tiver resolução segura, aborte a operação e explique o motivo.";
  }
  const restore = context.action === "pull-base" ? ", restaure o stash se tiver usado" : "";
  return `Se aparecer conflito, não tente resolver: aborte a operação (git rebase --abort ou git merge --abort)${restore} e termine com a última linha exatamente "${BRANCH_AGENT_RESULT_CONFLICT}".`;
}

function branchAgentSteps(
  context: BranchAgentContext,
  role: BranchAgentRole,
): ReadonlyArray<string> {
  const base = context.baseBranch;
  const update = [
    `Rode git fetch e traga ${base} para esta branch (origin/${base} se existir, senão ${base} local), com merge ou rebase conforme a convenção do repositório (AGENTS.md, CLAUDE.md, histórico).`,
    branchAgentConflictStep(context, role),
    "Se o repositório tiver build ou typecheck, confirme que passa depois da atualização; se não tiver, siga sem validar.",
  ];
  if (context.action === "pull-base") {
    return [
      "Não descarte nem commite as alterações não commitadas; se elas impedirem a atualização, use git stash e restaure no fim.",
      ...update,
      "Não faça push.",
    ];
  }
  return [
    "Faça commit das alterações pendentes com mensagem no padrão do repositório, autoria pela configuração do git e sem coautoria de IA.",
    ...update,
    context.pullRequestUrl !== null
      ? `Faça push desta branch e o merge do PR aberto em ${base}.`
      : `Integre esta branch em ${base} seguindo a convenção do repositório e faça push. ${base} pode estar em uso em outra worktree: não troque de branch aqui; com a branch atualizada, prefira git push origin HEAD:${base}.`,
    `A última linha da resposta deve ser exatamente "${BRANCH_AGENT_RESULT_OK}" se o trabalho chegou a ${base} no remoto${role === "fast" ? `, "${BRANCH_AGENT_RESULT_CONFLICT}" se parou por conflito,` : ","} ou "RESULTADO: ERRO" seguido do motivo em poucas palavras.`,
  ];
}

export function buildBranchAgentPrompt(context: BranchAgentContext, role: BranchAgentRole): string {
  const request =
    context.action === "pull-base"
      ? `Atualizar a branch ${context.branch} com ${context.baseBranch}.`
      : `Levar o trabalho da branch ${context.branch} para ${context.baseBranch}.`;
  const steps = branchAgentSteps(context, role).map((step, index) => `${index + 1}. ${step}`);
  const state =
    role === "conflict"
      ? [
          ...branchAgentState(context),
          `- Uma tentativa anterior parou por conflito com ${context.baseBranch} e abortou sem resolver`,
        ]
      : branchAgentState(context);
  return [
    `Você é um operador de git ${role === "fast" ? "rápido" : "cuidadoso"} trabalhando no repositório desta pasta. Execute o pedido sem pedir confirmação, com o mínimo de comandos. Nunca use push --force, reset --hard nem apague branches. No fim, responda em português com até 3 linhas: o que fez e o estado final da branch.`,
    "",
    "## Situação da branch",
    ...state,
    "",
    "## Pedido",
    request,
    "",
    "## Passos",
    ...steps,
  ].join("\n");
}
