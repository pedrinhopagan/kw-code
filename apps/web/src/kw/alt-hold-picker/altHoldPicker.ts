import { useEffectEvent, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";

import { useOwnerWindow } from "~/lib/ownerWindow";
import { runWithModelPickersClosed } from "~/modelPickerVisibility";

const OPEN_DELAY_MS = 250;
const POPUP = '[data-slot="popover-popup"]';

export type PickerArrow = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight";

interface ComposerHost {
  claims: (target: EventTarget | null) => boolean;
  open: () => void;
  close: () => void;
  focusEditor: () => void;
}

interface PickerHandle {
  navigate: (arrow: PickerArrow) => void;
  pickNumber: (number: number) => void;
  confirm: () => boolean;
}

type HoldState =
  | { kind: "idle" }
  | { kind: "waiting"; timer: number; host: ComposerHost }
  | {
      kind: "open";
      host: ComposerHost;
      returnFocus: HTMLElement | null;
      navigated: boolean;
    };

interface HoldController {
  hosts: Set<ComposerHost>;
  pickers: Set<PickerHandle>;
  isOpen: () => boolean;
}

const controllers = new WeakMap<Window, HoldController>();

export const isArrow = (key: string): key is PickerArrow =>
  key === "ArrowUp" || key === "ArrowDown" || key === "ArrowLeft" || key === "ArrowRight";

function createController(view: Window & typeof globalThis): HoldController {
  const doc = view.document;
  const hosts = new Set<ComposerHost>();
  const pickers = new Set<PickerHandle>();
  let state: HoldState = { kind: "idle" };

  const picker = () => [...pickers].at(-1);
  const focused = () => doc.activeElement as HTMLElement | null;

  const stopWaiting = () => {
    if (state.kind !== "waiting") return;
    view.clearTimeout(state.timer);
    state = { kind: "idle" };
  };

  const close = () => {
    if (state.kind !== "open") return;
    const { host, returnFocus } = state;
    state = { kind: "idle" };
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    else host.focusEditor();
    host.close();
  };

  const confirm = () => {
    if (state.kind !== "open") return;
    if (picker()?.confirm()) view.requestAnimationFrame(close);
    else close();
  };

  const open = (host: ComposerHost) => {
    const active = focused();
    state = {
      kind: "open",
      host,
      returnFocus: active === doc.body ? null : active,
      navigated: false,
    };
    flushSync(host.open);
  };

  const navigate = (arrow: PickerArrow) => {
    if (state.kind !== "open") return;
    state.navigated = true;
    picker()?.navigate(arrow);
  };

  const handBack = (event: KeyboardEvent) => {
    event.stopImmediatePropagation();
    flushSync(close);
    const replay = new view.KeyboardEvent("keydown", {
      key: event.key,
      code: event.code,
      keyCode: event.keyCode,
      ctrlKey: event.ctrlKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      metaKey: event.metaKey,
      bubbles: true,
      cancelable: true,
      composed: true,
      view,
    });
    runWithModelPickersClosed(doc, () => (focused() ?? doc.body).dispatchEvent(replay));
    if (replay.defaultPrevented) event.preventDefault();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!event.isTrusted) return;
    if (state.kind !== "open") {
      const waitingHost = state.kind === "waiting" ? state.host : null;
      stopWaiting();
      if (
        waitingHost &&
        event.key === "ArrowDown" &&
        !event.shiftKey &&
        !event.ctrlKey &&
        !event.metaKey
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        open(waitingHost);
        navigate(event.key);
        return;
      }
      if (
        event.key !== "Alt" ||
        event.repeat ||
        event.shiftKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.isComposing ||
        doc.getSelection()?.isCollapsed === false
      )
        return;
      const host = [...hosts].find((candidate) => candidate.claims(event.target));
      if (host) {
        state = { kind: "waiting", timer: view.setTimeout(open, OPEN_DELAY_MS, host), host };
      }
      return;
    }
    if (event.key === "Alt" || event.key === "Shift") return;
    const arrow = isArrow(event.key) ? event.key : null;
    if (arrow && event.shiftKey) return;
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1];
    if (digit !== undefined && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      state.navigated = true;
      picker()?.pickNumber(Number(digit));
      return;
    }
    if (arrow || event.key === "Escape" || (event.key === "Enter" && state.navigated)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (arrow) navigate(arrow);
      else if (event.key === "Enter") confirm();
      else close();
      return;
    }
    handBack(event);
  };

  view.addEventListener("keydown", onKeyDown, true);
  view.addEventListener(
    "keyup",
    (event) => {
      if (event.key !== "Alt") return;
      stopWaiting();
      if (state.kind === "open") event.preventDefault();
      confirm();
    },
    true,
  );
  view.addEventListener(
    "pointerdown",
    (event) => {
      stopWaiting();
      if (state.kind !== "open") return;
      if (event.target instanceof view.Element && event.target.closest(POPUP)) return;
      const { host } = state;
      state = { kind: "idle" };
      host.close();
    },
    true,
  );
  view.addEventListener("wheel", stopWaiting, { capture: true, passive: true });
  view.addEventListener("blur", () => {
    stopWaiting();
    close();
  });

  return { hosts, pickers, isOpen: () => state.kind === "open" };
}

function controllerFor(view: Window): HoldController {
  const existing = controllers.get(view);
  if (existing) return existing;
  const controller = createController(view as Window & typeof globalThis);
  controllers.set(view, controller);
  return controller;
}

export function useOpenedByAltHold(open: boolean): boolean {
  const view = useOwnerWindow();
  const [opening, setOpening] = useState({ open: false, byAltHold: false });
  if (opening.open === open) return opening.byAltHold;
  const byAltHold = open ? (controllers.get(view)?.isOpen() ?? false) : opening.byAltHold;
  setOpening({ open, byAltHold });
  return byAltHold;
}

export function useAltHoldPicker(host: ComposerHost): void {
  const view = useOwnerWindow();
  const claims = useEffectEvent(host.claims);
  const open = useEffectEvent(host.open);
  const close = useEffectEvent(host.close);
  const focusEditor = useEffectEvent(host.focusEditor);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers this composer with its window's Alt hold listener
  useLayoutEffect(() => {
    const { hosts } = controllerFor(view);
    const registered: ComposerHost = {
      claims: (target) => claims(target),
      open: () => open(),
      close: () => close(),
      focusEditor: () => focusEditor(),
    };
    hosts.add(registered);
    return () => void hosts.delete(registered);
  }, [view]);
}

export function useAltPickerHandle(handle: PickerHandle): void {
  const view = useOwnerWindow();
  const navigate = useEffectEvent(handle.navigate);
  const pickNumber = useEffectEvent(handle.pickNumber);
  const confirm = useEffectEvent(handle.confirm);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the mounted picker with its window's Alt hold listener
  useLayoutEffect(() => {
    const { pickers } = controllerFor(view);
    const registered: PickerHandle = {
      navigate: (arrow) => navigate(arrow),
      pickNumber: (number) => pickNumber(number),
      confirm: () => confirm(),
    };
    pickers.add(registered);
    return () => void pickers.delete(registered);
  }, [view]);
}
