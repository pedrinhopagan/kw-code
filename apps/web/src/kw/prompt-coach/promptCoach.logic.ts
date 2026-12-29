import type { PromptCoachInput } from "@t3tools/contracts/git";
import type { ServerProviderSkill } from "@t3tools/contracts/server";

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
): PromptCoachInput["skills"] {
  const byName = new Map(
    skills
      .filter((skill) => skill.enabled && skill.userInvocable !== false)
      .map((skill) => [
        skill.name,
        clip(skill.description ?? skill.shortDescription ?? "", MAX_DESCRIPTION_CHARS),
      ]),
  );
  return [...byName].map(([name, description]) => ({ name, description }));
}

export function promptCoachMessages(
  messages: ReadonlyArray<Pick<ChatMessage, "role" | "text">>,
): PromptCoachInput["messages"] {
  return messages
    .filter((message) => message.text.trim() !== "")
    .slice(-MAX_MESSAGES)
    .map((message) => ({ role: message.role, text: clip(message.text, MAX_MESSAGE_CHARS) }));
}
