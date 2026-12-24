import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { T, useGT } from "gt-react";
import { CheckIcon, SendHorizontalIcon } from "lucide-react";
import { useState, type MouseEvent } from "react";
import { type ComposerThreadDraftState, useComposerDraftStore } from "~/composerDraftStore";
import { useComposerHandleContext } from "~/composerHandleContext";
import { cn } from "~/lib/utils";
import type { TimelineEntry } from "~/session-logic";
import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { toastManager } from "~/components/ui/toast";
import {
  detectAssistantChoices,
  ensureChoiceSelected,
  findLatestAssistantChoiceMessage,
  formatChoiceDraftPrefix,
  mergeChoiceDraft,
  toggleChoiceSelection,
  type AssistantChoiceOption,
  type AssistantChoiceSet,
} from "./assistantChoices.logic";

interface AssistantChoiceChipsProps {
  readonly timelineEntries: ReadonlyArray<TimelineEntry>;
  readonly routeThreadKey: string;
  readonly threadRef: ScopedThreadRef | null;
  readonly enabled: boolean;
  readonly onSendMessage: ((text: string) => Promise<void>) | undefined;
}

interface ChoiceSelectionState {
  readonly messageKey: string;
  readonly selectedIds: ReadonlyArray<string>;
  readonly appliedPrefix: string;
}

const EMPTY_SELECTION: ChoiceSelectionState = {
  messageKey: "",
  selectedIds: [],
  appliedPrefix: "",
};

function draftHasNonPromptContent(draft: ComposerThreadDraftState | null): boolean {
  if (!draft) return false;
  return (
    draft.images.length > 0 ||
    draft.files.length > 0 ||
    draft.persistedAttachments.length > 0 ||
    draft.terminalContexts.length > 0 ||
    draft.previewAnnotations.length > 0 ||
    draft.reviewComments.length > 0 ||
    draft.threadContexts.length > 0 ||
    draft.environmentContexts.length > 0 ||
    draft.replyTo !== null
  );
}

export function AssistantChoiceChips({
  timelineEntries,
  routeThreadKey,
  threadRef,
  enabled,
  onSendMessage,
}: AssistantChoiceChipsProps) {
  const gt = useGT();
  if (!enabled || !threadRef) return null;

  const latestMessage = findLatestAssistantChoiceMessage(timelineEntries);
  if (!latestMessage) return null;

  const choiceSet = detectAssistantChoices(latestMessage.text, {
    yes: gt`Sim`,
    no: gt`Não`,
  });
  if (!choiceSet) return null;

  return (
    <AssistantChoiceChipsBar
      choiceSet={choiceSet}
      messageKey={`${routeThreadKey}\0${latestMessage.id}`}
      threadRef={threadRef}
      onSendMessage={onSendMessage}
    />
  );
}

