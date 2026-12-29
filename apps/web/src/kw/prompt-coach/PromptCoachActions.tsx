import { collectComposerPromptInlineTokens } from "@t3tools/client-runtime/composer-editor/mentions";
import type { PromptCoachAdvice } from "@t3tools/contracts/git";
import { matchInlineSkills } from "@t3tools/shared/inlineSkills";
import { diffWordsWithSpace } from "diff";
import { useGT } from "gt-react";
import { ArrowRightLeftIcon, CheckIcon, PlusIcon, Undo2Icon } from "lucide-react";
import { useState } from "react";

import { type ComposerThreadTarget, useComposerDraftStore } from "~/composerDraftStore";
import { THREAD_DETAILS_PANEL_ROW_CLASS } from "~/components/chat/threadDetailsPanelStyles";
import { cn } from "~/lib/utils";

type Suggestion = {
  text: string;
  original?: string;
  skill?: string;
  question?: boolean;
};

const plainLine = (text: string) =>
  text
    .replace(/^\s*[-•*]\s+/, "")
    .replace(/\s+/g, " ")
    .trim();

function uniquePosition(prompt: string, text: string) {
  const index = prompt.indexOf(text);
  if (!text || index === -1 || index !== prompt.lastIndexOf(text)) return -1;
  const end = index + text.length;
  const word = /[\p{L}\p{N}_]/u;
  if (word.test(text[0]!) && word.test(prompt[index - 1] ?? "")) return -1;
  if (word.test(text.at(-1)!) && word.test(prompt[end] ?? "")) return -1;
  return index;
}

function PhraseChange({ original, text }: { original: string; text: string }) {
  const changes = diffWordsWithSpace(original, text);
  let position = 0;
  return changes.map((change, index) => {
    position += change.value.length;
    if (change.removed)
      return (
        <del key={position} className="text-muted-foreground decoration-muted-foreground/70">
          {change.value}
        </del>
      );
    if (change.added)
      return (
        <span key={position} className="font-medium text-foreground">
          {changes[index - 1]?.removed && " "}
          {change.value}
        </span>
      );
    return change.value;
  });
}

