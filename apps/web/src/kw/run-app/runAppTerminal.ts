import type { ProjectScript } from "@t3tools/contracts/project";

import { chunkEnvString, type RunAppMode } from "./runApp.logic";
import type { RunAppModelRuntime } from "./runAppModels.logic";

const RUN_APP_AGENT_RULES = String.raw`Você é um agente dedicado de ambiente e banco de dados para o atalho Alt+R do T3 Code.
Seu objetivo é deixar o app desta worktree/branch pronto para o usuário testar com clareza o que está sendo construído agora, de forma rápida e barata.

Regras obrigatórias:
1. REUTILIZE PRIMEIRO: leia a seção "Comandos de ambiente/DB já executados nesta thread", os containers Docker ativos e as portas já ouvindo. Se o agente principal já levantou banco, container, mock, .env ou seed nesta conversa/worktree, reaproveite esse mesmo ambiente sem resetar nem recriar do zero.
2. PREPARE O BANCO LOCAL PARA A FEATURE ATUAL:
   - Se o projeto usa banco local (Postgres/Docker/SQLite/Prisma/Drizzle/Dogama etc.), garanta que o serviço do banco esteja no ar, migrations pendentes aplicadas e existam registros mínimos e coerentes para exibir o que esta branch construiu (ou exatamente o cenário pedido pelo usuário).
   - NUNCA escreva, migre ou faça seed em staging ou produção. Use apenas banco local descartável. Na Dogama, staging (--staging) é somente leitura/cópia via "bun run --silent dogama db import ...".
   - Se o projeto não tem banco (ex.: site estático, jogo local), não invente setup de banco; descubra apenas como rodar rápido.
3. NÃO DEIXE O SERVIDOR DO APP PRESO NO SEU TURNO:
   - Infra em background via Docker (ex.: "docker compose up -d", "bun db:up") pode ficar rodando.
   - O servidor do app (web/api/dev server) NÃO deve ser iniciado por você em segundo plano; ele será executado pelo terminal principal via "exec" logo após você terminar.
   - Se o projeto precisa de dois processos (ex.: API + Web), combine em um único comando shell que encerra ambos ao sair, como: trap 'kill 0' EXIT INT TERM; (cmd_api) & cmd_web
   - Se o app já estiver rodando fora desta thread e puder ser reutilizado diretamente sem novo processo, use "command": "".
4. ESCOLHA PORTA LIVRE: confira as portas já ocupadas listadas no contexto para evitar conflito.
5. SEJA RÁPIDO E BARATO: não rode suítes de testes, não faça lint/typecheck, não refatore código da feature.
6. SAÍDA OBRIGATÓRIA: grave um JSON válido no caminho indicado em $T3_RUN_APP_MANIFEST com exatamente estas chaves:
{
  "command": "comando para rodar o app em primeiro plano no terminal (ou string vazia se já está rodando)",
  "cwd": "diretório relativo ou absoluto opcional (vazio = diretório atual)",
  "url": "URL local completa com a rota exata da feature (ex.: http://localhost:5176/proposta)",
  "login": "credencial de teste pronta para uso, se houver (ex.: admin@teste.local / 123456), senão string vazia",
  "summary": "1 frase curta em PT-BR do que foi reutilizado ou preparado no banco"
}
Depois de gravar $T3_RUN_APP_MANIFEST, responda com 1 frase curta e encerre.`;

