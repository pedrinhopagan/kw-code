import type { ChatAttachment } from "@t3tools/contracts/chatAttachment";
import type { OrchestrationMessageContext } from "@t3tools/contracts/composerContext";
import type {
  OrchestrationV2PendingBackgroundTask,
  OrchestrationV2ProjectedTurnItem,
} from "@t3tools/contracts/orchestrationV2";
import type { PullRequestState } from "@t3tools/contracts/pullRequest";
import type {
  ThreadLinkedPullRequest,
  ThreadPullRequestLink,
} from "@t3tools/contracts/threadPullRequest";
import {
  resolveThreadConnectionStatus,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import * as DateTime from "effect/DateTime";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import {
  pullRequestListLines,
  resolveThreadPullRequestChains,
  visibleThreadPullRequests,
} from "@t3tools/client-runtime/thread-pull-requests";
import { resolveUserMessagePresentation } from "@t3tools/client-runtime/user-message";
import { assistantCitationsToPlainText } from "@t3tools/shared/assistantCitations";
import { replaceComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import { composerFileLinksToPlainText } from "@t3tools/shared/composerInlineTokens";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";

import { msg } from "gt-react";
import type { MessageResolver } from "~/i18n/messages";
import { isLatestRunSettled } from "~/session-logic";

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export function formatCompactRelativeTime(
  isoDate: string | null,
  nowMs: number,
  resolve: MessageResolver,
): string | null {
  if (!isoDate) return null;
  const timestampMs = Date.parse(isoDate);
  if (Number.isNaN(timestampMs)) return null;
  const elapsedMs = Math.max(0, nowMs - timestampMs);
  if (elapsedMs < MINUTE_MS) return resolve(msg("agora"));
  if (elapsedMs < HOUR_MS) {
    return resolve(msg`${{ count: Math.floor(elapsedMs / MINUTE_MS) }}m`);
  }
  if (elapsedMs < DAY_MS) {
    return resolve(msg`${{ count: Math.floor(elapsedMs / HOUR_MS) }}h`);
  }
  return resolve(msg`${{ count: Math.floor(elapsedMs / DAY_MS) }}d`);
}

export type ThreadExecutionStateKind =
  | "working"
  | "waiting_approval"
  | "waiting_input"
  | "waiting_guest"
  | "plan_ready"
  | "waiting_background"
  | "connecting"
  | "reconnecting"
  | "offline"
  | "failed"
  | "interrupted"
  | "completed";

export interface ThreadExecutionState {
  readonly kind: ThreadExecutionStateKind;
  readonly tone: "info" | "warning" | "success" | "error" | "muted";
  readonly pulse: boolean;
  readonly errorDetail: string | null;
}

export interface GoalTextBlock {
  readonly preview: string;
  readonly full: string;
  readonly expandable: boolean;
}

export interface ThreadRequestEntry {
  readonly messageId: string;
  readonly text: string;
  readonly at: string | null;
}

export interface ThreadGoalSummary {
  readonly objective: GoalTextBlock | null;
  readonly objectiveSource: "first_message" | "oldest_loaded" | "provider_goal" | "title" | null;
  readonly latestRequest: GoalTextBlock | null;
  readonly lastAssistantReply: GoalTextBlock | null;
  readonly lastAssistantReplyMessageId: string | null;
  readonly requests: ReadonlyArray<ThreadRequestEntry>;
}

export interface ThreadBackgroundWorkItem {
  readonly id: string;
  readonly label: string;
}

export interface ThreadBackgroundWorkSummary {
  readonly subagentCount: number;
  readonly otherTaskCount: number;
  readonly totalCount: number;
  readonly items: ReadonlyArray<ThreadBackgroundWorkItem>;
}

export type ThreadPullRequestDisplayState = PullRequestState | "draft" | "unknown";

export interface ThreadPullRequestChipSource {
  readonly key: string;
  readonly number: number;
  readonly url: string;
  readonly link: ThreadPullRequestLink | null;
  readonly fallback: ThreadLinkedPullRequest | null;
}

type UserTurnItem = Extract<
  OrchestrationV2ProjectedTurnItem["item"],
  { readonly type: "user_message" }
>;
type AssistantTurnItem = Extract<
  OrchestrationV2ProjectedTurnItem["item"],
  { readonly type: "assistant_message" }
>;

const FENCED_CODE_BLOCK_RE = /```[^\n]*\n?([\s\S]*?)```/gu;
const MARKDOWN_IMAGE_RE = /!\[[^\]]*\]\([^)]*\)/gu;
const MARKDOWN_LINK_RE = /\[([^\]]+)\]\([^)]*\)/gu;
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/gu;
const WRAPPER_TAG_BLOCK_RE =
  /<(t3_code_instructions|system-reminder|system_instruction|context)[^>]*>[\s\S]*?<\/\1>/giu;
