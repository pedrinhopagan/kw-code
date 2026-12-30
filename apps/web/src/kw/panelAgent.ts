export const PANEL_AGENT = String.raw`panel_agent() {
  if [ -z "$T3_PANEL_NODE" ]; then
    printf '%s\n' 'Reinicie o servidor atualizado do T3 Code para usar este provedor.' >&2
    return 1
  fi
  set -- thread panel "$T3CODE_THREAD_ID" "$@"
  if [ -n "$selected_effort" ]; then set -- "$@" --option "$selected_effort"; fi
  if [ -n "$T3_PANEL_BASE" ]; then
    set -- "$@" --base-dir "$T3_PANEL_BASE"
  elif [ -n "$T3_PANEL_DEV_URL" ]; then
    set -- "$@" --dev-url "$T3_PANEL_DEV_URL"
  fi
  if [ -n "$T3_PANEL_ENTRY" ]; then set -- "$T3_PANEL_ENTRY" "$@"; fi
  ELECTRON_RUN_AS_NODE=1 "$T3_PANEL_NODE" "$@"
}`;