const RUN_APP_SHELL_SCRIPT = String.raw`cleanup_self() {
  if [ -n "$T3_RUN_APP_SELF" ]; then
    rm -f "$T3_RUN_APP_SELF" 2>/dev/null || true
  fi
}
read_chunks() {
  prefix=$1
  eval "count=\$"$prefix"_COUNT"
  [ -n "$count" ] || count=0
  i=0
  while [ "$i" -lt "$count" ]; do
    eval "printf '%s' \"\$"$prefix"_"$i"\""
    i=$((i + 1))
  done
}
emit_meta() {
  python3 - "$1" <<'PY'
import base64, sys
raw = sys.argv[1].encode("utf-8")
print("T3_RUN_APP_META:" + base64.b64encode(raw).decode("ascii"), flush=True)
PY
}
emit_err() {
  printf '\n\033[31m✖ %s\033[0m\n' "$1"
  printf 'T3_RUN_APP_ERR:%s\n' "$1"
  cleanup_self
  exit 1
}
is_simple_project() {
  mode=$T3_RUN_APP_MODE
  [ -n "$mode" ] || mode=auto
  [ "$mode" = "auto" ] || return 1
  [ -n "$T3_RUN_APP_SIMPLE_CMD" ] || return 1
  [ "$T3_RUN_APP_HAS_ENV_ACTIVITY" != "1" ] || return 1
  [ -z "$T3_RUN_APP_SCENARIO" ] || return 1
  for f in docker-compose.yml docker-compose.yaml compose.yml compose.yaml prisma drizzle.config.ts drizzle.config.js drizzle.config.mjs supabase migrations tools/worktree-setup.sh; do
    [ ! -e "$f" ] || return 1
  done
  if [ -f package.json ]; then
    [ -d node_modules ] || return 1
    if grep -qiE '"(db:|db |migrate|seed|prisma|drizzle|dogama)' package.json 2>/dev/null; then
      return 1
    fi
  fi
  if command -v git >/dev/null 2>&1 && git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    changed=$(git status --porcelain 2>/dev/null; git diff --name-only HEAD 2>/dev/null)
    if printf '%s\n' "$changed" | grep -qiE '\.(sql|prisma)$|migrat|schema|seed|docker-compose|compose\.ya?ml'; then
      return 1
    fi
  fi
  return 0
}
simple_name=$T3_RUN_APP_SIMPLE_NAME
[ -n "$simple_name" ] || simple_name=app
if is_simple_project; then
  printf '\033[36m▶ Rodando "%s"\033[0m \033[2m(%s)\033[0m\n' "$simple_name" "$T3_RUN_APP_SIMPLE_CMD"
  meta_json=$(python3 - "$T3_RUN_APP_SIMPLE_PATH" "$simple_name" <<'PY'
import json, sys
print(json.dumps({"mode": "simple", "path": sys.argv[1], "summary": f"Rodando {sys.argv[2]} direto no terminal"}, ensure_ascii=False))
PY
)
  emit_meta "$meta_json"
  cleanup_self
  exec sh -c "$T3_RUN_APP_SIMPLE_CMD"
fi

driver=$T3_RUN_APP_DRIVER
model=$T3_RUN_APP_MODEL
home=$T3_RUN_APP_HOME
case "$home" in "~/"*) home=$HOME/$(printf '%s' "$home" | cut -c3-) ;; esac
case "$driver" in
  claudeAgent|codex) ;;
  *)
    if [ -n "$T3_RUN_APP_SIMPLE_CMD" ]; then
      printf '\033[33m! Nenhum modelo Claude/Codex ativo; rodando "%s" direto.\033[0m\n' "$simple_name"
      meta_json=$(python3 - "$T3_RUN_APP_SIMPLE_PATH" "$simple_name" <<'PY'
import json, sys
print(json.dumps({"mode": "simple", "path": sys.argv[1], "summary": f"Rodando {sys.argv[2]} direto no terminal"}, ensure_ascii=False))
PY
)
      emit_meta "$meta_json"
      cleanup_self
      exec sh -c "$T3_RUN_APP_SIMPLE_CMD"
    fi
    emit_err "Nenhuma conta Claude ou Codex ativa para o agente de ambiente; escolha no painel."
    ;;
esac

work=$(mktemp -d)
manifest="$work/launch.json"
log="$work/agent.log"
export T3_RUN_APP_MANIFEST="$manifest"
cleanup_work() { rm -rf "$work" 2>/dev/null || true; }

printf '\033[36m◆ Preparando ambiente e banco desta conversa\033[0m \033[2m(%s)\033[0m\n' "$model"
if [ -n "$T3_RUN_APP_SCENARIO" ]; then
  printf '\033[2m  Cenário: %s\033[0m\n' "$T3_RUN_APP_SCENARIO"
fi

read_chunks T3_RUN_APP_RULES > "$work/rules.md"
{
  read_chunks T3_RUN_APP_CONTEXT
  printf '\n\n## Estado local atual (coletado agora)\n'
  printf 'Diretório atual: %s\n' "$PWD"
  printf 'Caminho obrigatório do manifesto JSON: %s\n' "$manifest"
  if command -v git >/dev/null 2>&1 && git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    printf '\n### Git\n'
    printf 'Branch: %s\n' "$(git branch --show-current 2>/dev/null)"
    printf 'Commits recentes:\n%s\n' "$(git log -n 6 --format='- %h %s' 2>/dev/null)"
    printf 'Status:\n%s\n' "$(git status --short 2>/dev/null | head -n 40)"
    base=""
    for ref in origin/dev origin/HEAD dev origin/main main; do
      if git rev-parse --verify --quiet "$ref" >/dev/null 2>&1; then
        base="$ref"
        break
      fi
    done
    if [ -n "$base" ]; then
      diffstat=$(git diff --stat "$base"...HEAD 2>/dev/null | head -n 40)
      if [ -n "$diffstat" ]; then printf 'Diff vs %s:\n%s\n' "$base" "$diffstat"; fi
    fi
  fi
  printf '\n### Arquivos na raiz\n'
  ls -la 2>/dev/null | head -n 35
  if [ -f package.json ]; then
    printf '\n### package.json (scripts)\n'
    python3 - <<'PY' 2>/dev/null || true
import json
data = json.load(open("package.json"))
print(json.dumps(data.get("scripts", {}), indent=2, ensure_ascii=False)[:2500])
PY
  fi
  if command -v docker >/dev/null 2>&1; then
    dps=$(timeout 2 docker ps --format '{{.Names}}\t{{.Ports}}\t{{.Status}}' 2>/dev/null || true)
    if [ -n "$dps" ]; then
      printf '\n### Containers Docker em execução\n%s\n' "$dps"
    fi
  fi
  if command -v ss >/dev/null 2>&1; then
    ports=$(timeout 2 ss -H -ltnp 2>/dev/null | head -n 30 || true)
    if [ -n "$ports" ]; then
      printf '\n### Portas TCP locais já ocupadas\n%s\n' "$ports"
    fi
  fi
  if [ -f AGENTS.md ]; then
    printf '\n### Resumo do AGENTS.md\n'
    head -c 2200 AGENTS.md
  fi
} > "$work/prompt.md"

effort=low
if [ -n "$T3_RUN_APP_SCENARIO" ] || [ "$T3_RUN_APP_MODE" = "agent" ]; then
  effort=medium
fi

agent_ok=0
if [ "$driver" = codex ]; then
  if (if [ -n "$home" ]; then export CODEX_HOME="$home"; fi; codex exec --ephemeral --ignore-user-config -s danger-full-access -c service_tier=default -c model_reasoning_effort="$effort" -c model_instructions_file="$work/rules.md" -m "$model" -o "$work/reply.txt" - < "$work/prompt.md" > "$log" 2>&1); then
    agent_ok=1
  fi
else
  if (if [ -n "$home" ]; then export CLAUDE_CONFIG_DIR="$home"; fi; claude -p --no-session-persistence --strict-mcp-config --setting-sources project --dangerously-skip-permissions --effort "$effort" --model "$model" --system-prompt-file "$work/rules.md" < "$work/prompt.md" > "$work/reply.txt" 2> "$log"); then
    agent_ok=1
  fi
fi

if [ "$agent_ok" != 1 ] || [ ! -s "$manifest" ]; then
  printf '\n\033[2m--- log do agente ---\033[0m\n'
  tail -n 35 "$log" 2>/dev/null || true
  if [ -s "$work/reply.txt" ]; then
    printf '\n\033[2m--- resposta ---\033[0m\n'
    tail -n 20 "$work/reply.txt" 2>/dev/null || true
  fi
  cleanup_work
  emit_err "O agente de ambiente não conseguiu gerar o manifesto de inicialização."
fi

eval "$(python3 - "$manifest" <<'PY'
import json, shlex, sys
try:
    raw = json.load(open(sys.argv[1], encoding="utf-8"))
except Exception as exc:
    print(f"PARSE_ERR={shlex.quote(str(exc))}")
    sys.exit(0)
if not isinstance(raw, dict):
    print("PARSE_ERR='manifesto JSON inválido'")
    sys.exit(0)
cmd = str(raw.get("command") or "").strip()
cwd = str(raw.get("cwd") or "").strip()
url = str(raw.get("url") or "").strip()
login = str(raw.get("login") or "").strip()
summary = str(raw.get("summary") or "").strip()
mode = "reused" if not cmd else "agent"
meta = {"mode": mode, "url": url, "login": login, "summary": summary, "command": cmd}
print("PARSE_ERR=''")
print(f"LAUNCH_CMD={shlex.quote(cmd)}")
print(f"LAUNCH_CWD={shlex.quote(cwd)}")
print(f"LAUNCH_URL={shlex.quote(url)}")
print(f"LAUNCH_LOGIN={shlex.quote(login)}")
print(f"LAUNCH_SUMMARY={shlex.quote(summary)}")
print(f"LAUNCH_META_JSON={shlex.quote(json.dumps(meta, ensure_ascii=False))}")
PY
)"

if [ -n "$PARSE_ERR" ]; then
  cleanup_work
  emit_err "Manifesto inválido do agente: $PARSE_ERR"
fi

printf '\n\033[32m✓ Ambiente pronto\033[0m\n'
if [ -n "$LAUNCH_SUMMARY" ]; then printf '  \033[1mResumo:\033[0m %s\n' "$LAUNCH_SUMMARY"; fi
if [ -n "$LAUNCH_URL" ]; then printf '  \033[1mURL:\033[0m    %s\n' "$LAUNCH_URL"; fi
if [ -n "$LAUNCH_LOGIN" ]; then printf '  \033[1mLogin:\033[0m  %s\n' "$LAUNCH_LOGIN"; fi
if [ -n "$LAUNCH_CMD" ]; then printf '  \033[2m$ %s\033[0m\n' "$LAUNCH_CMD"; fi
printf '\n'
emit_meta "$LAUNCH_META_JSON"
cleanup_work

probe_url() {
  target_url=$1
  timeout_s=$2
  python3 - "$target_url" "$timeout_s" <<'PY'
import sys, time, urllib.error, urllib.request
url, limit = sys.argv[1], int(sys.argv[2])
deadline = time.time() + limit
while time.time() < deadline:
    try:
        req = urllib.request.Request(url, method="GET")
        with urllib.request.urlopen(req, timeout=2) as resp:
            if resp.status < 500:
                print("T3_RUN_APP_UP:" + url, flush=True)
                sys.exit(0)
    except urllib.error.HTTPError as err:
        if err.code < 500:
            print("T3_RUN_APP_UP:" + url, flush=True)
            sys.exit(0)
    except Exception:
        pass
    time.sleep(0.5)
sys.exit(1)
PY
}

if [ -z "$LAUNCH_CMD" ]; then
  if [ -n "$LAUNCH_URL" ]; then
    probe_url "$LAUNCH_URL" 10 || printf 'T3_RUN_APP_UP:%s\n' "$LAUNCH_URL"
  fi
  cleanup_self
  exit 0
fi

if [ -n "$LAUNCH_URL" ]; then
  (probe_url "$LAUNCH_URL" 60) &
fi

if [ -n "$LAUNCH_CWD" ] && [ -d "$LAUNCH_CWD" ]; then
  cd "$LAUNCH_CWD"
fi
cleanup_self
exec sh -c "$LAUNCH_CMD"
`;