const HTML_TAG_RE = /<\/?[a-z][a-z0-9_-]*(?:\s+[^<>]*)?\/?>/giu;
const ALERT_MARKER_RE = /^\s*>\s*\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/gim;
const TABLE_SEPARATOR_LINE_RE = /^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?\s*$/u;
const HORIZONTAL_RULE_LINE_RE = /^\s*(?:[-*_]\s*){3,}$/u;
const HEADING_PREFIX_RE = /^\s{0,3}#{1,6}\s+/u;
const BLOCKQUOTE_PREFIX_RE = /^\s*(?:>\s*)+/u;
const LIST_PREFIX_RE = /^\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/u;
const INLINE_CODE_RE = /`([^`]+)`/gu;
const BOLD_ITALIC_RE = /(\*\*\*|___)(.+?)\1/gu;
const BOLD_RE = /(\*\*|__)(.+?)\1/gu;
const STRIKE_RE = /~~(.+?)~~/gu;
const ITALIC_STAR_RE = /(?<!\*)\*(?!\s)([^*\n]+?)(?<!\s)\*(?!\*)/gu;
const ITALIC_UNDER_RE = /(?<![\p{L}\p{N}_])_(?!\s)([^_\n]+?)(?<!\s)_(?![\p{L}\p{N}_])/gu;
const RAW_URL_RE = /https?:\/\/[^\s)>\]]+/gu;
const ABBREVIATIONS_RE =
  /(?:^|[\s(])(?:ex|etc|sr|sra|dr|dra|prof|obs|tel|pag|pág|art|cap|vol|fig|aprox|min|max|máx|e\.g|i\.e|vs|mr|mrs|ms|no|nº|ref)\.$/iu;

const TRIVIAL_ACK_RE =
  /^(?:ok+|okay|sim|nao|não|pode(?:\s+(?:ir|fazer|seguir|mandar|rodar|continuar|aplicar|commitar|mergear|abrir|fechar))?|beleza|blz|show|valeu|vlw|obrigad[oa]|obg|fechou|manda(?:\s+ver)?|bora(?:\s+retomar)?|segue|seguimos|continua|continue|continuar|yes|yep|yeah|no|nope|go|go\s+ahead|sure|sounds\s+good|thanks|thank\s+you|thx|ty|lgtm|ship\s+it|done|perfeito|otimo|ótimo|legal|top|boa|certo|certinho|entendi|combinado|faz\s+isso|aprovo|aprovado|concordo|tenta\s+de\s+novo|tente\s+novamente|retry|e\s*ai|e\s*aí|status|novidades|pronto|ja\s+foi|já\s+foi|ping|retomar|vamos\s+retomar|precisamos\s+retomar|beleza\s+valeu|ok\s+pode\s+ir)$/iu;

const PIVOT_CUE_RE =
  /\b(?:agora|muda|mudar|em\s+vez|ao\s+inves|ao\s+invés|esquece|esqueca|esqueça|troca|trocar|tambem|também|aproveita|aproveitar|na\s+verdade|outro\s+ponto|alem\s+disso|além\s+disso|proximo|próximo|proxima|próxima|depois|sobe|subir|abre|abrir|instead|actually|also|now|switch|pivot|change|forget|next|revert|reverter|voltar\s+atras|voltar\s+atrás)\b/iu;

const ASSISTANT_FILLER_RE =
  /^(?:resumo|resultado|status|feito|pronto|concluido|concluído|atualizacao|atualização|summary|result|done|update|overview|visao\s+geral|visão\s+geral|claro|certo|perfeito|otimo|ótimo|beleza|boa|entendi|ok|okay|sim|sure|of\s+course|got\s+it|great|understood|alright|heres\s+what\s+i\s+found|aqui\s+esta|aqui\s+está)$/iu;

const STOPWORDS = new Set([
  "a",
  "ao",
  "aos",
  "as",
  "ate",
  "com",
  "como",
  "da",
  "das",
  "de",
  "del",
  "do",
  "dos",
  "e",
  "ela",
  "ele",
  "em",
  "entre",
  "era",
  "essa",
  "esse",
  "esta",
  "estao",
  "este",
  "eu",
  "foi",
  "for",
  "isso",
  "isto",
  "ja",
  "la",
  "mais",
  "mas",
  "me",
  "meu",
  "minha",
  "na",
  "nao",
  "nas",
  "no",
  "nos",
  "num",
  "numa",
  "o",
  "os",
  "ou",
  "para",
  "pela",
  "pelo",
  "por",
  "pra",
  "pro",
  "que",
  "se",
  "sem",
  "ser",
  "seu",
  "sua",
  "ta",
  "tem",
  "ter",
  "um",
  "uma",
  "vai",
  "voce",
  "and",
  "are",
  "but",
  "can",
  "did",
  "does",
  "for",
  "from",
  "had",
  "has",
  "have",
  "how",
  "into",
  "its",
  "not",
  "our",
  "out",
  "that",
  "the",
  "their",
  "them",
  "then",
  "there",
  "these",
  "they",
  "this",
  "was",
  "were",
  "what",
  "when",
  "where",
  "which",
  "who",
  "will",
  "with",
  "would",
  "you",
  "your",
]);

const MAX_OBJECTIVE_CLEAN_CHARS = 8_000;
const OBJECTIVE_EXPAND_CHARS = 74;
const SINGLE_LINE_EXPAND_CHARS = 38;
const MAX_PREVIEW_CHARS = 220;

function stripAttachmentContextReferences(
  text: string,
  attachments: ReadonlyArray<ChatAttachment>,
  context: OrchestrationMessageContext | undefined,
): string {
  const attachmentIds = new Set(attachments.map((attachment) => attachment.id));
  return replaceComposerContextReferences(text, (reference) => {
    if (reference.kind === "image" || reference.kind === "video" || reference.kind === "audio") {
      return "";
    }
    if (reference.kind === "file") {
      const record = context?.records.find((entry) => entry.contextId === reference.contextId);
      if (
        record &&
        "attachmentId" in record &&
        typeof record.attachmentId === "string" &&
        attachmentIds.has(record.attachmentId)
      ) {
        return "";
      }
    }
    return reference.label;
  });
}

function stripInlineMarkdown(line: string): string {
  return line
    .replace(MARKDOWN_IMAGE_RE, " ")
    .replace(MARKDOWN_LINK_RE, "$1")
    .replace(INLINE_CODE_RE, "$1")
    .replace(BOLD_ITALIC_RE, "$2")
    .replace(BOLD_RE, "$2")
    .replace(STRIKE_RE, "$1")
    .replace(ITALIC_STAR_RE, "$1")
    .replace(ITALIC_UNDER_RE, "$1")
    .replace(HTML_TAG_RE, " ")
    .replace(/\\([\\`*_{}[\]()#+\-.!>~|])/gu, "$1")
    .replace(/[ \t]+/gu, " ")
    .trim();
}

