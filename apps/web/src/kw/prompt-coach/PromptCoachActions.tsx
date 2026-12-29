import type { PromptCoachAdvice, PromptCoachDecision } from "@t3tools/contracts/git";
import { matchInlineSkills } from "@t3tools/shared/inlineSkills";
import { diffWordsWithSpace } from "diff";
import { useGT } from "gt-react";
import { CheckIcon, CircleIcon, PenLineIcon, PlusIcon, Undo2Icon, XIcon } from "lucide-react";
import { useState } from "react";

import { type ComposerThreadTarget, useComposerDraftStore } from "~/composerDraftStore";
import { THREAD_DETAILS_PANEL_ROW_CLASS } from "~/components/chat/threadDetailsPanelStyles";
import { cn } from "~/lib/utils";
import {
  type DecisionEditPlan,
  findDecisionSelection,
  isDecisionSelectionValid,
  isDecisionTargetAvailable,
  normalizePromptCoachDecisions,
  planDecisionEdit,
} from "./promptCoach.logic";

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

function DecisionBlock({
  decisionIndex,
  decision,
  totalDecisions,
  showTitle,
  prompt,
  applied,
  legacy,
  applyEdit,
  onNotice,
}: {
  decisionIndex: number;
  decision: PromptCoachDecision;
  totalDecisions: number;
  showTitle: boolean;
  prompt: string;
  applied: ReadonlyMap<string, number>;
  legacy: boolean;
  applyEdit?: (prompt: string, plan: DecisionEditPlan) => boolean;
  onNotice: (message: string) => void;
}) {
  const gt = useGT();
  const [editingCustom, setEditingCustom] = useState(false);
  const [customDraft, setCustomDraft] = useState("");
  const selection = findDecisionSelection(decisionIndex, decision, applied, legacy);
  const selectionValid = !selection || isDecisionSelectionValid(prompt, selection);
  const targetAvailable = isDecisionTargetAvailable(prompt, decision, selection);
  const optionsDisabled = !selectionValid || !targetAvailable;
  const customDisabled = !selectionValid;

  const commit = (
    action:
      | { kind: "toggle-option"; optionIndex: number }
      | { kind: "set-custom"; text: string }
      | { kind: "clear" },
  ) => {
    if (!applyEdit) return false;
    const plan = planDecisionEdit({
      prompt,
      decisionIndex,
      decision,
      applied,
      legacy,
      action,
    });
    if (!plan) {
      onNotice(gt`Confira o rascunho e tente novamente.`);
      return false;
    }
    const changed = applyEdit(prompt, plan);
    onNotice(changed ? "" : gt`Confira o rascunho e tente novamente.`);
    return changed;
  };

  const submitCustom = () => {
    const trimmed = customDraft.replace(/\s+/g, " ").trim();
    if (!trimmed) {
      setEditingCustom(false);
      setCustomDraft("");
      return;
    }
    if (commit({ kind: "set-custom", text: trimmed })) {
      setEditingCustom(false);
      setCustomDraft("");
    }
  };

  return (
    <section
      data-prompt-coach-decision={decisionIndex}
      className={cn(decisionIndex > 0 && "border-t border-foreground/8 pt-3")}
    >
      {showTitle && (
        <h3 className="mb-1.5 flex items-baseline gap-1.5 px-1 text-sm leading-snug font-medium text-foreground">
          {totalDecisions > 1 && (
            <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums">
              {decisionIndex + 1}.
            </span>
          )}
          <span>{decision.question}</span>
        </h3>
      )}
      {decision.options.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {decision.options.map((item, optionIndex) => {
            const active = selection?.kind === "option" && selection.optionIndex === optionIndex;
            const copy = (
              <>
                <span className="shrink-0">
                  {active ? (
                    <CheckIcon className="size-3.5 text-primary" />
                  ) : (
                    <CircleIcon className="size-3 text-muted-foreground/65 group-hover/option:text-primary" />
                  )}
                </span>
                <span>{item.label}</span>
              </>
            );
            if (!applyEdit) {
              return (
                <li
                  key={item.text}
                  className="flex items-center gap-2 px-2 py-1 text-sm leading-snug"
                >
                  {copy}
                </li>
              );
            }
            return (
              <li key={item.text}>
                <button
                  type="button"
                  aria-pressed={active}
                  disabled={optionsDisabled}
                  aria-label={active ? gt`Desfazer ${item.label}` : gt`Escolher ${item.label}`}
                  className={cn(
                    THREAD_DETAILS_PANEL_ROW_CLASS,
                    "group/option flex h-auto min-h-8 w-full items-center gap-2 rounded-lg border border-foreground/15 bg-foreground/[0.025] px-2 py-2 text-start leading-snug font-normal whitespace-normal outline-none enabled:hover:border-primary/60 enabled:hover:text-foreground focus-visible:border-ring disabled:opacity-55",
                    active && "border-primary/35 bg-primary/5 text-foreground",
                  )}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => commit({ kind: "toggle-option", optionIndex })}
                >
                  {copy}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {selection?.kind === "custom" && !editingCustom && (
        <div className={cn(decision.options.length > 0 && "mt-1.5")}>
          {applyEdit ? (
            <button
              type="button"
              aria-pressed
              disabled={customDisabled}
              aria-label={gt`Desfazer resposta: ${selection.text}`}
              className={cn(
                THREAD_DETAILS_PANEL_ROW_CLASS,
                "group/option flex h-auto min-h-8 w-full items-center gap-2 rounded-lg border border-primary/35 bg-primary/5 px-2 py-2 text-start leading-snug font-normal whitespace-normal text-foreground outline-none enabled:hover:border-primary/60 focus-visible:border-ring disabled:opacity-55",
              )}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => commit({ kind: "clear" })}
            >
              <span className="shrink-0">
                <CheckIcon className="size-3.5 text-primary group-hover/option:hidden" />
                <Undo2Icon className="hidden size-3.5 text-muted-foreground group-hover/option:block" />
              </span>
              <span className="min-w-0 flex-1">{selection.text}</span>
            </button>
          ) : (
            <div className="flex items-center gap-2 px-2 py-1 text-sm leading-snug">
              <CheckIcon className="size-3.5 shrink-0 text-primary" />
              <span>{selection.text}</span>
            </div>
          )}
        </div>
      )}
      {applyEdit && editingCustom && (
        <form
          className={cn("flex items-center gap-1", decision.options.length > 0 && "mt-1.5")}
          onSubmit={(event) => {
            event.preventDefault();
            submitCustom();
          }}
        >
          <input
            type="text"
            autoFocus
            value={customDraft}
            aria-label={gt`Sua resposta para: ${decision.question}`}
            placeholder={gt`Sua resposta…`}
            className="min-w-0 flex-1 rounded-lg border border-foreground/20 bg-background/70 px-2 py-1.5 text-sm leading-snug text-foreground outline-none placeholder:text-muted-foreground/75 focus:border-ring"
            onChange={(event) => setCustomDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                setEditingCustom(false);
                setCustomDraft("");
              }
            }}
          />
          <button
            type="submit"
            aria-label={gt`Aplicar resposta`}
            disabled={!customDraft.trim()}
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-foreground/15 text-muted-foreground outline-none enabled:cursor-pointer enabled:hover:border-primary/60 enabled:hover:text-foreground focus-visible:border-ring disabled:opacity-45"
          >
            <CheckIcon className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label={gt`Cancelar resposta`}
            className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-transparent text-muted-foreground outline-none hover:border-foreground/15 hover:text-foreground focus-visible:border-ring"
            onClick={() => {
              setEditingCustom(false);
              setCustomDraft("");
            }}
          >
            <XIcon className="size-3.5" />
          </button>
        </form>
      )}
      {applyEdit && !editingCustom && selection?.kind !== "custom" && (
        <button
          type="button"
          disabled={customDisabled}
          className={cn(
            "mt-1.5 inline-flex items-center gap-1.5 rounded-md border border-transparent px-2 py-1 text-xs text-muted-foreground outline-none enabled:cursor-pointer enabled:hover:bg-foreground/5 enabled:hover:text-foreground focus-visible:border-ring disabled:opacity-50",
          )}
          onClick={() => {
            setCustomDraft("");
            setEditingCustom(true);
          }}
        >
          <PenLineIcon className="size-3" />
          {decision.options.length > 0 ? gt`Outra resposta…` : gt`Responder…`}
        </button>
      )}
      {applyEdit && (optionsDisabled || customDisabled) && (
        <p role="status" className="mt-1 px-2 text-xs text-muted-foreground">
          {gt`O trecho mudou. Use Alt+R para atualizar.`}
        </p>
      )}
    </section>
  );
}

export function PromptCoachActions({
  advice,
  draftTarget,
  applied,
  applyEdit,
  showAllQuestionTitles = false,
}: {
  advice: PromptCoachAdvice;
  draftTarget?: ComposerThreadTarget;
  applied: ReadonlyMap<string, number>;
  applyEdit?: (prompt: string, plan: DecisionEditPlan) => boolean;
  showAllQuestionTitles?: boolean;
}) {
  const gt = useGT();
  const prompt = useComposerDraftStore((store) =>
    draftTarget ? (store.getComposerDraft(draftTarget)?.prompt ?? "") : "",
  );
  const [notice, setNotice] = useState("");
  const decisions = normalizePromptCoachDecisions(advice);
  const legacy = !advice.decisions?.length;

  const groups: { label: string; items: Suggestion[] }[] = [
    {
      label: gt`Para você decidir`,
      items: advice.questions.map((text) => ({ text, question: true })),
    },
    {
      label: gt`Correções de texto`,
      items: applyEdit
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
    if (!applyEdit || original) {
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
      const nextText = added ? "" : replacement;
      const nextApplied = new Map(applied);
      const delta = nextText.length - (end - start);
      for (const [key, at] of nextApplied) {
        if (at >= end) nextApplied.set(key, at + delta);
      }
      if (!nextApplied.delete(id)) nextApplied.set(id, start);
      const changed = applyEdit(prompt, {
        start,
        end,
        replacement: nextText,
        applied: nextApplied,
        ...(nextText.length > 0
          ? { flashRange: { start: start + 1, end: start + nextText.length } }
          : {}),
      });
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

  if (!decisions.length && groups.every((group) => group.items.length === 0)) {
    return (
      <p className="p-2 text-xs text-muted-foreground">{gt`O prompt está bem direcionado.`}</p>
    );
  }

  return (
    <div className="flex flex-col gap-3 pt-2">
      {decisions.length > 0 && (
        <div className="flex flex-col gap-3">
          {decisions.map((decision, index) => (
            <DecisionBlock
              key={decision.question}
              decisionIndex={index}
              decision={decision}
              totalDecisions={decisions.length}
              showTitle={showAllQuestionTitles || decisions.length > 1}
              prompt={prompt}
              applied={applied}
              legacy={legacy}
              {...(applyEdit ? { applyEdit } : {})}
              onNotice={setNotice}
            />
          ))}
        </div>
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
