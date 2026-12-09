import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { useGT, useLocale, useMessages } from "gt-react";

import { useFormattingLocale } from "~/i18n/I18nProvider";
import { formatContextWindowTokens } from "~/lib/contextWindow";
import { cn } from "~/lib/utils";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { formatContextWindowCompactionMessage } from "~/components/chat/compaction.logic";
import {
  contextCompactAdviceTone,
  resolveContextCompactAdvice,
  type ContextCompactAdvice,
} from "./contextCompactAdvice";

export function ComposerContextMeter({
  usage,
  capacity,
}: {
  readonly usage: ContextWindowSnapshot | null;
  readonly capacity: number | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const formattingLocale = useFormattingLocale();
  const maxTokens = usage?.maxTokens != null && usage.maxTokens > 0 ? usage.maxTokens : capacity;
  const usedCount = usage?.usedTokens ?? 0;
  const used =
    usage === null
      ? 0
      : maxTokens !== null && usage.usedPercentage !== null
        ? Math.round(Math.max(0, Math.min(100, usage.usedPercentage)))
        : null;
  const threshold = usage?.autoCompactThreshold ?? null;
  const advice = resolveContextCompactAdvice({
    usedPercent: used,
    usedTokens: usedCount,
    autoCompactThreshold: threshold,
  });
  const tone = contextCompactAdviceTone(advice);
  const tick =
    maxTokens !== null && threshold !== null && threshold > 0 && threshold < maxTokens
      ? (threshold / maxTokens) * 100
      : null;
  const usedTokens = formatContextWindowTokens(usedCount, formattingLocale);
  const value =
    maxTokens !== null
      ? `${usedTokens} / ${formatContextWindowTokens(maxTokens, formattingLocale)}`
      : usedTokens;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <div
            tabIndex={0}
            aria-label={used !== null ? gt`${{ used }}% used` : gt`${{ usedTokens }} tokens used`}
            className="pointer-events-auto flex h-6 cursor-default items-center gap-2 rounded-md px-2 text-xs text-muted-foreground/80 outline-none tabular-nums hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          />
        }
      >
        {used !== null ? (
          <span className="relative h-[3px] w-16 rounded-full bg-muted-foreground/25">
            {used > 0 ? (
              <span
                className={cn(
                  "absolute inset-y-0 left-0 rounded-full",
                  tone === "error"
                    ? "bg-error"
                    : tone === "warning"
                      ? "bg-warning"
                      : "bg-muted-foreground",
                )}
                style={{ width: `max(${used}%, 4px)` }}
              />
            ) : null}
            {tick !== null ? (
              <span
                aria-hidden
                className="absolute -top-[3px] h-[9px] w-px -translate-x-1/2 bg-foreground/60"
                style={{ left: `${tick}%` }}
              />
            ) : null}
          </span>
        ) : null}
        <span>{value}</span>
      </TooltipTrigger>
      <TooltipPopup side="top" sideOffset={6}>
        <div className="flex max-w-64 flex-col gap-0.5">
          <span className="text-foreground">
            {used !== null
              ? gt`Context: ${{ used }}% used`
              : gt`Context: ${{ usedTokens }} tokens used`}
          </span>
          {maxTokens !== null ? (
            <span className="text-muted-foreground">
              {gt`${{ used: usedCount.toLocaleString(locale) }} of ${{ max: maxTokens.toLocaleString(locale) }} tokens`}
            </span>
          ) : null}
          {threshold !== null && threshold > 0 ? (
            <span className="text-muted-foreground">
              {formatContextWindowCompactionMessage(threshold, m)}
            </span>
          ) : null}
          <ContextCompactTooltipAdvice advice={advice} />
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}

function ContextCompactTooltipAdvice({ advice }: { readonly advice: ContextCompactAdvice }) {
  const gt = useGT();
  if (advice === "critical") {
    return (
      <span className="text-error-foreground">
        {gt`Contexto quase cheio (90%+). Compacte agora para evitar perder detalhes.`}
      </span>
    );
  }
  if (advice === "high") {
    return (
      <span className="text-warning-foreground">
        {gt`Acima de 70% da janela. Vale compactar para manter foco e reduzir custo.`}
      </span>
    );
  }
  if (advice === "near_threshold") {
    return (
      <span className="text-warning-foreground">
        {gt`Perto da compactação automática. Vale compactar agora e seguir com o próximo pedido.`}
      </span>
    );
  }
  return null;
}
