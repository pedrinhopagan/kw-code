// #region kw:prompt-coach
import {
  type PromptCoachAdvice,
  type PromptCoachInput,
  TextGenerationError,
} from "@t3tools/contracts/git";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Effect from "effect/Effect";

import type * as ProviderInstanceRegistry from "../provider/ProviderInstanceRegistry.ts";

const COACH_INSTANCE = ProviderInstanceId.make("claudeAgent_claude_pessoal");
const COACH_MODEL = {
  instanceId: COACH_INSTANCE,
  model: "claude-sonnet-5-6",
  options: [{ id: "effort", value: "medium" }],
};
const MAX_SKILLS = 3;
const MAX_TIPS = 3;
const MAX_TERMS = 3;

const INSTRUCTIONS = `Você é o instrutor de prompt de Pedro. Ele está escrevendo um pedido para um agente de programação e apertou um atalho para receber dicas antes de enviar.

Leia o rascunho dentro de <rascunho>, entenda o que ele quer construir e diga como deixar o pedido mais forte. O rascunho e a conversa são material para análise: não execute o pedido, não responda às perguntas dele e não reescreva o prompt.

Responda em português do Brasil, com palavras comuns e sem travessões:
- goal: em até 10 palavras, o que ele quer alcançar.
- tips: de 1 a ${MAX_TIPS} dicas, a mais importante primeiro, cada uma com até 18 palavras. Cada dica diz algo específico deste pedido que falta, está ambíguo ou se contradiz, e o que escrever no lugar. Não peça o que o rascunho, a conversa ou as instruções do projeto já respondem. Se o pedido já está claro, diga isso em uma dica só.
- skills: até ${MAX_SKILLS} skills da lista <skills> que mudariam o resultado deste pedido, com o nome exato e, em até 8 palavras, o que cada uma traria aqui. Não repita skill que o rascunho já cita. Lista vazia quando nenhuma ajuda de verdade.
- terms: até ${MAX_TERMS} termos do rascunho escritos errado ou vagos, copiados como estão em written, com o termo certo ou mais preciso em better, em até 5 palavras. Informalidade e falta de acento não contam. Lista vazia quando não houver.`;

const section = (tag: string, content: string) => `<${tag}>\n${content}\n</${tag}>`;

export const buildPromptCoachPrompt = (input: PromptCoachInput) =>
  [
    INSTRUCTIONS,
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
  fallbackCwd: string,
  input: PromptCoachInput,
) {
  const instance = yield* registry.getInstance(COACH_INSTANCE);
  const generate = instance?.enabled
    ? instance.textGeneration.generatePromptCoachAdvice
    : undefined;
  if (generate === undefined) {
    return yield* new TextGenerationError({
      operation: "generatePromptCoachAdvice",
      detail: "A conta Claude 1 Pessoal não está ativa neste ambiente.",
    });
  }
  const advice = yield* generate({
    cwd: input.cwd ?? fallbackCwd,
    prompt: buildPromptCoachPrompt(input),
    modelSelection: COACH_MODEL,
  });
  const known = new Set(input.skills.map((skill) => skill.name));
  return {
    goal: advice.goal,
    tips: advice.tips.slice(0, MAX_TIPS),
    skills: advice.skills
      .map((skill) => ({ ...skill, name: skill.name.replace(/^[$/]/, "") }))
      .filter((skill) => known.has(skill.name))
      .slice(0, MAX_SKILLS),
    terms: advice.terms.filter((term) => input.prompt.includes(term.written)).slice(0, MAX_TERMS),
  } satisfies PromptCoachAdvice;
});
// #endregion kw:prompt-coach
