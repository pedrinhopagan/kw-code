import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { resolveProviderSkillsForCwd } from "@t3tools/client-runtime/providerSkills";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { type PromptCoachAdvice, TextGenerationError } from "@t3tools/contracts/git";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { ChevronDownIcon, XIcon } from "lucide-react";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";

import { isCommandPaletteOpen } from "~/commandPaletteBus";
import type { ComposerHandleRef } from "~/composerHandleContext";
import { type ComposerThreadTarget, useComposerDraftStore } from "~/composerDraftStore";
import { isSideChatShortcutTarget } from "~/components/chat/useChatShortcuts";
import { Button } from "~/components/ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "~/components/ui/collapsible";
import { Spinner } from "~/components/ui/spinner";
import { isEditableFocused } from "~/lib/editableFocus";
import { isElementOfAnyWindow, useOwnerWindow } from "~/lib/ownerWindow";
import { isTerminalFocused } from "~/lib/terminalFocus";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import type { ChatMessage } from "~/types";
import { isPromptCoachShortcut, promptCoachMessages, promptCoachSkills } from "./promptCoach.logic";

interface ShownCoach {
  readonly draftKey: string;
  readonly draftTarget: ComposerThreadTarget;
  readonly state: CoachState;
}

type CoachState =
  | { kind: "loading" }
  | { kind: "empty" }
  | { kind: "ready"; advice: PromptCoachAdvice }
  | { kind: "failed"; detail: string };

const isTextGenerationError = Schema.is(TextGenerationError);

const isDraftEmpty = (target: ComposerThreadTarget) =>
  (useComposerDraftStore.getState().getComposerDraft(target)?.prompt ?? "").trim() === "";

const isWritingOutsideComposer = (target: EventTarget | null) =>
  isEditableFocused(target) &&
  !(isElementOfAnyWindow(target) && target.closest('[data-testid="composer-editor"]') !== null);