export function cleanMarkdownProse(raw: string): {
  readonly singleLine: string;
  readonly multiline: string;
  readonly lines: ReadonlyArray<string>;
} {
  const bounded = raw.slice(0, MAX_OBJECTIVE_CLEAN_CHARS);
  const withoutWrappers = assistantCitationsToPlainText(bounded)
    .replace(HTML_COMMENT_RE, " ")
    .replace(WRAPPER_TAG_BLOCK_RE, " ")
    .replace(ALERT_MARKER_RE, "");

  const strippedCode = withoutWrappers.replace(FENCED_CODE_BLOCK_RE, "\n");
  const extractLines = (input: string) => {
    const out: string[] = [];
    for (const rawLine of input.split(/\r?\n/u)) {
      if (TABLE_SEPARATOR_LINE_RE.test(rawLine) || HORIZONTAL_RULE_LINE_RE.test(rawLine)) {
        continue;
      }
      const unprefixed = rawLine
        .replace(BLOCKQUOTE_PREFIX_RE, "")
        .replace(HEADING_PREFIX_RE, "")
        .replace(LIST_PREFIX_RE, "")
        .replace(/^\|\s*|\s*\|$/gu, "")
        .replace(/\s*\|\s*/gu, " · ");
      const cleaned = stripInlineMarkdown(unprefixed);
      if (cleaned.length > 0) {
        out.push(cleaned);
      }
    }
    return out;
  };

  let lines = extractLines(strippedCode);
  if (lines.length === 0 && withoutWrappers.includes("```")) {
    const withCodeInner = withoutWrappers.replace(FENCED_CODE_BLOCK_RE, "\n$1\n");
    lines = extractLines(withCodeInner);
  }

  const multiline = lines.join("\n").normalize("NFC").trim();
  const singleLine = lines.join(" ").replace(/\s+/gu, " ").normalize("NFC").trim();
  return { singleLine, multiline, lines };
}

