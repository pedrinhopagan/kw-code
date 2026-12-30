import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import type { DiscoveredLocalServer } from "@t3tools/contracts/preview";
import type { ProjectScript } from "@t3tools/contracts/project";

export const RUN_APP_TERMINAL_PREFIX = "run-";

export type RunAppMode = "auto" | "agent";

export interface RunAppTerminalMeta {
  readonly mode?: "simple" | "agent" | "reused";
  readonly url?: string;
  readonly path?: string;
  readonly login?: string;
  readonly summary?: string;
  readonly command?: string;
}

export type RunAppErrorKind = "limit" | "auth" | "manifest" | "config" | "runtime";

export interface RunAppErrorInfo {
  readonly kind: RunAppErrorKind;
  readonly headline: string;
  readonly detail: string;
  readonly attempts: ReadonlyArray<string>;
}

export interface RunAppTerminalMarkers {
  readonly meta: RunAppTerminalMeta | null;
  readonly readyUrl: string | null;
  readonly step: string | null;
  readonly error: RunAppErrorInfo | null;
}

export interface ThreadRunContext {
  readonly contextMarkdown: string;
  readonly hasThreadEnvActivity: boolean;
  readonly lastMentionedLocalPath: string | null;
}

const INFRA_PORTS = new Set([
  3306, 5432, 5433, 5434, 6379, 6380, 6792, 8108, 9200, 9300, 11434, 27017, 5672,
]);

const FRONTEND_PROCESS_RE =
  /\b(?:vite|next|nuxt|astro|svelte|remix|webpack|parcel|bun|node|deno)\b/i;

const NON_APP_SCRIPT_ICON = new Set(["test", "lint", "build", "configure"]);

const NON_APP_SCRIPT_RE =
  /\b(?:check|test|verify|verif|conferir|deploy|publicar|install|instalar|setup|build|lint|format|probe|atualizar)\b/i;

const APP_SCRIPT_RE = /\b(?:dev|run|start|rodar|abrir|jogo|app|site|loja|painel|gestor)\b/i;

const ENV_COMMAND_RE =
  /\b(?:docker|compose|postgres|psql|sqlite|prisma|drizzle|migrat|seed|dogama|db:|db\s|redis|typesense|\.env|PORT=|bun\s+(?:run\s+)?(?:dev|start|setup)|npm\s+run\s+(?:dev|start)|pnpm\s+(?:run\s+)?(?:dev|start)|vite|next\s+dev|localhost|127\.0\.0\.1|worktree-setup|supabase|wrangler|cargo\s+run)\b/i;

const ENV_MENTION_RE =
  /\b(?:seed|migration|migração|postgres|docker|typesense|banco local|dados fake|conta de teste|admin@|localhost:\d+|127\.0\.0\.1:\d+|mercado livre simulado|dogama db)\b/i;

const RELEVANT_OUTPUT_LINE_RE =
  /(?:https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0):\d+|porta|port\s*:?\s*\d+|email|senha|password|login|admin|token|seed|migrat|ready|listening|rodando|erro|error|failed)/i;

const LOCAL_URL_RE = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0):\d+(?:\/[^\s)\]"'`<>]*)?/gi;

