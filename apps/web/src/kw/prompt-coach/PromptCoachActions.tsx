import type { PromptCoachAdvice } from "@t3tools/contracts/git";
import { matchInlineSkills } from "@t3tools/shared/inlineSkills";
import { diffWordsWithSpace } from "diff";
import { useGT } from "gt-react";
import { CheckIcon, CircleIcon, PlusIcon, Undo2Icon } from "lucide-react";
import { useState } from "react";

import { type ComposerThreadTarget, useComposerDraftStore } from "~/composerDraftStore";
import { THREAD_DETAILS_PANEL_ROW_CLASS } from "~/components/chat/threadDetailsPanelStyles";
import { cn } from "~/lib/utils";
import { choicePosition } from "./promptCoach.logic";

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
  edit?: (
    id: string,
    prompt: string,
    start: number,
    end: number,
    text: string,
    previous?: string,
  ) => boolean;
}) {
  const gt = useGT();
  const prompt = useComposerDraftStore((store) =>
    draftTarget ? (store.getComposerDraft(draftTarget)?.prompt ?? "") : "",
  );
  const [notice, setNotice] = useState("");
  const groups: { label: string; items: Suggestion[] }[] = [
    {
      label: gt`Para você decidir`,
      items: advice.questions.map((text) => ({ text, question: true })),
    },
    {
      label: gt`Correções de texto`,
      items: edit
        ? []
        : advice.terms.map(({ written, better }) => ({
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
    const replacement = `\n- ${content}`;
    const id = JSON.stringify([original, content]);
    const offset = applied.get(id);
    const added = offset !== undefined;
    const copy = (
      <span className="min-w-0 flex-1">
        {skill && <span className="mb-0.5 block font-medium text-primary">${skill}</span>}
        {original ? <PhraseChange original={original} text={text} /> : text}
      </span>
    );
    if (!edit || original) {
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
      (skill
        ? !matchInlineSkills(prompt, [{ name: skill }]).next().done
        : prompt.includes(content));
    const start = offset ?? prompt.length;
    const end = added ? start + replacement.length : start;
    const stale =
      added &&
      (!prompt.startsWith(replacement, start) || (end < prompt.length && prompt[end] !== "\n"));
    const label = added ? gt`Desfazer` : gt`Adicionar`;
    const activate = () => {
      const changed = edit(id, prompt, start, end, added ? "" : replacement);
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
          aria-label={`${label} ${content}`}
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

  const choice = advice.choice;
  const optionId = (text: string) => `choice:${text}`;
  const selected = choice?.options.find((text) => applied.has(optionId(text)));
  const offset = selected ? applied.get(optionId(selected)) : undefined;
  const insertion = (text: string) =>
    choice?.target || (offset ?? prompt.length) === 0 ? text : "\n- " + text;
  const before = selected ? insertion(selected) : (choice?.target ?? "");
  const start = offset ?? choicePosition(prompt, before);
  const stale =
    start < 0 ||
    !prompt.startsWith(before, start) ||
    (selected !== undefined && choicePosition(prompt, before) !== start);
  function option(text: string) {
    const active = selected === text;
    const copy = (
      <>
        <span className="mt-1 shrink-0">
          {active ? (
            <CheckIcon className="size-3.5 text-primary" />
          ) : (
            <CircleIcon className="size-3 text-muted-foreground/65 group-hover/option:text-primary" />
          )}
        </span>
        <span>{text}</span>
      </>
    );
    if (!edit)
      return (
        <li key={text} className="flex items-start gap-2 px-2 py-1 text-sm leading-snug">
          {copy}
        </li>
      );
    return (
      <li key={text}>
        <button
          type="button"
          aria-pressed={active}
          disabled={stale}
          aria-label={active ? gt`Desfazer ${text}` : gt`Escolher ${text}`}
          className={cn(
            THREAD_DETAILS_PANEL_ROW_CLASS,
            "group/option flex h-auto min-h-8 w-full items-start gap-2 rounded-lg border border-foreground/15 bg-foreground/[0.025] px-2 py-1.5 text-start font-normal leading-snug whitespace-normal outline-none enabled:hover:border-primary/60 enabled:hover:text-foreground focus-visible:border-ring disabled:opacity-55",
            active && "border-primary/35 bg-primary/5 text-foreground",
          )}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            const changed = edit?.(
              optionId(text),
              prompt,
              start,
              start + before.length,
              active ? (choice?.target ?? "") : insertion(text),
              selected && optionId(selected),
            );
            setNotice(changed ? "" : gt`Confira o rascunho e tente novamente.`);
          }}
        >
          {copy}
        </button>
      </li>
    );
  }

  if (!choice && groups.every((group) => group.items.length === 0)) {
    return (
      <p className="p-2 text-xs text-muted-foreground">{gt`O prompt está bem direcionado.`}</p>
    );
  }
  return (
    <div className="flex flex-col gap-3 pt-2">
      {choice && (
        <section>
          <p className="mb-1.5 px-2 text-xs text-muted-foreground">
            {choice.target ? gt`Substituir “${choice.target}”` : gt`Acrescentar ao pedido`}
          </p>
          <ul className="flex flex-col gap-1">{choice.options.map(option)}</ul>
          {edit && stale && (
            <p
              role="status"
              className="mt-1 px-2 text-xs text-muted-foreground"
            >{gt`O trecho mudou. Use Alt+R para atualizar.`}</p>
          )}
        </section>
      )}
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
