// #region kw:ctrl-thread-picker
import {
  settleThread,
  confirmDeleteThread,
  pinThread,
  unpinThread,
  unsnoozeThread,
  chooseCustomSnooze,
  snoozeThread,
} from "../home/threadListActions.ts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  createThreadPicker,
  threadPickerAtom,
  threadPickerReadyAtom,
  isThreadPickerCommand,
  THREAD_PICKER_KEYS,
} from "@t3tools/client-runtime/state/thread-list";
import { useState } from "react";
import { openAppLink } from "../../navigation/rootNavigation.ts";
import { appAtomRegistry } from "../../state/registry.ts";
// #endregion kw:ctrl-thread-picker
import { useAtomValue } from "@effect/atom-react";
import { resolveThreadReferenceCopyTarget } from "@t3tools/client-runtime/thread-reference";
import * as Atom from "effect/reactivity/Atom";
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";

import { useMessages } from "../../i18n/messages.ts";
import {
  activeNavigationRouteAtom,
  canGoBackInActiveStack,
  canToggleActiveInspector,
  canToggleActiveSidebar,
  goBackInActiveStack,
  openNewChatWithDraft,
  openTabDetail,
  toggleActiveInspector,
  toggleActiveSidebar,
} from "../../navigation/rootNavigation.ts";
import { subscribeTabSplitLayout } from "../../navigation/splitView.ts";
import { beginNewChat } from "../../state/newChat.ts";
import { environmentThreadShells } from "../../state/threads.ts";
import { copyText, hideToast, setHardwareKeyboardCommands, showToast } from "../../ui/uikit.ts";
import {
  commandPaletteOpenAtom,
  handleCommandPaletteKey,
  openCommandPalette,
  PALETTE_HARDWARE_COMMANDS,
  registerCommandPaletteCommandRunner,
} from "./CommandPalette.tsx";
import {
  dispatchHardwareKeyboardCommand,
  getHardwareKeyboardCommandRegistrationVersion,
  getRegisteredHardwareKeyboardCommands,
  subscribeToHardwareKeyboardCommandRegistrations,
  threadJumpHints,
  type HardwareKeyboardCommand,
} from "./hardwareKeyboardCommands.ts";

const NO_THREAD = Atom.make(null);

// #region kw:ctrl-thread-picker
const threadActions = {
  settleThread,
  confirmDeleteThread,
  pinThread,
  unpinThread,
  unsnoozeThread,
  async requestSnooze(thread: EnvironmentThreadShell) {
    const until = await chooseCustomSnooze();
    if (until) await snoozeThread(thread, until);
  },
};
// #endregion kw:ctrl-thread-picker

/**
 * Mirrors apps/mobile's HardwareKeyboardCommandProvider:
 * synchronizes enabled global hardware shortcuts with native iOS/Android key capture, opens the
 * Command Palette on Cmd+K / Ctrl+K, and dispatches global & screen-level keyboard shortcuts.
 */
