// #region kw:ctrl-thread-picker
import {
  createThreadPicker,
  mobileThreadPickerWindow,
  THREAD_PICKER_KEYS,
  isThreadPickerCommand,
  type ThreadPickerView,
} from "@t3tools/client-runtime/state/thread-list";
import { useWindowDimensions, View } from "react-native";
import { useAtomValue } from "@effect/atom-react";
import { buildHomeProjectScopes } from "@t3tools/client-runtime/state/home-project-scopes";
import { environmentProjects } from "../../state/projects";
import { readMobileProjectGroupingSettings } from "../../state/project-grouping";
import { threadListEnvironmentsAtom } from "../../state/presentation";
import { ThreadListRow } from "../threads/thread-list-items";
import { useThreadRowLayout } from "../threads/thread-row-layout";
import { AppText } from "../../components/ui/AppText";
import { useBarInset } from "../../components/ui/useBarInset";
import { appAtomRegistry } from "../../state/atom-registry";
import { environmentThreadShells } from "../../state/threads";

const noop = () => {};
const noopAsync = async () => false;

function ThreadPickerCard({ selection }: { selection: ThreadPickerView }) {
  const messages = useMessages();
  const top = useBarInset() + 8;
  const { height } = useWindowDimensions();
  const rowLayout = useThreadRowLayout();
  const environments = useAtomValue(threadListEnvironmentsAtom);
  const panel = mobileThreadPickerWindow(
    selection,
    height - top - 24,
    environments.providersByEnvironmentId,
    messages,
  );
  const pickerLabels = {
    idle: msg({ context: "agent status" })`Idle`,
    working: msg({ context: "thread list section" })`Working`,
    snoozed: msg({ context: "thread list section" })`Snoozed`,
    settled: msg({ context: "thread list section" })`Settled`,
  };
  return (
    <View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      className="absolute inset-x-4 z-[101] gap-1 overflow-hidden rounded-2xl border border-border bg-card-alt p-3"
      style={{ top, height: panel.height }}
    >
      <AppText className="px-2 text-xs font-medium text-muted-foreground">
        {messages(pickerLabels[selection.group.status])} · {selection.index + 1} /{" "}
        {selection.group.threads.length}
      </AppText>
      {panel.groups.map(({ key, title, count, rows }) => (
        <View key={key}>
          {title && (
            <AppText className="px-2 py-1 text-xs font-medium" numberOfLines={1}>
              {title} · {count}
            </AppText>
          )}
          {rows.map((row) => (
            <ThreadListRow
              key={`${row.thread.environmentId}:${row.thread.id}`}
              {...row}
              preview
              pane="sidebar"
              variant="card"
              environmentMachine={environments.machineByEnvironmentId.get(row.thread.environmentId)}
              environmentLabel={null}
              rowLayout={rowLayout}
              snoozePresetMinute={undefined}
              resolvedSnoozePresets={undefined}
              onSelectThread={noop}
              onOpenThreadPullRequests={noop}
              onDeleteThread={noop}
              onNewThreadOnBranch={noop}
              onRenameThread={noop}
              onRegenerateThreadTitle={noop}
              onSettleThread={noopAsync}
              onSnoozeThread={noop}
              onUnsnoozeThread={noop}
              onUnsettleThread={noop}
              onArchiveThread={noop}
              onPinThread={noop}
              onUnpinThread={noop}
              onSetThreadAutoSettle={noop}
              settlementSupported={false}
              snoozeSupported={false}
              snoozePresets={undefined}
              pinningSupported={false}
              autoSettleOptOutSupported={false}
              titleRegenerationSupported={false}
              canOperateThread={false}
              triageOnly={false}
              canShareWithGuest={false}
              canMoveThreads={false}
              onSwipeableWillOpen={noop}
              onSwipeableClose={noop}
            />
          ))}
        </View>
      ))}
    </View>
  );
}
// #endregion kw:ctrl-thread-picker
import { StackActions, useNavigation } from "@react-navigation/native";
import { msg, useMessages } from "gt-react-native";
import { Platform } from "react-native";
import { resolveThreadReferenceCopyTarget } from "@t3tools/client-runtime/thread-reference";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PropsWithChildren,
  type ReactNode,
} from "react";

import { copyThreadReference } from "../../lib/copyThreadReference";

