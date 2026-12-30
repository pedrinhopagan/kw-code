import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { createPage, type Page, type PageHost, type PageSource } from "./page";

const MAX_PARKED_PAGES = 8;

type MovableParent = Element & { moveBefore?: (node: Node, child: Node | null) => void };

const parked = new Map<string, Page>();
const shown = new Set<Page>();
let lot: MovableParent | undefined;

export function pageId(scope: string, threadRef: ScopedThreadRef | undefined, sandbox: string) {
  return JSON.stringify([scope, threadRef?.environmentId, threadRef?.threadId, sandbox]);
}

export function parkedPage(
  scope: string,
  threadRef: ScopedThreadRef | undefined,
  revision: string,
) {
  for (const page of parked.values()) {
    if (
      page.revision === revision &&
      page.id === pageId(scope, threadRef, page.frame.getAttribute("sandbox") ?? "")
    )
      return page;
  }
}

function drop(page: Page) {
  parked.delete(page.id);
  page.destroy();
}

function parkingLot() {
  if (lot?.isConnected) return lot;
  const element = document.createElement("div");
  element.inert = true;
  element.ariaHidden = "true";
  element.dataset.parkedPages = "";
  element.style.cssText =
    "position:fixed;top:0;left:-300vw;width:100vw;height:100vh;visibility:hidden;pointer-events:none;contain:strict";
  document.body.append(element);
  lot = element;
  return element;
}

function dropStaleCopies(writer: { readonly id: string; readonly scope: string }) {
  for (const page of parked.values()) {
    if (page.scope === writer.scope && page.id !== writer.id) drop(page);
  }
}

export function showPage(
  source: PageSource,
  slot: MovableParent,
  host: PageHost,
  dress: (frame: HTMLIFrameElement) => void,
) {
  const kept = parked.get(source.id);
  if (kept) {
    if (
      source.revision !== undefined &&
      kept.revision === source.revision &&
      kept.frame.isConnected &&
      kept.frame.ownerDocument === slot.ownerDocument &&
      slot.moveBefore
    ) {
      parked.delete(kept.id);
      slot.moveBefore(kept.frame, null);
      dress(kept.frame);
      shown.add(kept);
      return kept;
    }
    drop(kept);
  }
  const page = createPage(source, slot.ownerDocument, host, dropStaleCopies);
  dress(page.frame);
  slot.append(page.frame);
  shown.add(page);
  return page;
}

export function hidePage(page: Page) {
  shown.delete(page);
  const { frame } = page;
  const target = frame.isConnected && frame.ownerDocument === document ? parkingLot() : undefined;
  const replaced = Array.from(shown).some(({ id }) => id === page.id);
  if (!target?.moveBefore || !page.canPark() || replaced) return page.destroy();
  const { offsetWidth, offsetHeight } = frame;
  page.park();
  frame.className = "";
  frame.style.cssText = `position:absolute;border:0;width:${offsetWidth}px;height:${offsetHeight}px`;
  target.moveBefore(frame, null);
  const previous = parked.get(page.id);
  if (previous) drop(previous);
  parked.set(page.id, page);
  const oldest = parked.values().next().value;
  if (parked.size > MAX_PARKED_PAGES && oldest) drop(oldest);
}