export function HardwareKeyboardCommandProvider() {
  const m = useMessages();
  const paletteOpen = useAtomValue(commandPaletteOpenAtom);
  const activeRoute = useAtomValue(activeNavigationRouteAtom);
  const activeThreadRef = activeRoute.threadRef;
  // #region kw:ctrl-thread-picker
  const [picker] = useState(createThreadPicker);
  // #endregion kw:ctrl-thread-picker
  const activeThread = useAtomValue(
    activeThreadRef ? environmentThreadShells.threadShellAtom(activeThreadRef) : NO_THREAD,
  );
  const registrationVersion = useSyncExternalStore(
    subscribeToHardwareKeyboardCommandRegistrations,
    getHardwareKeyboardCommandRegistrationVersion,
    getHardwareKeyboardCommandRegistrationVersion,
  );
  const splitControlsKey = useSyncExternalStore(
    subscribeTabSplitLayout,
    () => `${canToggleActiveSidebar() ? 1 : 0}:${canToggleActiveInspector() ? 1 : 0}`,
    () => "0:0",
  );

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
            m,
          ),
    [activeThread, activeThreadRef, m],
  );

  const enabledCommands = useMemo((): ReadonlyArray<HardwareKeyboardCommand> => {
    if (paletteOpen) return PALETTE_HARDWARE_COMMANDS;
    const commands = new Set<HardwareKeyboardCommand>(getRegisteredHardwareKeyboardCommands());
    commands.add("commandPalette");
    commands.add("newTask");
    if (
      activeRoute.name !== "Chats" &&
      activeRoute.name !== "OverflowChats" &&
      activeRoute.name !== "Thread"
    ) {
      for (const cmd of commands) {
        if (cmd.startsWith("thread.jump.")) commands.delete(cmd);
      }
      // #region kw:ctrl-thread-picker
    } else {
      for (const key of THREAD_PICKER_KEYS) commands.add(key);
      // #endregion kw:ctrl-thread-picker
    }
    if (canGoBackInActiveStack()) commands.add("back");
    if (canToggleActiveSidebar()) commands.add("toggleSidebar");
    if (canToggleActiveInspector()) commands.add("toggleInspector");
    if (activeThreadRef !== null) {
      commands.add("agents");
      commands.add("files");
      commands.add("terminal");
      commands.add("review");
      if (activeRoute.name !== "ThreadTerminal") commands.add("copyThreadReference");
    }
    return [...commands];
    // oxlint-disable-next-line react/memo-dependencies -- registrationVersion and splitControlsKey invalidate external command/split snapshots.
  }, [activeRoute.name, activeThreadRef, paletteOpen, registrationVersion, splitControlsKey]);

  const onCommand = useCallback(
    (command: HardwareKeyboardCommand) => {
      // #region kw:ctrl-thread-picker
      if (isThreadPickerCommand(command)) {
        if (command === "pickerReady" || command === "pickerCancel") {
          appAtomRegistry.set(threadPickerReadyAtom, command === "pickerReady");
          if (command === "pickerReady" || !picker.isOpen()) return;
        }
        const ref = picker.handleMobile(
          command,
          activeThread,
          () => appAtomRegistry.get(environmentThreadShells.liveNavigationThreadShellsAtom),
          (row) => appAtomRegistry.set(threadPickerAtom, row),
          threadActions,
        );
        if (ref) openAppLink({ kind: "thread", ...ref });
        return;
      }
      // #endregion kw:ctrl-thread-picker
      if (command === "threadJumpHold" || command === "threadJumpRelease") {
        threadJumpHints.setModifierHeld(command === "threadJumpHold");
        return;
      }
      if (handleCommandPaletteKey(command)) return;
      if (command === "commandPalette") {
        openCommandPalette();
        return;
      }
      if (dispatchHardwareKeyboardCommand(command)) return;

      if (command === "copyThreadReference") {
        if (copyTarget === null) return;
        copyText(copyTarget.value);
        showToast({
          message: copyTarget.successTitle,
          actionTitle: "",
          onAction: () => {},
          onDismiss: () => {},
        });
        setTimeout(() => hideToast(), 2_500);
        return;
      }

      if (command === "newTask") {
        beginNewChat();
        openNewChatWithDraft();
        return;
      }

      if (command === "back") {
        goBackInActiveStack();
        return;
      }

      if (command === "toggleSidebar") {
        toggleActiveSidebar();
        return;
      }

      if (command === "toggleInspector") {
        toggleActiveInspector();
        return;
      }

      if (activeThreadRef === null) return;
      if (command === "agents" && activeRoute.name !== "ThreadAgents") {
        openTabDetail("Chats", "ThreadAgents", activeThreadRef);
      } else if (command === "files" && activeRoute.name !== "ThreadFiles") {
        openTabDetail("Chats", "ThreadFiles", activeThreadRef);
      } else if (command === "terminal" && activeRoute.name !== "ThreadTerminal") {
        openTabDetail("Chats", "ThreadTerminal", activeThreadRef);
      } else if (command === "review" && activeRoute.name !== "ThreadReview") {
        openTabDetail("Chats", "ThreadReview", activeThreadRef);
      }
    },
    // #region kw:ctrl-thread-picker
    [activeRoute.name, activeThreadRef, copyTarget, picker, activeThread],
    // #endregion kw:ctrl-thread-picker
  );

  useEffect(() => {
    registerCommandPaletteCommandRunner(onCommand);
    return () => registerCommandPaletteCommandRunner(null);
  }, [onCommand]);

  // #region kw:ctrl-thread-picker
  useEffect(() => {
    setHardwareKeyboardCommands(enabledCommands, (raw) => {
      onCommand(raw as HardwareKeyboardCommand);
    });
  }, [enabledCommands, onCommand]);

  useEffect(
    () => () => {
      picker.cancel();
      appAtomRegistry.set(threadPickerReadyAtom, false);
      appAtomRegistry.set(threadPickerAtom, null);
      setHardwareKeyboardCommands([], undefined);
    },
    [picker],
  );
  // #endregion kw:ctrl-thread-picker

  return null;
}