function AssistantChoiceChipsBar({
  choiceSet,
  messageKey,
  threadRef,
  onSendMessage,
}: {
  readonly choiceSet: AssistantChoiceSet;
  readonly messageKey: string;
  readonly threadRef: ScopedThreadRef;
  readonly onSendMessage: ((text: string) => Promise<void>) | undefined;
}) {
  const gt = useGT();
  const composerRef = useComposerHandleContext();
  const draftPrompt = useComposerDraftStore(
    (store) => store.getComposerDraft(threadRef)?.prompt ?? "",
  );
  const [selectionState, setSelectionState] = useState<ChoiceSelectionState>(EMPTY_SELECTION);
  const [sendingMessageKey, setSendingMessageKey] = useState<string | null>(null);

  const isSameMessage = selectionState.messageKey === messageKey;
  const draftCleared =
    isSameMessage && selectionState.appliedPrefix.length > 0 && draftPrompt.trim().length === 0;
  const activeSelectedIds = isSameMessage && !draftCleared ? selectionState.selectedIds : [];
  const activeAppliedPrefix = isSameMessage && !draftCleared ? selectionState.appliedPrefix : "";
  const isSending = sendingMessageKey === messageKey;
  const prefixLabel = gt`Escolho`;

  const applySelectionToDraft = (nextSelectedIds: ReadonlyArray<string>) => {
    const store = useComposerDraftStore.getState();
    const currentPrompt = store.getComposerDraft(threadRef)?.prompt ?? "";
    const nextPrefix = formatChoiceDraftPrefix(choiceSet, nextSelectedIds, prefixLabel);
    const nextPrompt = mergeChoiceDraft(currentPrompt, activeAppliedPrefix, nextPrefix);
    store.setPrompt(threadRef, nextPrompt);
    setSelectionState({
      messageKey,
      selectedIds: nextSelectedIds,
      appliedPrefix: nextPrefix,
    });
    return nextPrompt;
  };

  const sendDraftText = async (promptToSend: string) => {
    const trimmed = promptToSend.trim();
    if (!onSendMessage || !trimmed || isSending) return;
    const store = useComposerDraftStore.getState();
    const currentDraft = store.getComposerDraft(threadRef);
    if (draftHasNonPromptContent(currentDraft)) {
      composerRef?.current?.focusAtEnd();
      toastManager.add({
        type: "info",
        title: gt`Envie pelo campo de mensagem para incluir os anexos.`,
      });
      return;
    }
    setSendingMessageKey(messageKey);
    try {
      await onSendMessage(trimmed);
      const latestPrompt =
        useComposerDraftStore.getState().getComposerDraft(threadRef)?.prompt ?? "";
      if (latestPrompt === promptToSend) {
        useComposerDraftStore.getState().setPrompt(threadRef, "");
      }
      setSelectionState((current) =>
        current.messageKey === messageKey ? EMPTY_SELECTION : current,
      );
    } catch (error) {
      toastManager.add({
        type: "error",
        title: gt`Não foi possível enviar a escolha`,
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setSendingMessageKey((current) => (current === messageKey ? null : current));
    }
  };

  const handleChipClick = (event: MouseEvent<HTMLButtonElement>, optionId: string) => {
    if (event.detail >= 2 || isSending) return;
    const nextSelectedIds = toggleChoiceSelection(choiceSet, activeSelectedIds, optionId);
    applySelectionToDraft(nextSelectedIds);
  };

  const handleChipDoubleClick = (optionId: string) => {
    if (isSending || !onSendMessage) return;
    const nextSelectedIds = ensureChoiceSelected(choiceSet, activeSelectedIds, optionId);
    const nextPrompt = applySelectionToDraft(nextSelectedIds);
    void sendDraftText(nextPrompt);
  };

  const handleSendClick = () => {
    const fallback = formatChoiceDraftPrefix(choiceSet, activeSelectedIds, prefixLabel);
    const promptToSend = draftPrompt.trim().length > 0 ? draftPrompt : fallback;
    void sendDraftText(promptToSend);
  };

  const isMultiGroup = choiceSet.kind === "grouped" && choiceSet.groups.length > 1;
  const showSendButton = activeSelectedIds.length > 0 && onSendMessage !== undefined;
  const sendButton = showSendButton ? (
    <SharedTooltipTrigger
      render={
        <Button
          type="button"
          size="compact"
          variant="secondary"
          disabled={isSending}
          onClick={handleSendClick}
        />
      }
      label={
        <>
          <T>Enviar agora (ou clique duplo em uma opção)</T>
        </>
      }
    >
      <SendHorizontalIcon className={cn("size-3", isSending && "motion-safe:animate-pulse")} />
      {isSending ? <T>Enviando...</T> : <T>Enviar</T>}
    </SharedTooltipTrigger>
  ) : null;

  const renderChip = (option: AssistantChoiceOption) => {
    const isSelected = activeSelectedIds.includes(option.id);
    const isYesNo = choiceSet.kind === "yes-no";
    const button = (
      <button
        type="button"
        aria-pressed={isSelected}
        disabled={isSending}
        onClick={(event) => handleChipClick(event, option.id)}
        onDoubleClick={() => handleChipDoubleClick(option.id)}
        className={cn(
          "group inline-flex min-h-7 max-w-full cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-left text-xs outline-none transition-colors duration-150 active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
          isSelected
            ? "border-primary/45 bg-primary/10 text-foreground hover:bg-primary/15"
            : "border-border/70 bg-muted/25 text-foreground/80 hover:border-border hover:bg-accent/60 hover:text-foreground",
        )}
      >
        {isSelected ? <CheckIcon className="size-3 shrink-0 text-primary" aria-hidden /> : null}
        <span
          className={cn(
            "shrink-0 tabular-nums",
            isYesNo
              ? "font-medium"
              : cn(
                  "font-mono text-2xs font-medium",
                  isSelected ? "text-primary" : "text-muted-foreground group-hover:text-foreground",
                ),
          )}
        >
          {option.label}
        </span>
        {option.shortTitle ? (
          <span
            className={cn(
              "min-w-0 max-w-64 truncate",
              isSelected ? "font-medium text-foreground" : "text-foreground/85",
            )}
          >
            {option.shortTitle}
          </span>
        ) : null}
      </button>
    );

    if (option.truncated && option.fullTitle) {
      return <SharedTooltipTrigger key={option.id} render={button} label={option.fullTitle} />;
    }
    return (
      <span key={option.id} className="inline-flex max-w-full">
        {button}
      </span>
    );
  };

  return (
    <div className="messages-timeline-row-frame" data-assistant-choice-chips="true">
      <div className="chat-content-lane overflow-x-clip">
        <div className="px-1 pb-1">
          {isMultiGroup ? (
            <div role="group" aria-label={gt`Opções sugeridas`} className="flex flex-col gap-1.5">
              {choiceSet.groups.map((group) => (
                <div
                  key={group.id}
                  role="group"
                  aria-label={group.title ?? group.id}
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {group.title ? (
                    <span className="min-w-0 max-w-44 truncate pe-0.5 text-2xs font-medium text-muted-foreground tabular-nums">
                      {group.title}
                    </span>
                  ) : null}
                  {group.options.map(renderChip)}
                </div>
              ))}
              {sendButton ? <div className="flex pt-0.5">{sendButton}</div> : null}
            </div>
          ) : (
            <div
              role="group"
              aria-label={gt`Opções sugeridas`}
              className="flex flex-wrap items-center gap-1.5"
            >
              {choiceSet.groups[0]?.options.map(renderChip)}
              {sendButton}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
