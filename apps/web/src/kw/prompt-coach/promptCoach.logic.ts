import type { PromptCoachInput } from "@t3tools/contracts/git";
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
