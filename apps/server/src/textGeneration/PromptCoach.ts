// #region kw:prompt-coach
import {
  type PromptCoachAdvice,
  type PromptCoachInput,
  TextGenerationError,
} from "@t3tools/contracts/git";
import {
  DEFAULT_PROMPT_COACH_INSTRUCTIONS,
  DEFAULT_PROMPT_COACH_MODEL,
  PROMPT_COACH_LIMIT,
  PROMPT_COACH_TOTAL_LIMIT,
} from "@t3tools/contracts/settings";
import * as Effect from "effect/Effect";

import type * as ProviderInstanceRegistry from "../provider/ProviderInstanceRegistry.ts";
import type { ServerSettingsService } from "../serverSettings.ts";

const section = (tag: string, content: string) => `<${tag}>\n${content}\n</${tag}>`;

const buildPromptCoachPrompt = (
  input: PromptCoachInput,
  instructions = DEFAULT_PROMPT_COACH_INSTRUCTIONS,
) =>
  [
    instructions,
    section(
      "skills",
      input.skills.map((skill) => `${skill.name}: ${skill.description}`).join("\n"),
    ),
    ...(input.projectTitle ? [section("projeto", input.projectTitle)] : []),
    ...(input.threadTitle ? [section("thread", input.threadTitle)] : []),
    ...(input.messages.length > 0
      ? [
          section(
            "conversa",
            input.messages.map((message) => `[${message.role}] ${message.text}`).join("\n\n"),
          ),
        ]
      : []),
    section("rascunho", input.prompt),
  ].join("\n\n");

export const coachPrompt = Effect.fn("PromptCoach.coach")(function* (
  registry: ProviderInstanceRegistry.ProviderInstanceRegistry["Service"],
  settingsService: ServerSettingsService["Service"],
  fallbackCwd: string,
  input: PromptCoachInput,
) {
  const settings = yield* settingsService.getSettings.pipe(
    Effect.mapError(
      (cause) =>
        new TextGenerationError({
          operation: "generatePromptCoachAdvice",
          detail: "Não consegui ler as configurações do instrutor.",
          cause,
        }),
    ),
  );
  const modelSelection = settings.promptCoachModelSelection ?? DEFAULT_PROMPT_COACH_MODEL;
  const instance = yield* registry.getInstance(modelSelection.instanceId);
  const generate = instance?.enabled
    ? instance.textGeneration.generatePromptCoachAdvice
    : undefined;
  if (generate === undefined) {
    return yield* new TextGenerationError({
      operation: "generatePromptCoachAdvice",
      detail: "Conta indisponível. Escolha outra no painel do instrutor.",
    });
  }
  const advice = yield* generate({
    cwd: input.cwd ?? fallbackCwd,
    prompt: buildPromptCoachPrompt(input, settings.promptCoachInstructions ?? undefined),
    modelSelection,
  });
  const known = new Set(input.skills.map((skill) => skill.name));
  const tips = [...new Set(advice.tips.map((tip) => tip.trim()).filter(Boolean))].slice(
    0,
    PROMPT_COACH_LIMIT,
  );
  const terms = advice.terms
    .filter(
      ({ written, better }) =>
        written.trim() && better.trim() && written !== better && input.prompt.includes(written),
    )
    .filter((term, index, all) => all.findIndex((item) => item.written === term.written) === index)
    .slice(0, PROMPT_COACH_LIMIT);
  const skills = advice.skills
    .map((skill) => ({ ...skill, name: skill.name.replace(/^[$/]/, "") }))
    .filter((skill) => known.delete(skill.name))
    .slice(0, PROMPT_COACH_LIMIT);
  while (tips.length + terms.length + skills.length > PROMPT_COACH_TOTAL_LIMIT) {
    const longest = [tips, terms, skills].reduce((a, b) => (a.length >= b.length ? a : b));
    longest.pop();
  }
  return { goal: advice.goal, tips, skills, terms } satisfies PromptCoachAdvice;
});
// #endregion kw:prompt-coach