export function runAppTerminalCommand(): string {
  return String.raw`sh -c 'f=$(mktemp); i=0; n=$T3_RUN_APP_SCRIPT_COUNT; [ -n "$n" ] || n=0; while [ "$i" -lt "$n" ]; do eval "printf %s \"\$T3_RUN_APP_SCRIPT_$i\"" >> "$f"; i=$((i + 1)); done; export T3_RUN_APP_SELF="$f"; exec sh "$f"'`;
}

export function buildRunAppTerminalEnv(input: {
  readonly mode: RunAppMode;
  readonly runtime: RunAppModelRuntime;
  readonly simpleScript: ProjectScript | null;
  readonly simplePath: string | null;
  readonly contextMarkdown: string;
  readonly hasThreadEnvActivity: boolean;
  readonly scenario?: string | undefined;
}): Record<string, string> {
  return {
    T3_RUN_APP_MODE: input.mode,
    T3_RUN_APP_DRIVER: input.runtime.driver,
    T3_RUN_APP_MODEL: input.runtime.model,
    T3_RUN_APP_HOME: input.runtime.home,
    T3_RUN_APP_SIMPLE_NAME: input.simpleScript?.name ?? "",
    T3_RUN_APP_SIMPLE_CMD: input.simpleScript?.command ?? "",
    T3_RUN_APP_SIMPLE_PATH: input.simplePath ?? "",
    T3_RUN_APP_HAS_ENV_ACTIVITY: input.hasThreadEnvActivity ? "1" : "0",
    T3_RUN_APP_SCENARIO: (input.scenario ?? "").trim().slice(0, 1_500),
    ...chunkEnvString("T3_RUN_APP_SCRIPT", RUN_APP_SHELL_SCRIPT),
    ...chunkEnvString("T3_RUN_APP_RULES", RUN_APP_AGENT_RULES),
    ...chunkEnvString("T3_RUN_APP_CONTEXT", input.contextMarkdown),
  };
}