export function usePromptCoach(props: {
  readonly reveal: () => void;
  readonly environmentId: EnvironmentId;
  readonly draftTarget: ComposerThreadTarget;
  readonly draftKey: string;
  readonly composerRef: ComposerHandleRef;
  readonly provider: ServerProvider | null;
  readonly cwd: string | null;
  readonly projectTitle: string | null;
  readonly threadTitle: string | null;
  readonly messages: ReadonlyArray<ChatMessage>;
  readonly enabled: boolean;
  readonly embedded: boolean;
}) {
  const gt = useGT();
  const view = useOwnerWindow();
  const coach = useAtomCommand(serverEnvironment.promptCoach, { reportFailure: false });
  const [shown, setShown] = useState<ShownCoach | null>(null);
  const request = useRef<AbortController | null>(null);

  const close = () => {
    request.current?.abort();
    request.current = null;
    setShown(null);
  };

  const run = async () => {
    if (!props.enabled) return;
    props.reveal();
    const composer = props.composerRef.current?.getSendContext();
    const { draftKey, draftTarget, environmentId, provider, cwd } = props;
    request.current?.abort();
    request.current = null;
    if (!composer || composer.answeringPendingUserInput) {
      setShown({
        draftKey,
        draftTarget,
        state: {
          kind: "failed",
          detail: composer
            ? gt`Conclua a resposta pendente antes de pedir dicas.`
            : gt`O campo de mensagem ainda não está disponível.`,
        },
      });
      return;
    }
    const prompt = composer.prompt;
    if (prompt.trim() === "") {
      setShown({ draftKey, draftTarget, state: { kind: "empty" } });
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setShown({ draftKey, draftTarget, state: { kind: "loading" } });
    const result = await coach(
      {
        environmentId,
        input: {
          prompt,
          cwd,
          projectTitle: props.projectTitle,
          threadTitle: props.threadTitle,
          messages: promptCoachMessages(props.messages),
          skills: provider ? promptCoachSkills(resolveProviderSkillsForCwd(provider, cwd)) : [],
        },
      },
      { signal: controller.signal },
    );
    if (request.current !== controller) return;
    request.current = null;
    if (result._tag === "Success") {
      setShown({ draftKey, draftTarget, state: { kind: "ready", advice: result.value } });
      return;
    }
    const failure = squashAtomCommandFailure(result);
    setShown({
      draftKey,
      draftTarget,
      state: {
        kind: "failed",
        detail: isTextGenerationError(failure)
          ? failure.detail
          : gt`Não consegui falar com o servidor.`,
      },
    });
  };

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (
      !props.enabled ||
      !isPromptCoachShortcut(event) ||
      isSideChatShortcutTarget(event.target) !== props.embedded ||
      isTerminalFocused(view.document) ||
      isCommandPaletteOpen(view) ||
      isWritingOutsideComposer(event.target)
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) void run();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- attaches this chat's Alt+R listener to its window
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    view.addEventListener("keydown", listener, true);
    return () => view.removeEventListener("keydown", listener, true);
  }, [view]);
  const discardWhenDraftTurns = useEffectEvent((coached: ShownCoach) => {
    if (isDraftEmpty(coached.draftTarget) !== (coached.state.kind === "empty")) close();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- watches the draft store so advice ends with the draft it was written for
  useEffect(() => {
    if (shown === null) return;
    return useComposerDraftStore.subscribe(() => discardWhenDraftTurns(shown));
  }, [shown]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- stops the running agent when the chat unmounts
  useEffect(() => () => request.current?.abort(), []);

  return {
    state: shown?.draftKey === props.draftKey ? shown.state : null,
    enabled: props.enabled,
    run,
    close,
  };
}

export type PromptCoachController = ReturnType<typeof usePromptCoach>;

function revealGuide(node: HTMLElement | null) {
  const block = node?.closest<HTMLElement>("[data-thread-details-block]");
  if (!block) return;
  const view = block.ownerDocument.defaultView;
  if (!view) return;
  const frame = view.requestAnimationFrame(() => {
    if (!node?.isConnected) return;
    const viewport = block.closest<HTMLElement>('[data-slot="scroll-area-viewport"]');
    if (!viewport) return;
    block.scrollIntoView({
      block: block.offsetHeight > viewport.clientHeight ? "start" : "nearest",
      inline: "nearest",
    });
  });
  return () => view.cancelAnimationFrame(frame);
}

export function PromptCoachGuide({ state, close }: { state: CoachState; close: () => void }) {
  const gt = useGT();
  const dismiss = (
    <Button
      variant="ghost-muted"
      size="icon-xs"
      aria-label={state.kind === "loading" ? gt`Cancelar análise` : gt`Fechar dicas`}
      onMouseDown={(event) => event.preventDefault()}
      onClick={close}
    >
      <XIcon />
    </Button>
  );
  return (
    <div
      key={state.kind}
      ref={revealGuide}
      data-prompt-coach={state.kind}
      aria-live="polite"
      className="mt-1 border-t border-foreground/10 px-2 pt-2 text-sm leading-relaxed wrap-anywhere"
    >
      {state.kind === "ready" ? (
        <Collapsible defaultOpen>
          <div className="flex items-center gap-1">
            <CollapsibleTrigger className="group flex min-w-0 flex-1 items-center gap-1.5 py-1 text-start text-xs font-medium">
              <ChevronDownIcon className="size-3.5 text-muted-foreground transition-transform group-aria-expanded:rotate-180" />
              {gt`Guia do prompt`}
            </CollapsibleTrigger>
            {dismiss}
          </div>
          <CollapsiblePanel>
            <div className="flex flex-col gap-3 pt-2 pb-1">
              <p className="text-muted-foreground">{state.advice.goal}</p>
              <ul className="flex flex-col gap-2.5">
                {state.advice.tips.map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
              {state.advice.skills.length > 0 ? (
                <CoachSection title={gt`Skills`}>
                  {state.advice.skills.map((skill) => (
                    <li key={skill.name}>
                      <span className="font-medium text-primary">${skill.name}</span>{" "}
                      <span className="text-muted-foreground">{skill.reason}</span>
                    </li>
                  ))}
                </CoachSection>
              ) : null}
              {state.advice.terms.length > 0 ? (
                <CoachSection title={gt`Termos`}>
                  {state.advice.terms.map((term) => (
                    <li key={term.written}>
                      <span className="text-muted-foreground">{term.written}</span>
                      {" → "}
                      {term.better}
                    </li>
                  ))}
                </CoachSection>
              ) : null}
            </div>
          </CollapsiblePanel>
        </Collapsible>
      ) : (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {state.kind === "loading" && (
            <span className="text-primary">
              <Spinner size="sm" />
            </span>
          )}
          <span className="min-w-0 flex-1">
            {state.kind === "loading"
              ? gt`Analisando o prompt…`
              : state.kind === "empty"
                ? gt`Escreva algo antes de pedir dicas.`
                : state.detail}
          </span>
          {dismiss}
        </div>
      )}
    </div>
  );
}

function CoachSection(props: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5 border-t pt-3">
      <h3 className="text-muted-foreground text-xs">{props.title}</h3>
      <ul className="flex flex-col gap-1.5">{props.children}</ul>
    </section>
  );
}