const ANSI_RE = /\x1b(?:\[[0-9;?]*[A-Za-z]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[=>])/g;

const META_MARKER_RE = /T3_RUN_APP_META:([A-Za-z0-9+/=_-]+)/g;
const STEP_MARKER_RE = /T3_RUN_APP_STEP:([A-Za-z0-9+/=_-]+)/g;
const UP_MARKER_RE = /T3_RUN_APP_UP:(\S+)/g;
const ERR_JSON_MARKER_RE = /T3_RUN_APP_ERR_JSON:([A-Za-z0-9+/=_-]+)/g;
const ERR_MARKER_RE = /T3_RUN_APP_ERR:([^\r\n]+)/g;

export function isRunAppTerminal(terminalId: string): boolean {
  return terminalId.startsWith(RUN_APP_TERMINAL_PREFIX);
}

function serverScore(server: DiscoveredLocalServer): number {
  let score = 0;
  if (server.terminal?.terminalId.startsWith(RUN_APP_TERMINAL_PREFIX)) score += 100;
  if (INFRA_PORTS.has(server.port)) score -= 80;
  if (server.port >= 5170 && server.port <= 5199) score += 35;
  else if (server.port >= 3000 && server.port <= 3099) score += 20;
  else if (server.port >= 4000 && server.port <= 4999) score += 25;
  else if (server.port >= 8000 && server.port <= 8999) score += 10;
  if (server.processName && FRONTEND_PROCESS_RE.test(server.processName)) score += 15;
  return score;
}

export function pickBestLiveServer(
  servers: ReadonlyArray<DiscoveredLocalServer>,
): DiscoveredLocalServer | null {
  if (servers.length === 0) return null;
  let best = servers[0]!;
  let bestScore = serverScore(best);
  for (let index = 1; index < servers.length; index += 1) {
    const candidate = servers[index]!;
    const score = serverScore(candidate);
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}

function isRunnableAppScript(script: ProjectScript): boolean {
  if (script.runOnWorktreeCreate || script.runOnSettle) return false;
  if (NON_APP_SCRIPT_ICON.has(script.icon)) return false;
  if (NON_APP_SCRIPT_RE.test(`${script.id} ${script.name}`)) return false;
  return script.command.trim().length > 0;
}

export function pickSimpleRunScript(
  scripts: ReadonlyArray<ProjectScript>,
  preferredScriptId: string | null,
): ProjectScript | null {
  const candidates = scripts.filter(isRunnableAppScript);
  if (candidates.length === 0) return null;
  if (preferredScriptId) {
    const preferred = candidates.find((script) => script.id === preferredScriptId);
    if (preferred) return preferred;
  }
  return (
    candidates.find((script) => APP_SCRIPT_RE.test(`${script.id} ${script.name}`)) ??
    candidates.find((script) => script.icon === "play") ??
    candidates[0] ??
    null
  );
}

function trimMiddle(text: string, maxChars: number): string {
  const normalized = text.trim();
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, maxChars - 1)}…`;
}

function cleanUrlTail(raw: string): string {
  return raw.replace(/[.,;:!?]+$/, "");
}

function extractLocalPathFromText(text: string): string | null {
  const matches = text.match(LOCAL_URL_RE);
  if (!matches) return null;
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    try {
      const parsed = new URL(cleanUrlTail(matches[index]!));
      const fullPath = `${parsed.pathname}${parsed.search}${parsed.hash}`;
      if (fullPath && fullPath !== "/") return fullPath;
    } catch {
      continue;
    }
  }
  return null;
}

function summarizeCommandOutput(output: string | undefined): string {
  if (!output) return "";
  const lines = output
    .replace(ANSI_RE, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && RELEVANT_OUTPUT_LINE_RE.test(line));
  if (lines.length === 0) return "";
  return trimMiddle(lines.slice(-4).join(" | "), 320);
}

export function extractThreadRunContext(input: {
  readonly threadTitle: string | null;
  readonly projectName: string | null;
  readonly projectRoot: string | null;
  readonly branch: string | null;
  readonly worktreePath: string | null;
  readonly scripts: ReadonlyArray<ProjectScript>;
  readonly turnItems: ReadonlyArray<OrchestrationV2ProjectedTurnItem>;
  readonly livePortsOnMachine: ReadonlyArray<DiscoveredLocalServer>;
  readonly scenario?: string | undefined;
}): ThreadRunContext {
  const userMessages: string[] = [];
  const assistantMessages: string[] = [];
  const envCommands: Array<{ readonly cmd: string; readonly out: string }> = [];
  let hasThreadEnvActivity = false;
  let lastMentionedLocalPath: string | null = null;

  for (const projected of input.turnItems) {
    const item = projected.item;
    if (item.type === "user_message") {
      const text = item.text.trim();
      if (text.length > 0) userMessages.push(text);
    } else if (item.type === "assistant_message") {
      const text = item.text.trim();
      if (text.length > 0) {
        assistantMessages.push(text);
        const path = extractLocalPathFromText(text);
        if (path) lastMentionedLocalPath = path;
        if (ENV_MENTION_RE.test(text)) hasThreadEnvActivity = true;
      }
    } else if (item.type === "command_execution") {
      const cmd = item.input.trim();
      if (cmd.length > 0 && ENV_COMMAND_RE.test(cmd)) {
        hasThreadEnvActivity = true;
        envCommands.push({
          cmd: trimMiddle(cmd.replace(/\s+/g, " "), 240),
          out: summarizeCommandOutput(item.output),
        });
      }
    }
  }

  const pickedUsers =
    userMessages.length <= 4 ? userMessages : [userMessages[0]!, ...userMessages.slice(-3)];
  const pickedAssistants = assistantMessages.slice(-2);
  const pickedCommands = envCommands.slice(-14);

  const sections: string[] = [];
  const headerLines = [
    input.projectName ? `Projeto: ${input.projectName}` : null,
    input.projectRoot ? `Raiz do projeto: ${input.projectRoot}` : null,
    input.threadTitle ? `Thread: ${input.threadTitle}` : null,
    input.branch ? `Branch: ${input.branch}` : null,
    input.worktreePath ? `Worktree: ${input.worktreePath}` : null,
  ].filter((line): line is string => line !== null);
  if (headerLines.length > 0) {
    sections.push(`## Conversa\n${headerLines.join("\n")}`);
  }

  if (input.scenario?.trim()) {
    sections.push(`## Cenário pedido agora pelo usuário\n${trimMiddle(input.scenario, 1000)}`);
  }

  if (pickedUsers.length > 0) {
    sections.push(
      `## Pedidos do usuário nesta thread\n${pickedUsers.map((entry) => `- ${trimMiddle(entry, 600)}`).join("\n")}`,
    );
  }

  if (pickedAssistants.length > 0) {
    sections.push(
      `## Últimas entregas do agente principal\n${pickedAssistants.map((entry) => `- ${trimMiddle(entry, 900)}`).join("\n")}`,
    );
  }

  if (pickedCommands.length > 0) {
    sections.push(
      `## Comandos de ambiente/DB já executados nesta thread\n${pickedCommands
        .map((entry) => (entry.out ? `- \`${entry.cmd}\` -> ${entry.out}` : `- \`${entry.cmd}\``))
        .join("\n")}`,
    );
  }

  if (input.scripts.length > 0) {
    sections.push(
      `## Scripts cadastrados do projeto no T3\n${input.scripts
        .map((script) => `- [${script.id}] ${script.name}: \`${trimMiddle(script.command, 220)}\``)
        .join("\n")}`,
    );
  }

  if (input.livePortsOnMachine.length > 0) {
    sections.push(
      `## Servidores locais já ativos na máquina\n${input.livePortsOnMachine
        .slice(0, 12)
        .map(
          (server) =>
            `- ${server.url}${server.processName ? ` (${server.processName})` : ""}${server.terminal ? ` [terminal ${server.terminal.terminalId}]` : ""}`,
        )
        .join("\n")}`,
    );
  }

  return {
    contextMarkdown: trimMiddle(sections.join("\n\n"), 12_000),
    hasThreadEnvActivity,
    lastMentionedLocalPath,
  };
}

function decodeBase64Utf8(encoded: string): string | null {
  try {
    const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return new TextDecoder("utf-8").decode(bytes);
  } catch {
    return null;
  }
}

function isErrorKind(value: unknown): value is RunAppErrorKind {
  return (
    value === "limit" ||
    value === "auth" ||
    value === "manifest" ||
    value === "config" ||
    value === "runtime"
  );
}

export function parseRunAppTerminalMarkers(rawOutput: string): RunAppTerminalMarkers {
  const clean = rawOutput.replace(ANSI_RE, "");
  let meta: RunAppTerminalMeta | null = null;
  for (const match of clean.matchAll(META_MARKER_RE)) {
    const payload = match[1];
    if (!payload) continue;
    const decoded = decodeBase64Utf8(payload);
    if (!decoded) continue;
    try {
      const parsed = JSON.parse(decoded) as Record<string, unknown> | null;
      if (typeof parsed !== "object" || parsed === null) continue;
      meta = {
        ...(parsed.mode === "simple" || parsed.mode === "agent" || parsed.mode === "reused"
          ? { mode: parsed.mode }
          : {}),
        ...(typeof parsed.url === "string" && parsed.url.trim() ? { url: parsed.url.trim() } : {}),
        ...(typeof parsed.path === "string" && parsed.path.trim()
          ? { path: parsed.path.trim() }
          : {}),
        ...(typeof parsed.login === "string" && parsed.login.trim()
          ? { login: parsed.login.trim() }
          : {}),
        ...(typeof parsed.summary === "string" && parsed.summary.trim()
          ? { summary: parsed.summary.trim() }
          : {}),
        ...(typeof parsed.command === "string" ? { command: parsed.command.trim() } : {}),
      };
    } catch {
      continue;
    }
  }

  let step: string | null = null;
  for (const match of clean.matchAll(STEP_MARKER_RE)) {
    const payload = match[1];
    if (!payload) continue;
    const decoded = decodeBase64Utf8(payload);
    if (!decoded) continue;
    try {
      const parsed = JSON.parse(decoded) as Record<string, unknown> | null;
      if (typeof parsed?.text === "string" && parsed.text.trim()) {
        step = parsed.text.trim();
      }
    } catch {
      continue;
    }
  }

  let readyUrl: string | null = null;
  for (const match of clean.matchAll(UP_MARKER_RE)) {
    if (match[1]) readyUrl = match[1].trim();
  }

  let error: RunAppErrorInfo | null = null;
  for (const match of clean.matchAll(ERR_JSON_MARKER_RE)) {
    const payload = match[1];
    if (!payload) continue;
    const decoded = decodeBase64Utf8(payload);
    if (!decoded) continue;
    try {
      const parsed = JSON.parse(decoded) as Record<string, unknown> | null;
      if (typeof parsed !== "object" || parsed === null) continue;
      const headline = typeof parsed.headline === "string" ? parsed.headline.trim() : "";
      const detail = typeof parsed.detail === "string" ? parsed.detail.trim() : "";
      const attempts = Array.isArray(parsed.attempts)
        ? parsed.attempts
            .filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "")
            .map((entry) => entry.trim())
        : [];
      if (headline || detail) {
        error = {
          kind: isErrorKind(parsed.kind) ? parsed.kind : "runtime",
          headline,
          detail,
          attempts,
        };
      }
    } catch {
      continue;
    }
  }

  if (error === null) {
    for (const match of clean.matchAll(ERR_MARKER_RE)) {
      if (match[1]) {
        const text = match[1].trim();
        error = {
          kind: "runtime",
          headline: "",
          detail: text,
          attempts: [],
        };
      }
    }
  }

  return { meta, readyUrl, step, error };
}

export function extractTerminalCrashExcerpt(rawOutput: string): string {
  const clean = rawOutput.replace(ANSI_RE, "").replace(/\r/g, "");
  const lines = clean
    .split("\n")
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0 &&
        !line.startsWith("T3_RUN_APP_") &&
        !line.startsWith("sh -c 'f=$(mktemp)") &&
        !line.startsWith("❯") &&
        !/^[─━]+$/.test(line),
    );
  if (lines.length === 0) return "";
  return trimMiddle(lines.slice(-10).join("\n"), 800);
}

export function mergeServerUrlWithPath(
  baseUrl: string,
  pathOrUrl: string | null | undefined,
): string {
  const candidate = pathOrUrl?.trim();
  if (!candidate) return baseUrl;
  try {
    const base = new URL(baseUrl);
    if (/^https?:\/\//i.test(candidate)) {
      const target = new URL(candidate);
      const route = `${target.pathname}${target.search}${target.hash}`;
      if (!route || route === "/") return base.href;
      return new URL(route, base.origin).href;
    }
    const normalizedPath = candidate.startsWith("/") ? candidate : `/${candidate}`;
    return new URL(normalizedPath, base.origin).href;
  } catch {
    return baseUrl;
  }
}

export function extractPortFromUrl(rawUrl: string): number | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.port) {
      const port = Number(parsed.port);
      return Number.isInteger(port) && port > 0 && port <= 65535 ? port : null;
    }
    return parsed.protocol === "https:" ? 443 : 80;
  } catch {
    return null;
  }
}

const ENV_CHUNK_LIMIT = 7_000;

export function chunkEnvString(prefix: string, value: string): Record<string, string> {
  const env: Record<string, string> = {};
  if (value.length === 0) {
    env[`${prefix}_COUNT`] = "0";
    return env;
  }
  const count = Math.ceil(value.length / ENV_CHUNK_LIMIT);
  env[`${prefix}_COUNT`] = String(count);
  for (let index = 0; index < count; index += 1) {
    const start = index * ENV_CHUNK_LIMIT;
    env[`${prefix}_${index}`] = value.slice(start, start + ENV_CHUNK_LIMIT);
  }
  return env;
}