export function PromptCoachActions({
  advice,
  draftTarget,
  applied,
  edit,
}: {
  advice: PromptCoachAdvice;
  draftTarget?: ComposerThreadTarget;
  applied: ReadonlyMap<string, number>;
  edit?: (id: string, prompt: string, start: number, end: number, text: string) => boolean;
}) {
  const gt = useGT();
  const prompt = useComposerDraftStore((store) =>
    draftTarget ? (store.getComposerDraft(draftTarget)?.prompt ?? "") : "",
  );
  const tokens = collectComposerPromptInlineTokens(prompt);
  const [notice, setNotice] = useState("");
  const groups: { label: string; items: Suggestion[] }[] = [
    {
      label: gt`Para você decidir`,
      items: advice.questions.map((text) => ({ text, question: true })),
    },
    {
      label: gt`Substituir`,
      items: advice.terms.map(({ written, better }) => ({
        original: written,
        text: better.trim(),
      })),
    },
    {
      label: gt`Adicionar ao pedido`,
      items: advice.tips
        .map(plainLine)
        .filter(Boolean)
        .map((text) => ({ text })),
    },
    {
      label: gt`Skills`,
      items: advice.skills.map(({ name, reason }) => ({ skill: name, text: plainLine(reason) })),
    },
  ];

  function row({ text, original, skill, question }: Suggestion) {
    if (question) {
      return (
        <li key={text} className="flex gap-2 px-2 py-1 text-sm leading-snug">
          <span aria-hidden className="text-muted-foreground">
            •
          </span>
          <span>{text}</span>
        </li>
      );
    }
    const content = skill ? `$${skill} ${text}` : text;
    const replacement = original ? text : `\n- ${content}`;
    const id = JSON.stringify([original, content]);
    const offset = applied.get(id);
    const added = offset !== undefined;
    const copy = (
      <span className="min-w-0 flex-1">
        {skill && <span className="mb-0.5 block font-medium text-primary">${skill}</span>}
        {original ? <PhraseChange original={original} text={text} /> : text}
      </span>
    );
    if (!edit) {
      return (
        <li key={id} className="flex items-start gap-2 px-2 py-1.5 text-sm leading-snug">
          {copy}
          {added && (
            <CheckIcon
              aria-label={gt`Aplicada`}
              className="mt-0.5 size-3.5 shrink-0 text-primary"
            />
          )}
        </li>
      );
    }
    const duplicate =
      !added &&
      !original &&
      (skill
        ? !matchInlineSkills(prompt, [{ name: skill }]).next().done
        : prompt.includes(content));
    const from = added ? replacement : (original ?? "");
    const to = added ? (original ?? "") : replacement;
    const start = offset ?? (from ? uniquePosition(prompt, from) : prompt.length);
    const end = start + from.length;
    const stale =
      start < 0 ||
      !prompt.startsWith(from, start) ||
      (added && !original && end < prompt.length && prompt[end] !== "\n") ||
      (original !== undefined && tokens.some((token) => token.start < end && token.end > start));
    const label = added ? gt`Desfazer` : original ? gt`Substituir` : gt`Adicionar`;
    const activate = () => {
      const changed = edit(id, prompt, start, end, to);
      setNotice(changed ? "" : gt`Confira o rascunho e tente novamente.`);
    };
    return (
      <li key={id}>
        <button
          type="button"
          className={cn(
            THREAD_DETAILS_PANEL_ROW_CLASS,
            "group/action flex h-auto min-h-8 items-start gap-2 border px-2 py-1.5 text-start leading-snug font-normal whitespace-normal outline-none enabled:cursor-pointer enabled:hover:border-primary/60 enabled:hover:text-foreground focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset enabled:active:border-primary disabled:pointer-events-none disabled:opacity-60",
            added && "text-muted-foreground",
          )}
          aria-label={`${label} ${original ? original + " → " : ""}${content}`}
          aria-pressed={added}
          disabled={duplicate || stale}
          onMouseDown={(event) => event.preventDefault()}
          onClick={activate}
        >
          {copy}
          <span className="mt-0.5 shrink-0 text-muted-foreground group-hover/action:text-foreground group-focus-visible/action:text-foreground">
            {added || duplicate ? (
              <>
                <CheckIcon
                  className={cn(
                    "size-3.5 text-primary",
                    added &&
                      !stale &&
                      "group-hover/action:hidden group-focus-visible/action:hidden",
                  )}
                />
                {added && !stale && (
                  <Undo2Icon className="hidden size-3.5 group-hover/action:block group-focus-visible/action:block" />
                )}
              </>
            ) : original ? (
              <ArrowRightLeftIcon className="size-3.5" />
            ) : (
              <PlusIcon className="size-3.5" />
            )}
          </span>
        </button>
        {stale && (
          <span className="block px-2 pb-1 text-xs text-muted-foreground">{gt`Trecho alterado ou repetido. Use Alt+R.`}</span>
        )}
      </li>
    );
  }

  if (groups.every((group) => group.items.length === 0)) {
    return <p className="p-2 text-xs text-muted-foreground">{gt`O pedido já está claro.`}</p>;
  }
  return (
    <div className="flex flex-col gap-3 pt-2">
      {groups.map(
        ({ label, items }) =>
          items.length > 0 && (
            <section key={label}>
              <h3 className="flex items-center gap-2 px-2 pb-1 text-xs font-medium text-muted-foreground after:h-px after:flex-1 after:bg-foreground/10">
                {label}
              </h3>
              <ul className="flex flex-col gap-0.5">{items.map(row)}</ul>
            </section>
          ),
      )}
      {notice && (
        <p role="status" className="px-2 text-xs text-muted-foreground">
          {notice}
        </p>
      )}
    </div>
  );
}