import {
  firstWorkspaceDetailOpen,
  workspaceHasColumns,
} from "../layout/workspace/workspace-selection-store";
import { T3KeyboardCommands } from "../../native/T3KeyboardCommands";
import { useQuietThreadShell } from "../../state/entities";
import type { GitActionProgress } from "../../state/use-vcs-action-state";
import { GitActionProgressOverlay } from "../threads/GitActionProgressOverlay";
import { CommandPalette } from "./CommandPalette";
import {
  dispatchHardwareKeyboardCommand,
  getRegisteredHardwareKeyboardCommands,
  parseActiveThreadPath,
  subscribeToHardwareKeyboardCommandRegistrations,
  type HardwareKeyboardCommand,
} from "./hardwareKeyboardCommands";
import { threadJumpHints } from "./threadKeyboardShortcuts";
import { selectWorkspaceDetail } from "../layout/workspace/workspace-detail-selection";

const EMPTY_COPY_FEEDBACK: GitActionProgress = {
  phase: "idle",
  label: null,
  description: null,
};
const COPY_FEEDBACK_DISMISS_MS = 3_000;

const CommandPaletteContext = createContext<ReactNode>(null);

/** Render inside the workspace so palette actions share its navigation and pane state. */
export function HardwareKeyboardCommandOverlay() {
  return use(CommandPaletteContext);
}

