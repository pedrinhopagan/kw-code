import { collectComposerPromptInlineTokens } from "@t3tools/client-runtime/composer-editor/mentions";
import { markdownLinkExclusionRanges } from "@t3tools/shared/composerContextReferences";
import type {
  PromptCoachAdvice,
  PromptCoachDecision,
  PromptCoachInput,
} from "@t3tools/contracts/git";
import type { ServerProviderSkill } from "@t3tools/contracts/server";
import { matchInlineSkills } from "@t3tools/shared/inlineSkills";

import type { ChatMessage } from "~/types";

const MAX_MESSAGES = 4;
const MAX_MESSAGE_CHARS = 600;
const MAX_DESCRIPTION_CHARS = 100;
const keywords = (value: string) => new Set(value.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu));

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;

export function isPromptCoachShortcut(event: KeyboardEvent): boolean {
  return (
    event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.isComposing &&
    (event.code === "KeyR" || event.key.toLowerCase() === "r")
  );
}

export function promptCoachSkills(
  skills: ReadonlyArray<ServerProviderSkill>,
  prompt: string,
): PromptCoachInput["skills"] {
  const excluded = new Set(["agent-browser"]);
  for (const { skill } of matchInlineSkills(prompt, skills)) excluded.add(skill.name);
  const words = keywords(prompt);
  const byName = new Map<string, { name: string; description: string; score: number }>();
  for (const skill of skills) {
    if (
      !skill.enabled ||
      skill.userInvocable === false ||
      excluded.has(skill.name) ||
      !skill.userInvocationOnly
    )
      continue;
    const description = skill.shortDescription || skill.description || "";
    const names = keywords(skill.name);
    const details = keywords(description);
    let score = 0;
    for (const word of words) {
      if (names.has(word)) score += 3;
      else if (details.has(word)) score++;
    }
    if (score < 2) continue;
    byName.set(skill.name, {
      score,
      name: skill.name,
      description: clip(description, MAX_DESCRIPTION_CHARS),
    });
  }
  return [...byName.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map(({ name, description }) => ({ name, description, manual: true }));
}

export function promptCoachMessages(
  messages: ReadonlyArray<Pick<ChatMessage, "role" | "text">>,
): PromptCoachInput["messages"] {
  return messages
    .filter((message) => message.text.trim() !== "")
    .slice(-MAX_MESSAGES)
    .map((message) => ({ role: message.role, text: clip(message.text, MAX_MESSAGE_CHARS) }));
}

function uniquePosition(prompt: string, text: string) {
  const index = prompt.indexOf(text);
  if (!text || index === -1 || index !== prompt.lastIndexOf(text)) return -1;
  const end = index + text.length;
  const word = /[\p{L}\p{N}_]/u;
  if (word.test(text[0]!) && word.test(prompt[index - 1] ?? "")) return -1;
  if (word.test(text.at(-1)!) && word.test(prompt[end] ?? "")) return -1;
  return index;
}

export function choicePosition(prompt: string, target: string) {
  if (!target) return prompt.length;
  const start = uniquePosition(prompt, target);
  if (start < 0) return -1;
  const ranges = [
    ...collectComposerPromptInlineTokens(prompt),
    ...markdownLinkExclusionRanges(prompt),
  ];
  return ranges.some((r) => r.start < start + target.length && r.end > start) ? -1 : start;
}

export function promptCorrections(prompt: string, terms: PromptCoachAdvice["terms"]) {
  if (!terms.length) return null;
  const protectedRanges = [
    ...collectComposerPromptInlineTokens(prompt),
    ...markdownLinkExclusionRanges(prompt),
  ];
  const edits = terms
    .map(({ written, better }) => {
      const start = uniquePosition(prompt, written);
      return { start, end: start + written.length, written, better };
    })
    .sort((a, b) => a.start - b.start);
  const applied = new Map<string, number>();
  let end = 0;
  let text = "";
  for (const edit of edits) {
    if (edit.start < end || protectedRanges.some((r) => r.start < edit.end && r.end > edit.start))
      continue;
    if (
      /[\r\n]/.test(edit.better) ||
      edit.written.match(/[\d$@%#`/\\]/gu)?.join("") !==
        edit.better.match(/[\d$@%#`/\\]/gu)?.join("")
    )
      continue;
    text += prompt.slice(end, edit.start);
    applied.set(JSON.stringify([edit.written, edit.better]), text.length);
    text += edit.better;
    end = edit.end;
  }
  if (!applied.size) return null;
  text += prompt.slice(end);
  const mapOffset = (offset: number) => {
    let delta = 0;
    for (const edit of edits) {
      if (edit.start >= offset) break;
      if (!applied.has(JSON.stringify([edit.written, edit.better]))) continue;
      if (offset < edit.end) return delta + Math.min(offset, edit.start + edit.better.length);
      delta += edit.better.length - edit.written.length;
    }
    return offset + delta;
  };
  return { text, applied, mapOffset };
}

export function normalizePromptCoachDecisions(
  advice: PromptCoachAdvice,
): ReadonlyArray<PromptCoachDecision> {
  if (advice.decisions?.length) return advice.decisions;
  if (advice.choice) {
    return [
      {
        question: advice.goal,
        target: advice.choice.target,
        options: advice.choice.options.map((item) =>
          typeof item === "string" ? { label: item, text: item } : item,
        ),
      },
    ];
  }
  return [];
}

export function mapAdviceAfterCorrections(
  originalPrompt: string,
  advice: PromptCoachAdvice,
  corrections: NonNullable<ReturnType<typeof promptCorrections>>,
): PromptCoachAdvice {
  const mapTarget = (target: string) => {
    if (!target) return "";
    const from = originalPrompt.indexOf(target);
    if (from < 0) return target;
    return corrections.text.slice(
      corrections.mapOffset(from),
      corrections.mapOffset(from + target.length),
    );
  };
  if (advice.decisions?.length) {
    return {
      ...advice,
      decisions: advice.decisions.map((decision) => ({
        ...decision,
        target: mapTarget(decision.target),
      })),
    };
  }
  if (advice.choice?.target) {
    return {
      ...advice,
      choice: { ...advice.choice, target: mapTarget(advice.choice.target) },
    };
  }
  return advice;
}

export type DecisionSelection =
  | {
      kind: "option";
      id: string;
      optionIndex: number;
      text: string;
      offset: number;
      inline: boolean;
    }
  | { kind: "custom"; id: string; text: string; offset: number; inline: false };

export const decisionOptionId = (decisionIndex: number, optionIndex: number) =>
  `d:${decisionIndex}:o:${optionIndex}`;

export const decisionCustomId = (decisionIndex: number, text: string) =>
  `d:${decisionIndex}:c:${text}`;

export function findDecisionSelection(
  decisionIndex: number,
  decision: PromptCoachDecision,
  applied: ReadonlyMap<string, number>,
  legacy: boolean,
): DecisionSelection | null {
  for (let i = 0; i < decision.options.length; i += 1) {
    const option = decision.options[i]!;
    const key = decisionOptionId(decisionIndex, i);
    const offset = applied.get(key);
    if (offset !== undefined) {
      return {
        kind: "option",
        id: key,
        optionIndex: i,
        text: option.text,
        offset,
        inline: Boolean(decision.target),
      };
    }
    if (legacy && decisionIndex === 0) {
      const legacyKey = `choice:${option.text}`;
      const legacyOffset = applied.get(legacyKey);
      if (legacyOffset !== undefined) {
        return {
          kind: "option",
          id: legacyKey,
          optionIndex: i,
          text: option.text,
          offset: legacyOffset,
          inline: Boolean(decision.target),
        };
      }
    }
  }
  const customPrefix = `d:${decisionIndex}:c:`;
  for (const [key, offset] of applied) {
    if (key.startsWith(customPrefix)) {
      return {
        kind: "custom",
        id: key,
        text: key.slice(customPrefix.length),
        offset,
        inline: false,
      };
    }
  }
  return null;
}

function appendFormat(text: string, at: number) {
  return at === 0 ? text : `\n- ${text}`;
}

function appendFlashRange(at: number, formatted: string) {
  const lead = formatted.startsWith("\n") ? 1 : 0;
  return { start: at + lead, end: at + formatted.length };
}

export function isDecisionSelectionValid(prompt: string, selection: DecisionSelection): boolean {
  const expected = selection.inline
    ? selection.text
    : appendFormat(selection.text, selection.offset);
  if (selection.offset < 0 || !prompt.startsWith(expected, selection.offset)) return false;
  if (selection.inline) return true;
  const end = selection.offset + expected.length;
  return end === prompt.length || prompt[end] === "\n";
}

export function isDecisionTargetAvailable(
  prompt: string,
  decision: PromptCoachDecision,
  selection: DecisionSelection | null,
): boolean {
  if (selection?.inline) return isDecisionSelectionValid(prompt, selection);
  if (!decision.target) return true;
  return choicePosition(prompt, decision.target) >= 0;
}

function shiftApplied(applied: Map<string, number>, end: number, delta: number) {
  if (delta === 0) return;
  for (const [key, offset] of applied) {
    if (offset >= end) applied.set(key, offset + delta);
  }
}

export type DecisionEditPlan = {
  start: number;
  end: number;
  replacement: string;
  applied: Map<string, number>;
  flashRange?: { start: number; end: number };
};

export function planDecisionEdit(params: {
  prompt: string;
  decisionIndex: number;
  decision: PromptCoachDecision;
  applied: ReadonlyMap<string, number>;
  legacy: boolean;
  action:
    | { kind: "toggle-option"; optionIndex: number }
    | { kind: "set-custom"; text: string }
    | { kind: "clear" };
}): DecisionEditPlan | null {
  const { prompt, decisionIndex, decision, applied, legacy, action } = params;
  const current = findDecisionSelection(decisionIndex, decision, applied, legacy);
  const nextApplied = new Map(applied);

  if (current && !isDecisionSelectionValid(prompt, current)) return null;

  const currentSpan = (sel: DecisionSelection) => {
    const text = sel.inline ? sel.text : appendFormat(sel.text, sel.offset);
    return { start: sel.offset, end: sel.offset + text.length, text };
  };

  if (
    action.kind === "clear" ||
    (action.kind === "toggle-option" &&
      current?.kind === "option" &&
      current.optionIndex === action.optionIndex)
  ) {
    if (!current) return null;
    const span = currentSpan(current);
    const replacement = current.inline ? decision.target : "";
    nextApplied.delete(current.id);
    shiftApplied(nextApplied, span.end, replacement.length - (span.end - span.start));
    return {
      start: span.start,
      end: span.end,
      replacement,
      applied: nextApplied,
      ...(replacement.length > 0
        ? { flashRange: { start: span.start, end: span.start + replacement.length } }
        : {}),
    };
  }

  if (action.kind === "toggle-option") {
    const option = decision.options[action.optionIndex];
    if (!option) return null;
    const nextId = decisionOptionId(decisionIndex, action.optionIndex);
    const targetInline = Boolean(decision.target);

    if (current && current.inline === targetInline) {
      const span = currentSpan(current);
      const replacement = targetInline ? option.text : appendFormat(option.text, span.start);
      nextApplied.delete(current.id);
      shiftApplied(nextApplied, span.end, replacement.length - (span.end - span.start));
      nextApplied.set(nextId, span.start);
      return {
        start: span.start,
        end: span.end,
        replacement,
        applied: nextApplied,
        flashRange: targetInline
          ? { start: span.start, end: span.start + replacement.length }
          : appendFlashRange(span.start, replacement),
      };
    }

    if (!current) {
      if (targetInline) {
        const start = choicePosition(prompt, decision.target);
        if (start < 0) return null;
        const end = start + decision.target.length;
        shiftApplied(nextApplied, end, option.text.length - decision.target.length);
        nextApplied.set(nextId, start);
        return {
          start,
          end,
          replacement: option.text,
          applied: nextApplied,
          flashRange: { start, end: start + option.text.length },
        };
      }
      const start = prompt.length;
      const replacement = appendFormat(option.text, start);
      nextApplied.set(nextId, start);
      return {
        start,
        end: start,
        replacement,
        applied: nextApplied,
        flashRange: appendFlashRange(start, replacement),
      };
    }

    const span = currentSpan(current);
    const midPrompt = prompt.slice(0, span.start) + prompt.slice(span.end);
    nextApplied.delete(current.id);
    shiftApplied(nextApplied, span.end, -(span.end - span.start));
    const start = choicePosition(midPrompt, decision.target);
    if (start < 0) return null;
    const end = start + decision.target.length;
    const finalPrompt = midPrompt.slice(0, start) + option.text + midPrompt.slice(end);
    shiftApplied(nextApplied, end, option.text.length - decision.target.length);
    nextApplied.set(nextId, start);
    return {
      start: 0,
      end: prompt.length,
      replacement: finalPrompt,
      applied: nextApplied,
      flashRange: { start, end: start + option.text.length },
    };
  }

  const trimmed = action.text.replace(/\s+/g, " ").trim();
  if (!trimmed) return null;
  const nextId = decisionCustomId(decisionIndex, trimmed);

  if (current && !current.inline) {
    const span = currentSpan(current);
    const replacement = appendFormat(trimmed, span.start);
    nextApplied.delete(current.id);
    shiftApplied(nextApplied, span.end, replacement.length - (span.end - span.start));
    nextApplied.set(nextId, span.start);
    return {
      start: span.start,
      end: span.end,
      replacement,
      applied: nextApplied,
      flashRange: appendFlashRange(span.start, replacement),
    };
  }

  if (!current) {
    const start = prompt.length;
    const replacement = appendFormat(trimmed, start);
    nextApplied.set(nextId, start);
    return {
      start,
      end: start,
      replacement,
      applied: nextApplied,
      flashRange: appendFlashRange(start, replacement),
    };
  }

  const span = currentSpan(current);
  const midPrompt = prompt.slice(0, span.start) + decision.target + prompt.slice(span.end);
  nextApplied.delete(current.id);
  shiftApplied(nextApplied, span.end, decision.target.length - (span.end - span.start));
  const at = midPrompt.length;
  const appended = appendFormat(trimmed, at);
  const finalPrompt = midPrompt + appended;
  nextApplied.set(nextId, at);
  return {
    start: 0,
    end: prompt.length,
    replacement: finalPrompt,
    applied: nextApplied,
    flashRange: appendFlashRange(at, appended),
  };
}
