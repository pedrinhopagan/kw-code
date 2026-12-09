import type { UsageTone } from "~/components/chat/ThreadDetailsUsage";

const CONTEXT_COMPACT_WARNING_PERCENT = 70;
const CONTEXT_COMPACT_CRITICAL_PERCENT = 90;
const CONTEXT_COMPACT_THRESHOLD_WARNING_RATIO = 0.85;

export type ContextCompactAdvice = "critical" | "high" | "near_threshold" | null;

export function resolveContextCompactAdvice(input: {
  readonly usedPercent: number | null;
  readonly usedTokens: number;
  readonly autoCompactThreshold: number | null;
}): ContextCompactAdvice {
  if (input.usedPercent !== null && input.usedPercent >= CONTEXT_COMPACT_CRITICAL_PERCENT) {
    return "critical";
  }
  if (input.usedPercent !== null && input.usedPercent >= CONTEXT_COMPACT_WARNING_PERCENT) {
    return "high";
  }
  if (
    input.autoCompactThreshold !== null &&
    input.autoCompactThreshold > 0 &&
    input.usedTokens >= input.autoCompactThreshold * CONTEXT_COMPACT_THRESHOLD_WARNING_RATIO
  ) {
    return "near_threshold";
  }
  return null;
}

export function contextCompactAdviceTone(advice: ContextCompactAdvice): UsageTone {
  if (advice === "critical") return "error";
  if (advice === "high" || advice === "near_threshold") return "warning";
  return null;
}
