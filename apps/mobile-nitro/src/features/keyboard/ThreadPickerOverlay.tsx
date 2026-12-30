// #region kw:ctrl-thread-picker
import { useAtomValue } from "@effect/atom-react";
import {
  mobileThreadPickerWindow,
  type ThreadPickerView,
} from "@t3tools/client-runtime/state/thread-list";
import * as Atom from "effect/reactivity/Atom";
import { msg } from "gt-i18n";
import { Text, View } from "nitro-ui-renderer";
import { useMessages } from "../../i18n/messages.ts";
import { activeNavigationRouteAtom } from "../../navigation/rootNavigation.ts";
import { useSafeArea } from "../../ui/safeArea.ts";
import {
  MOBILE_DEFAULT_STORED_LAYOUT,
  resolveSidebarRowLayout,
  withoutSidebarRowItem,
} from "@t3tools/client-runtime/thread-row-layout";
import { threadCardLines } from "../home/ThreadListRow.tsx";
import { useScreenSize } from "../thread/embedWidth.ts";
import { threadListEnvironmentsAtom } from "../../state/threadList.ts";
import { readPreferences } from "../../state/preferences.ts";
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
  const { height } = useScreenSize();
  const environments = useAtomValue(threadListEnvironmentsAtom);
  if (home === (route.name === "Thread")) return null;
  const rowLayout = withoutSidebarRowItem(
    resolveSidebarRowLayout(readPreferences().threadRowLayout, MOBILE_DEFAULT_STORED_LAYOUT),
    "terminals",
  );
  const panel = mobileThreadPickerWindow(
    selection,
    height - top - 32,
    environments.providersByEnvironmentId,
    m,
  );
  return (
    <View
      layout={{
        position: "absolute",
        top: top + 8,
        left: 16,
        right: 16,
        gap: 4,
        height: panel.height,
        padding: 12,
        borderWidth: 1,
      }}
      style={{ background: theme.cardAlt, borderColor: theme.border, cornerRadius: 16 }}
    >
      <Text fontSize={12} fontWeight="medium" color={theme.secondary}>
        {`${m(labels[selection.group.status])} · ${selection.index + 1} / ${selection.group.threads.length}`}
      </Text>
      {panel.groups.map(({ key, title, count, rows }) => (
        <View key={key} layout={{ gap: 4 }}>
          {title && (
            <Text
              fontSize={13}
              fontWeight="medium"
              color={theme.foreground}
              numberOfLines={1}
            >{`${title} · ${count}`}</Text>
          )}
          {rows.map(({ thread, selected, pinned, wokeAt, timeLabel, ...context }) => (
            <View
              key={`${thread.environmentId}:${thread.id}`}
              layout={{ padding: 8 }}
              style={{
                background: selected ? theme.splitSelection : theme.cardAlt,
                cornerRadius: 10,
              }}
            >
              {threadCardLines(
                {
                  thread,
                  pinned,
                  wokeAt,
                  timeLabel,
                  hasQueuedMessages: false,
                  context: {
                    ...context,
                    selected,
                    rowLayout,
                    machine: environments.machineByEnvironmentId.get(thread.environmentId),
                    environmentLabel: null,
                    searchMatch: undefined,
                    searchQuery: "",
                    titleQuery: "",
                  },
                },
                theme,
                m,
              )}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
// #endregion kw:ctrl-thread-picker
