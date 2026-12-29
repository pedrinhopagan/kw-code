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
import * as FileSystem from "effect/FileSystem";
import {
  PROVIDER_SEND_TURN_MAX_INPUT_CHARS,
  getProviderAttachmentLimitError,
} from "@t3tools/contracts/chatAttachment";
import {
  attachmentFileExtension,
  parseThreadSegmentFromAttachmentId,
  PENDING_ATTACHMENT_THREAD_SEGMENT,
  resolveAttachmentPath,
} from "../attachmentStore.ts";
import { hasVersionedText } from "../attachmentPaths.ts";
import { ServerConfig } from "../config.ts";
import * as ProcessRunner from "../processRunner.ts";
import { DocumentText } from "../provider/DocumentText.ts";

import type * as ProviderInstanceRegistry from "../provider/ProviderInstanceRegistry.ts";
import type { ServerSettingsService } from "../serverSettings.ts";

const section = (tag: string, content: string) => `<${tag}>\n${content}\n</${tag}>`;

const attachmentError = (detail: string) =>
  new TextGenerationError({ operation: "generatePromptCoachAdvice", detail });

const describeAttachments = Effect.fn("PromptCoach.describeAttachments")(function* (
  input: PromptCoachInput,
) {
  const attachments = input.attachments ?? [];
  if (!attachments.length) return "";
  const limit = getProviderAttachmentLimitError(attachments);
  if (limit) return yield* attachmentError(limit);
  const fs = yield* FileSystem.FileSystem;
  const { attachmentsDir } = yield* ServerConfig;
  const documents = yield* DocumentText;
  const descriptions: string[] = [];
  let remaining = PROVIDER_SEND_TURN_MAX_INPUT_CHARS;
  for (const attachment of attachments) {
    const path = resolveAttachmentPath({ attachmentsDir, attachment });
    if (
      !path ||
      parseThreadSegmentFromAttachmentId(attachment.id) !== PENDING_ATTACHMENT_THREAD_SEGMENT
    ) {
      return yield* attachmentError("Não consegui abrir um anexo do rascunho. Anexe novamente.");
    }
    const stat = yield* fs.stat(path).pipe(Effect.orElseSucceed(() => null));
    if (stat?.type !== "File" || Number(stat.size) !== attachment.sizeBytes)
      return yield* attachmentError(`Não consegui ler ${attachment.name}. Anexe novamente.`);
    const name = `${attachment.name} (${attachment.mimeType})`;
    if (attachment.type === "image") {
      const source = "source" in attachment ? attachment.source : undefined;
      descriptions.push(
        [`Imagem: ${name}`, source?.appName, source?.windowTitle, source?.accessibleText]
          .filter(Boolean)
          .join("\n"),
      );
      continue;
    }
    const extension = attachmentFileExtension(attachment.name);
    if (extension === ".pdf" && remaining) {
      const runner = yield* ProcessRunner.make();
      const result = yield* runner
        .run({
          command: "pdftotext",
          args: ["-q", "-enc", "UTF-8", "-nopgbrk", path, "-"],
          maxOutputBytes: remaining * 4,
          timeout: "8 seconds",
        })
        .pipe(Effect.orElseSucceed(() => null));
      const content = result?.code === 0 && result.stdout.trim();
      if (content && content.length <= remaining) {
        remaining -= content.length;
        descriptions.push(`Texto do PDF: ${name}\n${content}`);
      } else {
        descriptions.push(`Arquivo: ${name} (texto do PDF indisponível para análise)`);
      }
      continue;
    }
    const extracted = hasVersionedText(extension);
    const textPath = extracted ? yield* documents.ensure(path) : path;
    const bytes =
      textPath && remaining && (extracted || Number(stat.size) <= remaining * 4)
        ? yield* fs.readFile(textPath).pipe(Effect.orElseSucceed(() => undefined))
        : undefined;
    const text =
      bytes && !bytes.includes(0)
        ? yield* Effect.sync(() => new TextDecoder().decode(bytes))
        : undefined;
    if (text && !text.includes("\uFFFD") && text.length <= remaining) {
      remaining -= text.length;
      descriptions.push(`Arquivo: ${name}\n${text}`);
    } else {
      descriptions.push(`Arquivo: ${name} (conteúdo indisponível para análise)`);
    }
  }
  return descriptions.join("\n\n");
});

const buildPromptCoachPrompt = (
  attachments: string,
  input: PromptCoachInput,
  instructions = DEFAULT_PROMPT_COACH_INSTRUCTIONS,
) =>
  [
    instructions,
    section(
      "skills",
      input.skills
        .map((skill) => `${skill.manual ? "[manual] " : ""}${skill.name}: ${skill.description}`)
        .join("\n"),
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
    ...(input.context ? [section("contexto", input.context)] : []),
    ...(attachments ? [section("anexos", attachments)] : []),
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
  const attachments = yield* describeAttachments(input);
  const advice = yield* generate({
    cwd: input.cwd ?? fallbackCwd,
    attachments: input.attachments,
    prompt: buildPromptCoachPrompt(
      attachments,
      input,
      settings.promptCoachInstructions ?? undefined,
    ),
    modelSelection,
  });
  const known = new Map(input.skills.map((skill) => [skill.name, skill.manual === true]));
  known.delete("agent-browser");
  const lines = (items: ReadonlyArray<string>) =>
    [...new Set(items.map((item) => item.trim()).filter(Boolean))].slice(0, PROMPT_COACH_LIMIT);
  const questions = lines(advice.questions);
  const tips = lines(advice.tips).filter((tip) => !questions.includes(tip));
  const terms = advice.terms
    .map(({ written, better }) => ({ written: written.trim(), better: better.trim() }))
    .filter(
      ({ written, better }) =>
        written &&
        better &&
        written !== better &&
        input.prompt.includes(written) &&
        input.prompt.indexOf(written) === input.prompt.lastIndexOf(written),
    )
    .filter((term, index, all) => all.findIndex((item) => item.written === term.written) === index);
  const skills = advice.skills
    .map((skill) => ({ ...skill, name: skill.name.replace(/^[$/]/, "") }))
    .filter((skill) => skill.reason.trim() && known.has(skill.name))
    .filter((skill, index, all) => all.findIndex((item) => item.name === skill.name) === index)
    .sort((a, b) => Number(known.get(b.name)) - Number(known.get(a.name)))
    .slice(0, PROMPT_COACH_LIMIT);
  while (questions.length + tips.length + skills.length > PROMPT_COACH_TOTAL_LIMIT) {
    const longest = [skills, tips, questions].reduce((a, b) => (a.length >= b.length ? a : b));
    longest.pop();
  }
  return { goal: advice.goal, questions, tips, skills, terms } satisfies PromptCoachAdvice;
});
// #endregion kw:prompt-coach
