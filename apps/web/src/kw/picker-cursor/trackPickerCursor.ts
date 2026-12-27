type Column = "account" | "model" | "effort";

const SLIDE_MS = 240;
const COLUMN_ROOTS: ReadonlyArray<readonly [Column, string]> = [
  ["account", "[data-model-picker-sidebar]"],
  ["model", "[data-model-picker-content]"],
  ["effort", "[data-model-picker-effort]"],
];
const WATCHED_ATTRIBUTES = [
  "aria-checked",
  "aria-pressed",
  "data-highlighted",
  "data-picker-keyboard",
  "data-selected",
  "style",
];

function columnOf(element: Element | null): Column | null {
  return COLUMN_ROOTS.find(([, root]) => element?.closest(root))?.[0] ?? null;
}

function chosenIn(scope: HTMLElement, column: Column): HTMLElement | null {
  if (column === "account")
    return scope.querySelector('[data-model-picker-provider] button[aria-pressed="true"]');
  if (column === "effort") return scope.querySelector('[data-effort-level][aria-checked="true"]');
  return (
    scope.querySelector<HTMLElement>('[role="option"][data-selected]') ??
    scope.querySelector<HTMLElement>('[role="option"][data-highlighted]')
  );
}

function focusedIn(scope: HTMLElement, column: Column, active: Element | null): HTMLElement | null {
  if (column === "account") return active?.closest("button") ?? null;
  if (column === "effort") {
    const row = active?.closest<HTMLElement>("[data-effort-row]");
    return row?.closest("label") ?? row ?? null;
  }
  return (
    active?.closest<HTMLElement>('[role="option"]') ??
    scope.querySelector<HTMLElement>('[role="option"][data-highlighted]')
  );
}

function visibleBox(target: HTMLElement, scope: HTMLElement) {
  const box = target.getBoundingClientRect();
  let top = box.top;
  let bottom = box.bottom;
  for (let parent = target.parentElement; parent && parent !== scope;) {
    if (parent.scrollHeight > parent.clientHeight && parent.clientHeight > 0) {
      const { overflowY } = getComputedStyle(parent);
      if (overflowY === "auto" || overflowY === "scroll") {
        const clip = parent.getBoundingClientRect();
        top = Math.max(top, clip.top);
        bottom = Math.min(bottom, clip.bottom);
        break;
      }
    }
    parent = parent.parentElement;
  }
  return bottom - top < 4 ? null : { left: box.left, top, width: box.width, height: bottom - top };
}

export function trackPickerCursor(scope: HTMLElement, cursor: HTMLElement): () => void {
  const doc = scope.ownerDocument;
  const view = doc.defaultView as (Window & typeof globalThis) | null;
  if (!view) return () => {};
  const popup = scope.closest<HTMLElement>('[data-slot="popover-popup"]') ?? scope;
  let clicked: Column | null = null;
  let last: Column | null = null;
  let shownOn: HTMLElement | string | null = null;
  let movedAt = 0;
  let frame = 0;

  const findTarget = () => {
    const active = doc.activeElement;
    const focused = columnOf(active);
    if (scope.dataset.pickerKeyboard !== undefined) {
      last = focused;
      return focused && focusedIn(scope, focused, active);
    }
    last = clicked ?? focused ?? last ?? (active === popup ? "model" : null);
    return last && chosenIn(scope, last);
  };

  const place = () => {
    frame = 0;
    const target = findTarget();
    const box = target && visibleBox(target, scope);
    if (!target || !box) {
      cursor.style.opacity = "0";
      shownOn = null;
      return;
    }
    const now = view.performance.now();
    const key = target.id || target;
    if (shownOn !== null && shownOn !== key) movedAt = now;
    cursor.toggleAttribute("data-still", now - movedAt > SLIDE_MS);
    shownOn = key;
    const origin = scope.getBoundingClientRect();
    const scale = origin.width / scope.offsetWidth || 1;
    cursor.style.translate = `${(box.left - origin.left) / scale}px ${(box.top - origin.top) / scale}px`;
    cursor.style.width = `${box.width / scale}px`;
    cursor.style.height = `${box.height / scale}px`;
    cursor.style.borderRadius = view.getComputedStyle(target).borderRadius;
    cursor.style.opacity = "1";
  };

  const schedule = () => {
    if (frame === 0) frame = view.requestAnimationFrame(place);
  };
  const onPointerDown = (event: PointerEvent) => {
    clicked = columnOf(event.target as Element);
    delete scope.dataset.pickerLanded;
    delete scope.dataset.pickerKeyboard;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (!scope.contains(event.target as Node)) return;
    if (["Alt", "Control", "Meta", "Shift"].includes(event.key)) return;
    scope.dataset.pickerKeyboard = "";
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") delete scope.dataset.pickerLanded;
  };

  const mutations = new view.MutationObserver((records) => {
    if (records.some((record) => record.target !== cursor)) schedule();
  });
  mutations.observe(scope, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: WATCHED_ATTRIBUTES,
  });
  const resizes = new view.ResizeObserver(schedule);
  resizes.observe(scope);
  scope.addEventListener("pointerdown", onPointerDown, true);
  view.addEventListener("keydown", onKeyDown, true);
  scope.addEventListener("scroll", schedule, { capture: true, passive: true });
  popup.addEventListener("focusin", schedule);
  schedule();

  return () => {
    view.cancelAnimationFrame(frame);
    mutations.disconnect();
    resizes.disconnect();
    scope.removeEventListener("pointerdown", onPointerDown, true);
    view.removeEventListener("keydown", onKeyDown, true);
    scope.removeEventListener("scroll", schedule, true);
    popup.removeEventListener("focusin", schedule);
  };
}