function cleanUserItem(item: UserTurnItem): {
  readonly singleLine: string;
  readonly multiline: string;
} {
  const presentation = resolveUserMessagePresentation({
    id: item.messageId,
    role: "user",
    text: item.text,
    createdBy: item.createdBy,
    creationSource: item.creationSource,
    scheduledTaskId: item.scheduledTaskId,
    context: item.context,
  });
  const withoutAttachments = stripAttachmentContextReferences(
    presentation.text,
    item.attachments,
    item.context,
  );
  const plainLinks = composerFileLinksToPlainText(withoutAttachments);
  const cleaned = cleanMarkdownProse(plainLinks);
  return { singleLine: cleaned.singleLine, multiline: cleaned.multiline };
}

function normalizeForComparison(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(RAW_URL_RE, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

function contentTokens(text: string): Set<string> {
  const normalized = normalizeForComparison(text);
  const tokens = new Set<string>();
  for (const token of normalized.split(" ")) {
    if (token.length >= 3 && !STOPWORDS.has(token)) {
      tokens.add(token);
    }
  }
  return tokens;
}

export function didUserShiftDirection(firstText: string, lastText: string): boolean {
  const firstNorm = normalizeForComparison(firstText);
  const lastNorm = normalizeForComparison(lastText);
  if (lastNorm.length === 0 || firstNorm === lastNorm) return false;
  if (TRIVIAL_ACK_RE.test(lastNorm)) return false;

  const lastWords = lastNorm.split(" ").filter(Boolean);
  if (lastWords.length <= 2 && lastNorm.length < 14 && !lastText.includes("?")) {
    return false;
  }

  if (firstNorm.includes(lastNorm) && lastNorm.length < 40) return false;

  const firstTokens = contentTokens(firstText);
  const lastTokens = contentTokens(lastText);
  if (lastTokens.size === 0) return false;

  let shared = 0;
  for (const token of lastTokens) {
    if (firstTokens.has(token)) shared += 1;
  }
  const denominator = Math.min(firstTokens.size, lastTokens.size);
  const overlap = denominator === 0 ? 0 : shared / denominator;

  if (overlap >= 0.6) return false;
  if (PIVOT_CUE_RE.test(lastText)) return true;
  if (lastTokens.size < 2 && lastNorm.length < 18) return false;
  return overlap < 0.35;
}

function splitIntoSentences(line: string): string[] {
  const sentences: string[] = [];
  let start = 0;
  for (let index = 0; index < line.length; index += 1) {
    const ch = line[index];
    if (ch !== "." && ch !== "!" && ch !== "?") continue;
    const prev = line[index - 1] ?? "";
    const next = line[index + 1];
    if (next !== undefined && !/\s/u.test(next)) continue;
    if (ch === "." && /\d/u.test(prev) && /\d/u.test(line[index + 2] ?? "")) continue;
    const candidate = line.slice(start, index + 1).trim();
    if (ch === "." && ABBREVIATIONS_RE.test(candidate)) continue;
    if (candidate.length > 0) {
      sentences.push(candidate);
      start = index + 1;
    }
  }
  const tail = line.slice(start).trim();
  if (tail.length > 0) sentences.push(tail);
  return sentences;
}

function isFillerSentence(sentence: string): boolean {
  const cleaned = normalizeForComparison(sentence);
  if (cleaned.length === 0) return true;
  if (ASSISTANT_FILLER_RE.test(cleaned)) return true;
  return false;
}

export function extractFirstUsefulSentence(raw: string): GoalTextBlock | null {
  const cleaned = cleanMarkdownProse(raw);
  if (cleaned.singleLine.length === 0) return null;

  const candidates: string[] = [];
  for (const line of cleaned.lines) {
    for (const sentence of splitIntoSentences(line)) {
      candidates.push(sentence);
    }
  }
  if (candidates.length === 0) return null;

  const firstUseful = candidates.find((sentence) => !isFillerSentence(sentence)) ?? candidates[0]!;
  const preview =
    firstUseful.length > MAX_PREVIEW_CHARS
      ? `${firstUseful.slice(0, MAX_PREVIEW_CHARS - 1).trimEnd()}…`
      : firstUseful;
  const expandable =
    cleaned.multiline !== preview ||
    cleaned.multiline.includes("\n") ||
    preview.length > SINGLE_LINE_EXPAND_CHARS;

  return {
    preview,
    full: cleaned.multiline,
    expandable,
  };
}

function buildGoalTextBlock(
  singleLine: string,
  multiline: string,
  expandThreshold: number,
): GoalTextBlock | null {
  if (singleLine.length === 0) return null;
  const preview =
    singleLine.length > MAX_PREVIEW_CHARS
      ? `${singleLine.slice(0, MAX_PREVIEW_CHARS - 1).trimEnd()}…`
      : singleLine;
  return {
    preview,
    full: multiline,
    expandable:
      multiline !== preview || multiline.includes("\n") || singleLine.length > expandThreshold,
  };
}

function isHumanUserTurnItem(item: UserTurnItem): boolean {
  if (item.idleCompaction !== undefined) return false;
  if (item.workflowScript === true) return false;
  if (item.senderThreadId !== undefined || item.linkedSender !== undefined) return false;
  if (item.inputIntent === "queued_turn" && item.status === "pending") return false;
  const { attribution } = resolveUserMessagePresentation({
    id: item.messageId,
    role: "user",
    text: item.text,
    createdBy: item.createdBy,
    creationSource: item.creationSource,
    scheduledTaskId: item.scheduledTaskId,
    context: item.context,
  });
  return attribution === null || attribution === "guest";
}

export function findLatestAssistantTurnItem(
  visibleTurnItems: ReadonlyArray<OrchestrationV2ProjectedTurnItem>,
): AssistantTurnItem | null {
  let fallback: AssistantTurnItem | null = null;
  for (let index = visibleTurnItems.length - 1; index >= 0; index -= 1) {
    const item = visibleTurnItems[index]?.item;
    if (item?.type !== "assistant_message") continue;
    const hasContent = item.streaming || item.text.trim().length > 0;
    if (!hasContent) continue;
    if (item.phase !== "commentary") return item;
    if (fallback === null) fallback = item;
  }
  return fallback;
}

export function deriveThreadGoalSummary(input: {
  readonly visibleTurnItems: ReadonlyArray<OrchestrationV2ProjectedTurnItem>;
  readonly hasMoreHistory: boolean;
  readonly liveAssistantText: string | null;
  readonly liveAssistantItemId: string | undefined;
  readonly threadTitle: string | null | undefined;
  readonly providerGoalObjective: string | null | undefined;
  readonly latestVisibleAssistantText: string | null | undefined;
}): ThreadGoalSummary {
  const humanEntries: Array<{
    readonly id: string;
    readonly messageId: string;
    readonly at: string | null;
    readonly singleLine: string;
    readonly multiline: string;
  }> = [];
  const fallbackUserEntries: Array<{
    readonly id: string;
    readonly messageId: string;
    readonly at: string | null;
    readonly singleLine: string;
    readonly multiline: string;
  }> = [];

  for (const projected of input.visibleTurnItems) {
    const item = projected.item;
    if (item.type !== "user_message" || item.idleCompaction !== undefined) continue;
    const cleaned = cleanUserItem(item);
    if (cleaned.singleLine.length === 0) continue;
    const entry = {
      id: item.id,
      messageId: item.messageId,
      at: DateTime.formatIso(item.startedAt ?? item.updatedAt),
      ...cleaned,
    };
    if (isHumanUserTurnItem(item)) {
      humanEntries.push(entry);
    } else if (fallbackUserEntries.length === 0) {
      fallbackUserEntries.push(entry);
    }
  }

  const userEntries = humanEntries.length > 0 ? humanEntries : fallbackUserEntries;
  const firstUser = userEntries[0] ?? null;
  const lastUser = userEntries.length > 1 ? userEntries[userEntries.length - 1]! : null;

  const providerGoalClean = input.providerGoalObjective
    ? cleanMarkdownProse(input.providerGoalObjective)
    : null;
  const titleClean = input.threadTitle?.trim() ?? "";

  let objective: GoalTextBlock | null = null;
  let objectiveSource: ThreadGoalSummary["objectiveSource"] = null;

  if (titleClean.length > 0) {
    objective = buildGoalTextBlock(titleClean, titleClean, OBJECTIVE_EXPAND_CHARS);
    objectiveSource = "title";
  } else if (!input.hasMoreHistory && firstUser !== null) {
    objective = buildGoalTextBlock(
      firstUser.singleLine,
      firstUser.multiline,
      OBJECTIVE_EXPAND_CHARS,
    );
    objectiveSource = "first_message";
  } else if (providerGoalClean && providerGoalClean.singleLine.length > 0) {
    objective = buildGoalTextBlock(
      providerGoalClean.singleLine,
      providerGoalClean.multiline,
      OBJECTIVE_EXPAND_CHARS,
    );
    objectiveSource = "provider_goal";
  } else if (firstUser !== null) {
    objective = buildGoalTextBlock(
      firstUser.singleLine,
      firstUser.multiline,
      OBJECTIVE_EXPAND_CHARS,
    );
    objectiveSource = "oldest_loaded";
  }

  let latestRequest: GoalTextBlock | null = null;
  const baselineForShift =
    objectiveSource === "provider_goal" && objective !== null
      ? objective.full
      : (firstUser?.singleLine ?? null);
  const candidateLastUser =
    objectiveSource === "provider_goal" ? (userEntries[userEntries.length - 1] ?? null) : lastUser;
  if (
    baselineForShift !== null &&
    candidateLastUser !== null &&
    didUserShiftDirection(baselineForShift, candidateLastUser.singleLine)
  ) {
    latestRequest = buildGoalTextBlock(
      candidateLastUser.singleLine,
      candidateLastUser.multiline,
      SINGLE_LINE_EXPAND_CHARS,
    );
  }

  const latestAssistant = findLatestAssistantTurnItem(input.visibleTurnItems);
  const rawAssistantText =
    latestAssistant !== null
      ? latestAssistant.id === input.liveAssistantItemId && input.liveAssistantText !== null
        ? input.liveAssistantText
        : latestAssistant.text
      : (input.latestVisibleAssistantText ?? null);

  let lastAssistantReply =
    rawAssistantText !== null ? extractFirstUsefulSentence(rawAssistantText) : null;
  let lastAssistantReplyMessageId = latestAssistant?.messageId ?? null;

  if (lastAssistantReply === null && latestAssistant?.streaming) {
    for (let index = input.visibleTurnItems.length - 1; index >= 0; index -= 1) {
      const item = input.visibleTurnItems[index]?.item;
      if (item?.type !== "assistant_message" || item.id === latestAssistant.id) continue;
      const extracted = extractFirstUsefulSentence(item.text);
      if (extracted !== null) {
        lastAssistantReply = extracted;
        lastAssistantReplyMessageId = item.messageId;
        break;
      }
    }
  }

  return {
    objective,
    objectiveSource,
    latestRequest,
    lastAssistantReply,
    lastAssistantReplyMessageId,
    requests: userEntries.map((entry) => ({
      messageId: entry.messageId,
      text: entry.singleLine,
      at: entry.at,
    })),
  };
}

export function resolveThreadExecutionState(
  thread: EnvironmentThreadShell | null,
): ThreadExecutionState | null {
  if (thread === null) return null;

  if (thread.hasPendingApprovals || thread.pendingSubagentRequest === "approval") {
    return { kind: "waiting_approval", tone: "warning", pulse: false, errorDetail: null };
  }

  if (thread.hasPendingUserInput || thread.pendingSubagentRequest === "user_input") {
    return { kind: "waiting_input", tone: "warning", pulse: false, errorDetail: null };
  }

  if ((thread.pendingGuestMessageCount ?? 0) > 0) {
    return { kind: "waiting_guest", tone: "warning", pulse: false, errorDetail: null };
  }

  const connectionStatus = resolveThreadConnectionStatus(thread);
  if (connectionStatus !== null) {
    return { kind: connectionStatus, tone: "muted", pulse: false, errorDetail: null };
  }

  const runtimeStatus = thread.runtime?.status;
  if (
    thread.remoteWorking ||
    (runtimeStatus === "running" && thread.blockedOnThreadWait !== true) ||
    runtimeStatus === "waiting" ||
    runtimeStatus === "preparing" ||
    runtimeStatus === "starting" ||
    runtimeStatus === "queued"
  ) {
    return { kind: "working", tone: "info", pulse: true, errorDetail: null };
  }

  const latestRunStatus = thread.latestRun?.status;
  if (latestRunStatus === "failed" || runtimeStatus === "failed") {
    const errorDetail = thread.runtime?.lastError?.trim() || null;
    return { kind: "failed", tone: "error", pulse: false, errorDetail };
  }

  const pendingTasks = thread.pendingBackgroundTasks ?? [];
  if (
    (runtimeStatus === "running" && thread.blockedOnThreadWait === true) ||
    backgroundWorkHoldsCompletion(pendingTasks)
  ) {
    return { kind: "waiting_background", tone: "muted", pulse: false, errorDetail: null };
  }

  if (
    thread.hasActionableProposedPlan &&
    thread.interactionMode === "plan" &&
    isLatestRunSettled(thread.latestRun ?? null, thread.runtime ?? null)
  ) {
    return { kind: "plan_ready", tone: "warning", pulse: false, errorDetail: null };
  }

  if (latestRunStatus === "interrupted" || latestRunStatus === "cancelled") {
    return { kind: "interrupted", tone: "muted", pulse: false, errorDetail: null };
  }

  if (
    latestRunStatus === "completed" ||
    (runtimeStatus === "idle" && thread.latestRun !== null && thread.latestRun !== undefined) ||
    thread.settledOverride === "settled"
  ) {
    return { kind: "completed", tone: "success", pulse: false, errorDetail: null };
  }

  return null;
}

export function deriveBackgroundWorkSummary(
  thread: EnvironmentThreadShell | null,
): ThreadBackgroundWorkSummary | null {
  if (thread === null) return null;
  const tasks: ReadonlyArray<OrchestrationV2PendingBackgroundTask> =
    thread.pendingBackgroundTasks ?? [];
  let subagentTasks = 0;
  let otherTaskCount = 0;
  const items: ThreadBackgroundWorkItem[] = [];

  for (const task of tasks) {
    if (task.kind === "subagent") {
      subagentTasks += 1;
    } else {
      otherTaskCount += 1;
    }
    const label = task.description?.trim() || task.command?.trim();
    if (label && items.length < 4) {
      items.push({ id: task.taskId, label });
    }
  }

  const subagentCount = Math.max(thread.runningSubagentCount ?? 0, subagentTasks);
  const totalCount = subagentCount + otherTaskCount;
  if (totalCount === 0) return null;

  return {
    subagentCount,
    otherTaskCount,
    totalCount,
    items,
  };
}

export function resolveActiveSnoozedUntil(
  thread: EnvironmentThreadShell | null,
  nowIso: string,
): string | null {
  if (thread?.snoozedUntil == null) return null;
  return effectiveSnoozed(thread, { now: nowIso }) ? thread.snoozedUntil : null;
}

function pullRequestSortRank(link: ThreadPullRequestLink): number {
  const state = link.snapshot?.state;
  if (state === "open") return 0;
  if (state === "merged") return 1;
  if (state === "closed") return 2;
  return 3;
}

export function collectThreadPullRequestChips(
  thread: EnvironmentThreadShell | null,
): ReadonlyArray<ThreadPullRequestChipSource> {
  if (thread === null) return [];
  const visibleLinks = visibleThreadPullRequests(thread.pullRequests ?? []);
  if (visibleLinks.length > 0) {
    const ordered = pullRequestListLines(resolveThreadPullRequestChains(visibleLinks)).map(
      (line) => line.link,
    );
    const openFirst = [...ordered].sort((a, b) => pullRequestSortRank(a) - pullRequestSortRank(b));
    return openFirst.map((link) => ({
      key: `${link.host}:${link.repository}#${link.number}`,
      number: link.number,
      url: link.url,
      link,
      fallback: null,
    }));
  }

  const fallback = thread.linkedPullRequest ?? thread.branchPullRequest ?? null;
  if (fallback !== null) {
    return [
      {
        key: `${fallback.projectId}:${fallback.repository}#${fallback.number}`,
        number: fallback.number,
        url: fallback.url,
        link: null,
        fallback,
      },
    ];
  }

  return [];
}

export function resolvePullRequestDisplayState(
  state: PullRequestState | undefined,
  isDraft: boolean | undefined,
): ThreadPullRequestDisplayState {
  if (state === "merged") return "merged";
  if (state === "closed") return "closed";
  if (state === "open") return isDraft ? "draft" : "open";
  return "unknown";
}
