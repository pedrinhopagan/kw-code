import { collectComposerPromptInlineTokens } from "@t3tools/client-runtime/composer-editor/mentions";
import { markdownLinkExclusionRanges } from "@t3tools/shared/composerContextReferences";
import type { PromptCoachAdvice, PromptCoachInput } from "@t3tools/contracts/git";
import type { ServerProviderSkill } from "@t3tools/contracts/server";
import { matchInlineSkills } from "@t3tools/shared/inlineSkills";

import type { ChatMessage } from "~/types";

const MAX_MESSAGES = 6;
const MAX_MESSAGE_CHARS = 1_500;
const MAX_DESCRIPTION_CHARS = 280;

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
  const byName = new Map<string, PromptCoachInput["skills"][number]>();
  for (const skill of skills) {
    if (!skill.enabled || skill.userInvocable === false || excluded.has(skill.name)) continue;
    byName.set(skill.name, {
      name: skill.name,
      description: clip(skill.description ?? skill.shortDescription ?? "", MAX_DESCRIPTION_CHARS),
      manual: skill.userInvocationOnly === true,
    });
  }
  return [...byName.values()].sort((a, b) => Number(b.manual) - Number(a.manual));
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
