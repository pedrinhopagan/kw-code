import { useEffectEvent, useLayoutEffect } from "react";
import { flushSync } from "react-dom";

import { useOwnerWindow } from "~/lib/ownerWindow";
import { runWithModelPickersClosed } from "~/modelPickerVisibility";

export const OPEN_DELAY_MS = 250;
const POPUP = '[data-slot="popover-popup"]';
const EFFORT_COLUMN = "[data-model-picker-effort]";
const MODEL_COLUMN = "[data-model-picker-content]";
const ACCOUNT_RAIL = "[data-model-picker-sidebar]";

interface ComposerHost {
  claims: (target: EventTarget | null) => boolean;
  open: () => void;
  close: () => void;
  focusEditor: () => void;
}

interface PickerHandle {
  previewAccount: (accountId: string) => void;
  highlightAccountModel: () => void;
  pickAccountModel: () => void;
  pickHighlightedModel: () => void;
}

type HoldState =
  | { kind: "idle" }
  | { kind: "waiting"; timer: number; host: ComposerHost }
  | {
      kind: "open";
      host: ComposerHost;
      returnFocus: HTMLElement | null;
      navigated: boolean;
      unconfirmed: "account" | "model" | null;
    };

interface HoldController {
  hosts: Set<ComposerHost>;
  pickers: Set<PickerHandle>;
  isOpen: () => boolean;
}

const controllers = new WeakMap<Window, HoldController>();

function effortRow(root: ParentNode): HTMLElement | null {
  const column = root.querySelector(EFFORT_COLUMN);
  return (
    column?.querySelector<HTMLElement>('[data-effort-level][aria-checked="true"]:not(:disabled)') ??
    column?.querySelector<HTMLElement>("[data-effort-row]:not(:disabled)") ??
    null
  );
}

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
    const { unconfirmed } = state;
    if (unconfirmed === null) return close();
    if (unconfirmed === "account") picker()?.pickAccountModel();
    else picker()?.pickHighlightedModel();
    state.unconfirmed = null;
    view.requestAnimationFrame(close);
  };

  const open = (host: ComposerHost) => {
    const active = focused();
    state = {
      kind: "open",
      host,
      returnFocus: active === doc.body ? null : active,
      navigated: false,
      unconfirmed: null,
    };
    flushSync(host.open);
  };

  const replayArrow = (target: HTMLElement, key: string) => {
    flushSync(() => {
      target.dispatchEvent(
        new view.KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true }),
      );
    });
  };

  const navigate = (key: string) => {
    if (state.kind !== "open") return;
    state.navigated = true;
    let from = focused();
    if (!from?.closest(`${EFFORT_COLUMN},${MODEL_COLUMN},[data-model-picker-option-menu]`)) {
      const popup = doc.querySelector(MODEL_COLUMN)?.closest(POPUP);
      from = popup ? effortRow(popup) : null;
      from?.focus({ preventScroll: true });
    }
    if (!from) return;
    from.closest("[data-picker-scope]")?.setAttribute("data-picker-keyboard", "");
    const vertical = key === "ArrowUp" || key === "ArrowDown";

    if (from.closest(EFFORT_COLUMN)) {
      replayArrow(from, key);
      const to = focused();
      if (vertical && to !== from && to?.dataset.effortLevel !== undefined) to.click();
      return;
    }
    const rail = from.closest(ACCOUNT_RAIL);
    if (rail && vertical) {
      const accounts = [
        ...rail.querySelectorAll<HTMLElement>(
          "[data-model-picker-provider] button:not(:disabled):not([aria-disabled='true'])",
        ),
      ];
      const next = accounts[accounts.indexOf(from) + (key === "ArrowDown" ? 1 : -1)];
      const accountId = next?.closest<HTMLElement>("[data-model-picker-provider]")?.dataset
        .modelPickerProvider;
      if (!next || accountId === undefined) return;
      next.focus();
      flushSync(() => picker()?.previewAccount(accountId));
      state.unconfirmed = accountId === "favorites" ? null : "account";
      return;
    }
    if (rail) {
      replayArrow(from, key);
      if (key === "ArrowRight" && state.unconfirmed === "account") {
        picker()?.highlightAccountModel();
        state.unconfirmed = "model";
      }
      return;
    }
    if (from.closest(MODEL_COLUMN)) {
      if (vertical) state.unconfirmed = "model";
      else if (key === "ArrowRight" && state.unconfirmed === null) {
        const popup = from.closest(POPUP);
        if (popup) effortRow(popup)?.focus({ preventScroll: true });
        return;
      } else state.unconfirmed = null;
    }
    replayArrow(from, key);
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
        (event.key === "ArrowUp" || event.key === "ArrowDown") &&
        !event.shiftKey &&
        !event.altKey &&
        !event.metaKey
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        open(waitingHost);
        navigate(event.key);
        return;
      }
      if (
        event.key !== "Control" ||
        event.repeat ||
        event.shiftKey ||
        event.altKey ||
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
    if (event.key === "Control" || event.key === "Shift") return;
    const arrow = event.key.startsWith("Arrow");
    if (arrow && event.shiftKey) return;
    if (/^[1-9]$/.test(event.key)) {
      state.navigated = true;
      state.unconfirmed = null;
      return;
    }
    if (arrow || event.key === "Escape" || (event.key === "Enter" && state.navigated)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (arrow) navigate(event.key);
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
      if (event.key !== "Control") return;
      stopWaiting();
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

export function ctrlHoldInitialFocus(popup: HTMLElement | null): HTMLElement | null {
  const view = popup?.ownerDocument.defaultView;
  return popup && view && controllers.get(view)?.isOpen() ? effortRow(popup) : null;
}

export function highlightModelRow(content: HTMLElement | null, index: number): void {
  const row = content?.querySelector<HTMLElement>(`[role="option"][id$="-${index}"]`);
  const view = row?.ownerDocument.defaultView as (Window & typeof globalThis) | null | undefined;
  if (!row || !view) return;
  row.dispatchEvent(new view.MouseEvent("mousemove", { bubbles: true, movementX: 1 }));
}

export function useCtrlHoldPicker(host: ComposerHost): void {
  const view = useOwnerWindow();
  const claims = useEffectEvent(host.claims);
  const open = useEffectEvent(host.open);
  const close = useEffectEvent(host.close);
  const focusEditor = useEffectEvent(host.focusEditor);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers this composer with its window's Ctrl hold listener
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

export function useCtrlHoldPickerHandle(handle: PickerHandle): void {
  const view = useOwnerWindow();
  const previewAccount = useEffectEvent(handle.previewAccount);
  const highlightAccountModel = useEffectEvent(handle.highlightAccountModel);
  const pickAccountModel = useEffectEvent(handle.pickAccountModel);
  const pickHighlightedModel = useEffectEvent(handle.pickHighlightedModel);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the mounted picker with its window's Ctrl hold listener
  useLayoutEffect(() => {
    const { pickers } = controllerFor(view);
    const registered: PickerHandle = {
      previewAccount: (accountId) => previewAccount(accountId),
      highlightAccountModel: () => highlightAccountModel(),
      pickAccountModel: () => pickAccountModel(),
      pickHighlightedModel: () => pickHighlightedModel(),
    };
    pickers.add(registered);
    return () => void pickers.delete(registered);
  }, [view]);
}
