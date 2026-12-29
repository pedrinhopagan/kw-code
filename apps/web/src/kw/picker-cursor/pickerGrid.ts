export type PickerColumn = "account" | "model" | "effort";

const ROWS: Record<PickerColumn, string> = {
  account:
    "[data-model-picker-provider]:not([data-model-picker-provider='favorites']) button:not(:disabled):not([aria-disabled='true'])",
  model: "[role='option']:not([data-disabled])",
  effort: "[data-effort-row]:not(:disabled)",
};

const middle = (row: Element) => {
  const box = row.getBoundingClientRect();
  return box.top + box.height / 2;
};

function rowAt(from: Element, y: number, column: PickerColumn): HTMLElement | null {
  const rows = from.closest("[data-picker-scope]")?.querySelectorAll<HTMLElement>(ROWS[column]);
  let nearest: HTMLElement | null = null;
  for (const row of rows ?? []) {
    if (!nearest || Math.abs(middle(row) - y) < Math.abs(middle(nearest) - y)) nearest = row;
  }
  return nearest;
}

export function pickerRows(root: Element, column: PickerColumn): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(ROWS[column])];
}

export function rowBeside(from: Element, column: PickerColumn): HTMLElement | null {
  return rowAt(from, middle(from), column);
}

function highlightedModel(from: Element): HTMLElement | null {
  return (
    from
      .closest("[data-picker-scope]")
      ?.querySelector<HTMLElement>("[role='option'][data-highlighted]") ?? null
  );
}

export function landOnModelRow(from: HTMLElement): void {
  const row = rowAt(from, middle(from), "model");
  const view = row?.ownerDocument.defaultView as (Window & typeof globalThis) | null | undefined;
  if (!row || !view) return;
  row.dispatchEvent(new view.MouseEvent("mousemove", { bubbles: true, movementX: 1 }));
  row.closest("[data-picker-scope]")?.setAttribute("data-picker-landed", row.id);
}

export function wasOnlyPassingModel(from: Element): boolean {
  const landed = from.closest<HTMLElement>("[data-picker-scope]")?.dataset.pickerLanded;
  return landed !== undefined && landed === highlightedModel(from)?.id;
}

export function accountBesideModel(from: Element): HTMLElement | null {
  const model = highlightedModel(from);
  return model && rowAt(from, middle(model), "account");
}

export function landOnEffortRow(from: HTMLElement, afterModelPick: boolean): void {
  const model = highlightedModel(from);
  const view = from.ownerDocument.defaultView;
  if (!model || !view) return;
  const y = middle(model);
  const land = () => {
    const row = rowAt(from, y, "effort");
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
  };
  if (afterModelPick) view.requestAnimationFrame(land);
  else land();
}
