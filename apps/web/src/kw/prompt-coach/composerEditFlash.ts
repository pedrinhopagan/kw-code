import {
  flatToPm,
  markdownToFlat,
  serializeEditorDoc,
  serializedMarkdownOffset,
} from "@t3tools/client-runtime/composer-editor/rich-text-doc";
import { Extension, type Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

const FLASH_DURATION_MS = 1600;

type FlashMeta = { from: number; to: number; id: number } | null;

type FlashPluginState = {
  decorations: DecorationSet;
  id: number;
};

const CoachEditFlashPluginKey = new PluginKey<FlashPluginState>("kw-prompt-coach-edit-flash");

let nextFlashId = 1;

export const ComposerCoachEditFlashExtension = Extension.create({
  name: "kw-prompt-coach-edit-flash",
  addProseMirrorPlugins() {
    return [
      new Plugin<FlashPluginState>({
        key: CoachEditFlashPluginKey,
        state: {
          init: () => ({ decorations: DecorationSet.empty, id: 0 }),
          apply: (tr, prev) => {
            const meta = tr.getMeta(CoachEditFlashPluginKey) as FlashMeta | undefined;
            if (meta === null) return { decorations: DecorationSet.empty, id: 0 };
            if (meta) {
              const from = Math.max(0, Math.min(meta.from, tr.doc.content.size));
              const to = Math.max(from, Math.min(meta.to, tr.doc.content.size));
              if (to <= from) return { decorations: DecorationSet.empty, id: 0 };
              const decorations = [
                Decoration.inline(from, to, {
                  class: "kw-coach-edit-flash",
                  "data-kw-coach-flash": String(meta.id),
                }),
              ];
              tr.doc.nodesBetween(from, to, (node, pos) => {
                if (!node.isAtom || !node.type.name.startsWith("composer-")) return true;
                decorations.push(
                  Decoration.node(pos, pos + node.nodeSize, {
                    class: "kw-coach-edit-flash",
                    "data-kw-coach-flash": String(meta.id),
                  }),
                );
                return false;
              });
              return { decorations: DecorationSet.create(tr.doc, decorations), id: meta.id };
            }
            if (!tr.docChanged || prev.id === 0) return prev;
            return { decorations: prev.decorations.map(tr.mapping, tr.doc), id: prev.id };
          },
        },
        props: {
          decorations: (state) => CoachEditFlashPluginKey.getState(state)?.decorations,
        },
        view(editorView) {
          let timer: number | undefined;
          let activeId = 0;
          const clearTimer = () => {
            if (timer === undefined) return;
            editorView.dom.ownerDocument.defaultView?.clearTimeout(timer);
            timer = undefined;
          };
          return {
            update(view) {
              const current = CoachEditFlashPluginKey.getState(view.state);
              const id = current?.id ?? 0;
              if (id === activeId) return;
              clearTimer();
              activeId = id;
              if (id === 0) return;
              const win = view.dom.ownerDocument.defaultView;
              if (!win) return;
              timer = win.setTimeout(() => {
                timer = undefined;
                if (view.isDestroyed) return;
                if (CoachEditFlashPluginKey.getState(view.state)?.id !== id) return;
                view.dispatch(
                  view.state.tr
                    .setMeta(CoachEditFlashPluginKey, null)
                    .setMeta("addToHistory", false),
                );
              }, FLASH_DURATION_MS);
            },
            destroy() {
              clearTimer();
            },
          };
        },
      }),
    ];
  },
});

export function flashComposerMarkdownRange(
  editor: Editor,
  source: string,
  range: { start: number; end: number },
): void {
  if (editor.isDestroyed || range.end <= range.start) return;
  const map = serializeEditorDoc(editor.state.doc);
  const position = (at: number) =>
    flatToPm(map, markdownToFlat(map, serializedMarkdownOffset(source, map.value, at)));
  const from = position(range.start);
  const to = position(range.end);
  if (to <= from) return;
  const id = nextFlashId++;
  editor.view.dispatch(
    editor.state.tr
      .setMeta(CoachEditFlashPluginKey, { from, to, id })
      .setMeta("addToHistory", false),
  );
  const scroller = editor.view.dom;
  const startCoords = editor.view.coordsAtPos(from);
  const endCoords = editor.view.coordsAtPos(to);
  const box = scroller.getBoundingClientRect();
  const style = getComputedStyle(scroller);
  const bottom = box.bottom - parseFloat(style.paddingBottom);
  const top = box.top + parseFloat(style.paddingTop);
  if (endCoords.bottom > bottom) scroller.scrollTop += endCoords.bottom - bottom;
  else if (startCoords.top < top) scroller.scrollTop -= top - startCoords.top;
}
