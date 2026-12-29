// #region kw:ctrl-thread-picker
import { useAtomValue } from "@effect/atom-react";
import type { ThreadPickerView } from "@t3tools/client-runtime/state/thread-list";
import * as Atom from "effect/reactivity/Atom";
import { msg } from "gt-i18n";
import { Text, View } from "nitro-ui-renderer";
import { useMessages } from "../../i18n/messages.ts";
import { activeNavigationRouteAtom } from "../../navigation/rootNavigation.ts";
import { useSafeArea } from "../../ui/safeArea.ts";
import { useTheme } from "../../ui/theme.ts";

export const threadPickerAtom = Atom.make<ThreadPickerView | null>(null);
const labels = {
  idle: msg({ context: "agent status" })`Idle`,
  working: msg({ context: "thread list section" })`Working`,
  snoozed: msg({ context: "thread list section" })`Snoozed`,
  settled: msg({ context: "thread list section" })`Settled`,
};

export function ThreadPickerOverlay(props: { home?: boolean }) {
  const selection = useAtomValue(threadPickerAtom);
  return selection ? <ThreadPickerCard selection={selection} home={!!props.home} /> : null;
}

function ThreadPickerCard({ selection, home }: { selection: ThreadPickerView; home: boolean }) {
  const m = useMessages();
  const theme = useTheme();
  const { top } = useSafeArea("top");
  const route = useAtomValue(activeNavigationRouteAtom);
  if (home === (route.name === "Thread")) return null;
  return (
    <View
      layout={{
        position: "absolute",
        top: top + 8,
        left: 16,
        right: 16,
        gap: 4,
        padding: 16,
        borderWidth: 1,
      }}
      style={{ background: theme.cardAlt, borderColor: theme.border, cornerRadius: 16 }}
    >
      <Text fontSize={12} fontWeight="medium" color={theme.secondary}>
        {`${m(labels[selection.group.status])} · ${selection.index + 1} / ${selection.group.threads.length}`}
      </Text>
      <Text fontSize={16} fontWeight="semibold" color={theme.foreground} numberOfLines={2}>
        {selection.thread.title}
      </Text>
    </View>
  );
}
// #endregion kw:ctrl-thread-picker
