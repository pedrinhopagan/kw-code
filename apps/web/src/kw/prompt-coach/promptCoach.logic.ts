import { collectComposerPromptInlineTokens } from "@t3tools/client-runtime/composer-editor/mentions";
import { markdownLinkExclusionRanges } from "@t3tools/shared/composerContextReferences";
import type { PromptCoachAdvice, PromptCoachInput } from "@t3tools/contracts/git";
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
