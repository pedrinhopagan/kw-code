import type { ProjectScript } from "@t3tools/contracts/project";

import { PANEL_AGENT } from "../panelAgent";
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
6. SAÍDA OBRIGATÓRIA: grave um JSON válido no arquivo exato indicado em "Caminho obrigatório do manifesto JSON" abaixo (e também em $T3_RUN_APP_MANIFEST) com exatamente estas chaves:
{
  "command": "comando para rodar o app em primeiro plano no terminal (ou string vazia se já está rodando)",
  "cwd": "diretório relativo ou absoluto opcional (vazio = diretório atual)",
  "url": "URL local completa com a rota exata da feature (ex.: http://localhost:5176/proposta)",
  "login": "credencial de teste pronta para uso, se houver (ex.: admin@teste.local / 123456), senão string vazia",
  "summary": "1 frase curta em PT-BR do que foi reutilizado ou preparado no banco"
}
Na sua resposta final, inclua também o mesmo JSON e encerre.`;

const RUN_APP_SHELL_SCRIPT = String.raw`${PANEL_AGENT}
cleanup_self() {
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
emit_b64() {
  tag=$1
  payload=$2
  python3 - "$tag" "$payload" <<'PY'
import base64, sys
raw = sys.argv[2].encode("utf-8")
print(sys.argv[1] + ":" + base64.b64encode(raw).decode("ascii"), flush=True)
PY
}
emit_meta() {
  emit_b64 "T3_RUN_APP_META" "$1"
}
emit_step() {
  step_json=$(python3 - "$1" <<'PY'
import json, sys
print(json.dumps({"text": sys.argv[1]}, ensure_ascii=False))
PY
)
  emit_b64 "T3_RUN_APP_STEP" "$step_json"
}
emit_err_json() {
  kind=$1
  headline=$2
  detail=$3
  attempts_file=$4
  err_json=$(python3 - "$kind" "$headline" "$detail" "$attempts_file" <<'PY'
import json, sys
kind, headline, detail, af = sys.argv[1:5]
attempts = []
if af:
    try:
        for ln in open(af, encoding="utf-8", errors="replace"):
            ln = ln.strip()
            if ln:
                attempts.append(ln)
    except OSError:
        pass
print(json.dumps({"kind": kind, "headline": headline, "detail": detail[:900], "attempts": attempts}, ensure_ascii=False))
PY
)
  printf '\n\033[31m✖ %s\033[0m\n' "$headline"
  if [ -n "$detail" ]; then
    printf '\033[2m%s\033[0m\n' "$detail"
  fi
  emit_b64 "T3_RUN_APP_ERR_JSON" "$err_json"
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
  emit_step "Rodando $simple_name direto no terminal…"
  meta_json=$(python3 - "$T3_RUN_APP_SIMPLE_PATH" "$simple_name" <<'PY'
import json, sys
print(json.dumps({"mode": "simple", "path": sys.argv[1], "summary": f"Rodando {sys.argv[2]} direto no terminal"}, ensure_ascii=False))
PY
)
  emit_meta "$meta_json"
  cleanup_self
  exec sh -c "$T3_RUN_APP_SIMPLE_CMD"
fi

cand_count=$T3_RUN_APP_CAND_COUNT
[ -n "$cand_count" ] || cand_count=0
if [ "$cand_count" -eq 0 ]; then
  if [ "$T3_RUN_APP_MODE" = auto ] && [ -n "$T3_RUN_APP_SIMPLE_CMD" ]; then
    printf '\033[33m! Nenhum modelo ativo; rodando "%s" direto.\033[0m\n' "$simple_name"
    emit_step "Rodando $simple_name direto no terminal…"
    meta_json=$(python3 - "$T3_RUN_APP_SIMPLE_PATH" "$simple_name" <<'PY'
import json, sys
print(json.dumps({"mode": "simple", "path": sys.argv[1], "summary": f"Rodando {sys.argv[2]} direto no terminal"}, ensure_ascii=False))
PY
)
    emit_meta "$meta_json"
    cleanup_self
    exec sh -c "$T3_RUN_APP_SIMPLE_CMD"
  fi
  emit_err_json "config" "Nenhum provedor ativo" "Escolha uma conta e um modelo na seção Ambiente." ""
fi

work=$(mktemp -d)
manifest="$work/launch.json"
log="$work/agent.log"
attempts="$work/attempts.txt"
export T3_RUN_APP_MANIFEST="$manifest"
cleanup_work() { rm -rf "$work" 2>/dev/null || true; }
trap 'cleanup_work; cleanup_self; exit 130' INT HUP TERM

{
  read_chunks T3_RUN_APP_RULES
  printf '\n\n'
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

default_effort=low
if [ -n "$T3_RUN_APP_SCENARIO" ] || [ "$T3_RUN_APP_MODE" = "agent" ]; then
  default_effort=medium
fi

extract_manifest_from_reply() {
  python3 - "$work/reply.txt" "$manifest" <<'PY'
import json, re, sys
reply_path, manifest_path = sys.argv[1], sys.argv[2]
try:
    text = open(reply_path, encoding="utf-8", errors="replace").read()
except OSError:
    sys.exit(1)
fence = chr(96) * 3
blocks = re.findall(fence + r"(?:json)?\s*(\{.*?\})\s*" + fence, text, flags=re.S)
if not blocks:
    m = re.search(r"(\{[^{}]*\"url\"[^{}]*\})", text, flags=re.S)
    if m:
        blocks = [m.group(1)]
for raw in reversed(blocks):
    try:
        obj = json.loads(raw)
        if isinstance(obj, dict) and ("command" in obj or "url" in obj):
            json.dump(obj, open(manifest_path, "w", encoding="utf-8"), ensure_ascii=False)
            sys.exit(0)
    except Exception:
        continue
sys.exit(1)
PY
}

diagnose_failure() {
  python3 - "$log" "$work/reply.txt" "$1" "$2" <<'PY'
import re, shlex, sys
log_p, rep_p, label, exit_code = sys.argv[1:5]
ansi = re.compile(r"\x1b(?:\[[0-9;?]*[A-Za-z]|\][^\x07\x1b]*(?:\x07|\x1b\\))")

def clean_lines(path):
    try:
        raw = open(path, encoding="utf-8", errors="replace").read()
    except OSError:
        return []
    out = []
    skip = False
    for ln in ansi.sub("", raw).splitlines():
        s = ln.strip()
        if not s:
            continue
        if s.startswith("## Conversa") or s.startswith("### Portas TCP") or s.startswith("### Resumo do AGENTS.md") or s.startswith("Você é um agente dedicado"):
            skip = True
            continue
        if skip and (s.startswith("ERROR:") or s.startswith("Error:") or "limit" in s.lower() or "failed" in s.lower() or "unauthorized" in s.lower()):
            skip = False
        if not skip:
            out.append(s)
    return out

lines = clean_lines(log_p) + clean_lines(rep_p)
full = "\n".join(lines)

limit_re = re.compile(r"(hit your .*limit|usage limit|rate limit|quota|too many requests|429|overloaded|resets )", re.I)
auth_re = re.compile(r"(not logged in|unauthorized|authentication|invalid api key|expired token|please login)", re.I)
err_re = re.compile(r"(?:^ERROR:|^Error:|failed|exception|command not found|no such file|permission denied|EACCES|ENOENT|timeout)", re.I)

kind = "manifest"
headline = f"Falha ao preparar o ambiente ({label})"
if limit_re.search(full):
    kind = "limit"
    headline = f"Limite de uso atingido em {label}"
elif auth_re.search(full):
    kind = "auth"
    headline = f"Conta {label} sem autenticação ativa"
elif exit_code != "0":
    kind = "runtime"
    headline = f"O agente {label} encerrou com erro (código {exit_code})"

key_lines = []
for ln in lines:
    if limit_re.search(ln) or auth_re.search(ln) or err_re.search(ln):
        if ln not in key_lines:
            key_lines.append(ln)

if key_lines:
    short = key_lines[-1][:200]
    detail = "\n".join(key_lines[-6:])[:800]
elif lines:
    short = lines[-1][:200]
    detail = "\n".join(lines[-8:])[:800]
else:
    short = f"Processo saiu com código {exit_code} sem detalhes no log."
    detail = short

print(f"DIAG_KIND={shlex.quote(kind)}")
print(f"DIAG_HEADLINE={shlex.quote(headline)}")
print(f"DIAG_SHORT={shlex.quote(short)}")
print(f"DIAG_DETAIL={shlex.quote(detail)}")
PY
}

agent_ok=0
ci=0
last_kind="manifest"
last_headline="Falha ao preparar o ambiente"
last_detail=""
while [ "$ci" -lt "$cand_count" ]; do
  eval "instance=\$T3_RUN_APP_CAND_"$ci"_INSTANCE"
  eval "driver=\$T3_RUN_APP_CAND_"$ci"_DRIVER"
  eval "model=\$T3_RUN_APP_CAND_"$ci"_MODEL"
  eval "home=\$T3_RUN_APP_CAND_"$ci"_HOME"
  eval "label=\$T3_RUN_APP_CAND_"$ci"_LABEL"
  eval "binary=\$T3_RUN_APP_CAND_"$ci"_BIN"
  eval "selected_effort=\$T3_RUN_APP_CAND_"$ci"_EFFORT"
  effort=$selected_effort
  [ -n "$effort" ] || effort=$default_effort
  case "$home" in "~/"*) home=$HOME/$(printf '%s' "$home" | cut -c3-) ;; esac
  [ -n "$label" ] || label="$model"
  rm -f "$manifest" "$work/reply.txt" "$log"

  if [ "$ci" -eq 0 ]; then
    printf '\033[36m◆ Preparando ambiente e banco desta conversa\033[0m \033[2m(%s · %s)\033[0m\n' "$label" "$model"
    emit_step "Preparando com $label ($model)…"
    if [ -n "$T3_RUN_APP_SCENARIO" ]; then
      printf '\033[2m  Cenário: %s\033[0m\n' "$T3_RUN_APP_SCENARIO"
    fi
  else
    printf '\033[33m↻ Tentando alternativa:\033[0m \033[2m%s · %s\033[0m\n' "$label" "$model"
    emit_step "Tentando alternativa: $label ($model)…"
  fi

  run_status=0
  if [ "$driver" = codex ]; then
    bin=$binary
    [ -n "$bin" ] || bin=codex
    (if [ -n "$home" ]; then export CODEX_HOME="$home"; fi; "$bin" exec --ephemeral --ignore-user-config -s danger-full-access -c service_tier=default -c model_reasoning_effort="$effort" -m "$model" -o "$work/reply.txt" - < "$work/prompt.md" > "$log" 2>&1) || run_status=$?
  elif [ "$driver" = claudeAgent ]; then
    bin=$binary
    [ -n "$bin" ] || bin=claude
    (if [ -n "$home" ]; then export CLAUDE_CONFIG_DIR="$home"; fi; "$bin" -p --no-session-persistence --strict-mcp-config --setting-sources project --dangerously-skip-permissions --effort "$effort" --model "$model" < "$work/prompt.md" > "$work/reply.txt" 2> "$log") || run_status=$?
  else
    panel_agent scenario "$instance" "$model" < "$work/prompt.md" > "$work/reply.txt" 2> "$log" || run_status=$?
  fi

  if [ "$run_status" -eq 130 ]; then cleanup_work; cleanup_self; exit 130; fi
  if [ "$run_status" -eq 0 ]; then
    if [ -s "$manifest" ] || extract_manifest_from_reply; then
      agent_ok=1
      break
    fi
  fi

  eval "$(diagnose_failure "$label" "$run_status")"
  last_kind="$DIAG_KIND"
  last_headline="$DIAG_HEADLINE"
  last_detail="$DIAG_DETAIL"
  printf '%s (%s): %s\n' "$label" "$model" "$DIAG_SHORT" >> "$attempts"

  next_ci=$((ci + 1))
  if [ "$next_ci" -lt "$cand_count" ] && { [ "$DIAG_KIND" = "limit" ] || [ "$DIAG_KIND" = "auth" ]; }; then
    printf '\033[33m! %s indisponível: %s\033[0m\n' "$label" "$DIAG_SHORT"
    ci=$next_ci
    continue
  fi
  break
done

if [ "$agent_ok" != 1 ] || [ ! -s "$manifest" ]; then
  printf '\n\033[2m--- log do agente ---\033[0m\n'
  tail -n 30 "$log" 2>/dev/null || true
  if [ -s "$work/reply.txt" ]; then
    printf '\n\033[2m--- resposta ---\033[0m\n'
    tail -n 20 "$work/reply.txt" 2>/dev/null || true
  fi
  if [ "$ci" -gt 0 ] && [ "$last_kind" = "limit" ]; then
    last_headline="Limite de uso atingido nas contas tentadas"
  fi
  attempts_copy=$(mktemp)
  cp "$attempts" "$attempts_copy" 2>/dev/null || true
  cleanup_work
  emit_err_json "$last_kind" "$last_headline" "$last_detail" "$attempts_copy"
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
  emit_err_json "manifest" "Manifesto inválido retornado pelo agente" "$PARSE_ERR" ""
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
    emit_step "Verificando $LAUNCH_URL…"
    probe_url "$LAUNCH_URL" 10 || printf 'T3_RUN_APP_UP:%s\n' "$LAUNCH_URL"
  fi
  cleanup_self
  exit 0
fi

emit_step "Iniciando servidor do app…"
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
  return String.raw`exec sh -c 'f=$(mktemp); i=0; n=$T3_RUN_APP_SCRIPT_COUNT; [ -n "$n" ] || n=0; while [ "$i" -lt "$n" ]; do eval "printf %s \"\$T3_RUN_APP_SCRIPT_$i\"" >> "$f"; i=$((i + 1)); done; export T3_RUN_APP_SELF="$f"; exec sh "$f"'`;
}

export function buildRunAppTerminalEnv(input: {
  readonly mode: RunAppMode;
  readonly candidates: ReadonlyArray<RunAppModelRuntime>;
  readonly simpleScript: ProjectScript | null;
  readonly simplePath: string | null;
  readonly contextMarkdown: string;
  readonly hasThreadEnvActivity: boolean;
  readonly scenario?: string | undefined;
}): Record<string, string> {
  const candidateEnv: Record<string, string> = {
    T3_RUN_APP_CAND_COUNT: String(input.candidates.length),
  };
  for (let index = 0; index < input.candidates.length; index += 1) {
    const candidate = input.candidates[index]!;
    candidateEnv[`T3_RUN_APP_CAND_${index}_EFFORT`] = candidate.effort;
    candidateEnv[`T3_RUN_APP_CAND_${index}_INSTANCE`] = candidate.instanceId;
    candidateEnv[`T3_RUN_APP_CAND_${index}_DRIVER`] = candidate.driver;
    candidateEnv[`T3_RUN_APP_CAND_${index}_MODEL`] = candidate.model;
    candidateEnv[`T3_RUN_APP_CAND_${index}_HOME`] = candidate.home;
    candidateEnv[`T3_RUN_APP_CAND_${index}_LABEL`] = candidate.label;
    candidateEnv[`T3_RUN_APP_CAND_${index}_BIN`] = candidate.binary;
  }
  return {
    T3_RUN_APP_MODE: input.mode,
    T3_RUN_APP_SIMPLE_NAME: input.simpleScript?.name ?? "",
    T3_RUN_APP_SIMPLE_CMD: input.simpleScript?.command ?? "",
    T3_RUN_APP_SIMPLE_PATH: input.simplePath ?? "",
    T3_RUN_APP_HAS_ENV_ACTIVITY: input.hasThreadEnvActivity ? "1" : "0",
    T3_RUN_APP_SCENARIO: (input.scenario ?? "").trim().slice(0, 1_500),
    ...candidateEnv,
    ...chunkEnvString("T3_RUN_APP_SCRIPT", RUN_APP_SHELL_SCRIPT),
    ...chunkEnvString("T3_RUN_APP_RULES", RUN_APP_AGENT_RULES),
    ...chunkEnvString("T3_RUN_APP_CONTEXT", input.contextMarkdown),
  };
}
