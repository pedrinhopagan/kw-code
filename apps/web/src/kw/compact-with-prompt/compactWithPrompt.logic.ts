import { SKILL_MENTION_PATTERN } from "@t3tools/shared/composerInlineTokens";

const armedThreadKeys = new Set<string>();

export function armCompactWithPrompt(threadKey: string): void {
  armedThreadKeys.add(threadKey);
}

export function disarmCompactWithPrompt(threadKey: string): void {
  armedThreadKeys.delete(threadKey);
}

export function takeCompactWithPromptArm(threadKey: string): boolean {
  return armedThreadKeys.delete(threadKey);
}

const CONTEXT_LINK =
  /(!?)\[([^[\]\n]{0,512})\]\((t3-context:\/\/v1\/([a-z][a-z0-9-]*)\/[^\s)]{1,200})\)/g;
const DROPPED_KINDS = new Set(["image", "file", "folder", "preview-annotation"]);

export function compactFocusText(prompt: string): string {
  return prompt
    .replace(CONTEXT_LINK, (_match, bang: string, label: string, _href: string, kind: string) =>
      bang === "!" || DROPPED_KINDS.has(kind) ? "" : label,
    )
    .replace(SKILL_MENTION_PATTERN, (_match, prefix: string, name: string) => `${prefix}${name}`)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

const FOCUS_DRIVERS = new Set(["claudeAgent", "pi"]);

export function compactAcceptsFocus(driver: string): boolean {
  return FOCUS_DRIVERS.has(driver);
}

export function compactCommandText(prompt: string, driver: string): string {
  if (!compactAcceptsFocus(driver)) return "/compact";
  const focus = compactFocusText(prompt);
  return focus.length === 0 ? "/compact" : `/compact ${focus}`;
}

export function isCompactWithPromptShortcut(key: string, event: KeyboardEvent): boolean {
  return (
    key === "Enter" &&
    event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.altKey &&
    !event.isComposing
  );
}
