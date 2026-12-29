import { useGT } from "gt-react";
import { ChevronDownIcon, HistoryIcon } from "lucide-react";

import { Button } from "~/components/ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "~/components/ui/collapsible";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "~/components/ui/popover";
import { PromptCoachActions } from "./PromptCoachActions";
import { normalizePromptCoachDecisions } from "./promptCoach.logic";
import type { SavedGuide } from "./promptCoachHistory";

export function PromptCoachHistoryButton({ history }: { history: ReadonlyArray<SavedGuide> }) {
  const gt = useGT();
  if (!history.length) return null;
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button variant="ghost-muted" size="icon-xs" aria-label={gt`Histórico do instrutor`} />
        }
      >
        <HistoryIcon />
      </PopoverTrigger>
      <PopoverPopup width="md" align="end" padding="compact">
        <PopoverTitle className="m-2">{gt`Histórico do instrutor`}</PopoverTitle>
        <div className="divide-y divide-foreground/10 wrap-anywhere">
          {history.map(({ advice, applied, at }, index) => {
            const decisions = normalizePromptCoachDecisions(advice);
            const title =
              decisions.length > 1
                ? `${decisions[0]!.question} (+${decisions.length - 1})`
                : advice.goal || gt`Guia do prompt`;
            return (
              <Collapsible key={at} defaultOpen={index === 0} className="my-1">
                <CollapsibleTrigger className="group flex w-full items-center gap-2 rounded-lg border border-transparent px-2 py-1.5 text-start text-sm leading-snug font-medium outline-none hover:border-foreground/20 hover:bg-foreground/5 focus-visible:border-ring active:bg-foreground/10">
                  <span className="min-w-0 flex-1">
                    <time
                      className="mb-0.5 block text-xs font-normal text-muted-foreground tabular-nums"
                      dateTime={new Date(at).toISOString()}
                    >
                      {new Date(at).toLocaleString("pt-BR", {
                        day: "2-digit",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </time>
                    {title}
                  </span>
                  <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-aria-expanded:rotate-180 motion-reduce:transition-none" />
                </CollapsibleTrigger>
                <CollapsiblePanel>
                  {advice.usage && (
                    <p className="px-2 pt-1 text-xs text-muted-foreground tabular-nums">
                      {gt`${advice.usage.model} · ${advice.usage.input} tokens de entrada (${advice.usage.cached} em cache) · ${advice.usage.output} de saída`}
                    </p>
                  )}
                  <PromptCoachActions
                    advice={advice}
                    applied={new Map(applied)}
                    showAllQuestionTitles={decisions.length > 1}
                  />
                </CollapsiblePanel>
              </Collapsible>
            );
          })}
        </div>
      </PopoverPopup>
    </Popover>
  );
}