export function HardwareKeyboardCommandProvider({
  children,
  pathname,
}: PropsWithChildren<{ readonly pathname: string }>) {
  const navigation = useNavigation();
  const messages = useMessages();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const closePalette = useCallback(() => setPaletteOpen(false), []);
  // #region kw:ctrl-thread-picker
  const [picker] = useState(createThreadPicker);
  const [selection, showSelection] = useState<ThreadPickerView | null>(null);
  const pickerOpen = selection !== null;
  // #endregion kw:ctrl-thread-picker
  const activeThreadRef = useMemo(() => parseActiveThreadPath(pathname), [pathname]);
  // Quiet, so a streaming thread does not rebuild the copy target, `onCommand` and the palette.
  const activeThread = useQuietThreadShell(activeThreadRef);
  const copyTarget = useMemo(
    () =>
      activeThreadRef === null
        ? null
        : resolveThreadReferenceCopyTarget(
            {
              threadRef: activeThreadRef,
              title: activeThread?.title ?? "",
              pullRequests: activeThread?.pullRequests,
              linkedPullRequestUrl:
                (activeThread?.linkedPullRequest ?? activeThread?.branchPullRequest)?.url ?? null,
            },
            messages,
          ),
    [activeThread, activeThreadRef, messages],
  );
  const [copyFeedback, setCopyFeedback] = useState<GitActionProgress>(EMPTY_COPY_FEEDBACK);
  const copyRequestIdRef = useRef(0);
  const copyFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dismissCopyFeedback = useCallback(() => {
    if (copyFeedbackTimerRef.current !== null) {
      clearTimeout(copyFeedbackTimerRef.current);
      copyFeedbackTimerRef.current = null;
    }
    setCopyFeedback(EMPTY_COPY_FEEDBACK);
  }, []);
  const showCopyFeedback = useCallback((feedback: GitActionProgress) => {
    if (copyFeedbackTimerRef.current !== null) {
      clearTimeout(copyFeedbackTimerRef.current);
    }
    setCopyFeedback(feedback);
    copyFeedbackTimerRef.current = setTimeout(() => {
      copyFeedbackTimerRef.current = null;
      setCopyFeedback(EMPTY_COPY_FEEDBACK);
    }, COPY_FEEDBACK_DISMISS_MS);
  }, []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the copy feedback timer on unmount
  useEffect(
    () => () => {
      // #region kw:ctrl-thread-picker
      picker.cancel();
      // #endregion kw:ctrl-thread-picker
      if (copyFeedbackTimerRef.current !== null) {
        clearTimeout(copyFeedbackTimerRef.current);
      }
    },
    // #region kw:ctrl-thread-picker
    [picker],
    // #endregion kw:ctrl-thread-picker
  );
  const registeredCommands = useSyncExternalStore(
    subscribeToHardwareKeyboardCommandRegistrations,
    getRegisteredHardwareKeyboardCommands,
    getRegisteredHardwareKeyboardCommands,
  );
  const enabledCommands = useMemo(() => {
    const commands = new Set<HardwareKeyboardCommand>(registeredCommands);
    commands.add("newTask");
    commands.add("commandPalette");
    if (pathname !== "/" && !pathname.startsWith("/threads/")) {
      for (const command of commands) {
        if (command.startsWith("thread.jump.")) commands.delete(command);
      }
    }
    // #region kw:ctrl-thread-picker
    if (
      !paletteOpen &&
      (pathname === "/" || (pathname.startsWith("/threads/") && pathname.split("/").length === 4))
    ) {
      commands.add("pickerHold");
      if (pickerOpen) {
        for (const key of THREAD_PICKER_KEYS) commands.add(key);
      }
    }
    // #endregion kw:ctrl-thread-picker
    if (pathname !== "/" || navigation.canGoBack()) commands.add("back");
    if (activeThreadRef !== null) {
      commands.add("files");
      commands.add("agents");
      commands.add("terminal");
      commands.add("review");
      if (pathname.split("/")[4] !== "terminal") commands.add("copyThreadReference");
    }
    return [...commands];
    // #region kw:ctrl-thread-picker
  }, [activeThreadRef, pathname, registeredCommands, navigation, paletteOpen, pickerOpen]);
  // #endregion kw:ctrl-thread-picker

  const onCommand = useCallback(
    (command: HardwareKeyboardCommand) => {
      // #region kw:ctrl-thread-picker
      if (isThreadPickerCommand(command)) {
        const ref = picker.handleMobile(
          command,
          activeThread,
          () => appAtomRegistry.get(environmentThreadShells.liveNavigationThreadShellsAtom),
          () =>
            buildHomeProjectScopes(
              {
                projects: appAtomRegistry.get(environmentProjects.projectsAtom),
                environmentId: null,
                projectGroupingMode: readMobileProjectGroupingSettings().sidebarProjectGroupingMode,
              },
              messages,
            ),
          new Date().toISOString(),
          showSelection,
        );
        if (ref) navigation.dispatch(selectWorkspaceDetail({ name: "Thread", params: ref }));
        return;
      }
      // #endregion kw:ctrl-thread-picker
      if (command === "threadJumpHold" || command === "threadJumpRelease") {
        threadJumpHints.setModifierHeld(command === "threadJumpHold");
        return;
      }
      if (command === "commandPalette") {
        setPaletteOpen(true);
        return;
      }
      if (dispatchHardwareKeyboardCommand(command)) return;

      if (command === "copyThreadReference") {
        if (copyTarget === null) return;
        const requestId = ++copyRequestIdRef.current;
        void copyThreadReference(copyTarget).then((didCopy) => {
          if (requestId !== copyRequestIdRef.current) return;
          showCopyFeedback(
            didCopy
              ? {
                  phase: "success",
                  label: copyTarget.successTitle,
                  description: copyTarget.description,
                }
              : {
                  phase: "error",
                  label: copyTarget.failureTitle,
                  description: messages(msg("Try again.")),
                },
          );
        });
        return;
      }

      if (command === "newTask") {
        navigation.dispatch(selectWorkspaceDetail({ name: "Thread", params: { draft: {} } }));
        return;
      }
      if (command === "back") {
        // Beside a visible list, the first detail page has nothing to go back to.
        if (Platform.OS === "ios" && workspaceHasColumns() && firstWorkspaceDetailOpen(navigation))
          return;
        if (navigation.canGoBack()) {
          navigation.goBack();
        } else {
          navigation.dispatch(StackActions.replace("Home"));
        }
        return;
      }

      const thread = parseActiveThreadPath(pathname);
      if (!thread) return;
      if (command === "files" && !/\/files(?:\/|$)/.test(pathname)) {
        navigation.navigate("ThreadFiles", thread);
      }
      if (command === "agents") {
        navigation.navigate("ThreadAgents", thread);
      }
      if (command === "terminal" && !/\/terminal(?:\/|$)/.test(pathname)) {
        navigation.navigate("ThreadTerminal", thread);
      }
      if (command === "review" && !/\/review(?:\/|$)/.test(pathname)) {
        navigation.navigate("ThreadReview", thread);
      }
    },
    // #region kw:ctrl-thread-picker
    [messages, copyTarget, navigation, pathname, showCopyFeedback, picker, activeThread],
    // #endregion kw:ctrl-thread-picker
  );

  const palette = useMemo(
    () =>
      paletteOpen ? (
        <CommandPalette pathname={pathname} onClose={closePalette} onCommand={onCommand} />
      ) : null,
    [closePalette, onCommand, paletteOpen, pathname],
  );

  return (
    <CommandPaletteContext value={palette}>
      <T3KeyboardCommands enabledCommands={enabledCommands} onCommand={onCommand}>
        {children}
      </T3KeyboardCommands>
      <GitActionProgressOverlay progress={copyFeedback} onDismiss={dismissCopyFeedback} />
      {/* #region kw:ctrl-thread-picker */}
      {selection && <ThreadPickerCard selection={selection} />}
      {/* #endregion kw:ctrl-thread-picker */}
    </CommandPaletteContext>
  );
}
