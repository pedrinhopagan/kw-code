import { PROVIDER_SEND_TURN_MAX_ATTACHMENTS } from "@t3tools/contracts/chatAttachment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { COMPOSER_CONTEXT_CLIPBOARD_MIME } from "@t3tools/shared/composerContextClipboard";
import { getMessages, msg } from "gt-react";
import { readPastedComposerClipboard } from "~/components/composerInlineTokenPaste";
import { readMediaPng } from "~/components/media/mediaContent";
import { toastManager } from "~/components/ui/toast";
import { composerTargetKey, useComposerDraftStore } from "~/composerDraftStore";
import type { ComposerHandleRef } from "~/composerHandleContext";
import { writeTextToClipboard } from "~/hooks/useCopyToClipboard";
import { closeRightPanel } from "~/lib/closeRightPanel";
import { dataUrlToFile } from "~/lib/imageCompression";

interface Review {
  plain: string;
  fragment: string | null;
  images: { url: string; label: string }[];
  paste: boolean;
}

async function copyReview({ plain, fragment, images }: Review, view: Window) {
  const pre = document.createElement("pre");
  pre.textContent = plain;
  const html = pre.outerHTML + images.map(({ url }) => `<img src="${url}">`).join("");
  const first = images[0];
  if (
    first &&
    !fragment &&
    view.navigator.clipboard?.write &&
    typeof ClipboardItem !== "undefined"
  ) {
    const png = readMediaPng(first.url);
    void png.catch(() => undefined);
    try {
      await view.navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": new Blob([plain], { type: "text/plain" }),
          "text/html": new Blob([html], { type: "text/html" }),
          "image/png": png,
        }),
      ]);
      return true;
    } catch {}
  }
  return writeTextToClipboard(
    plain,
    undefined,
    {
      "text/html": html,
      ...(fragment ? { [COMPOSER_CONTEXT_CLIPBOARD_MIME]: fragment } : {}),
    },
    { requireHtml: !!first || !!fragment },
  );
}

export async function transferReview(
  review: Review,
  thread: ScopedThreadRef,
  ref: ComposerHandleRef | null,
  frame: HTMLIFrameElement,
) {
  const { plain, fragment, images, paste } = review;
  if (!plain.trim() || images.length > PROVIDER_SEND_TURN_MAX_ATTACHMENTS) return "draft";
  const files = images.map(({ url, label }) => {
    const type = /^data:(image\/(?:png|jpeg|webp|gif|avif|bmp));base64,[a-z0-9+/]+=*$/i.exec(
      url,
    )?.[1];
    if (!type) throw new Error("Invalid review image");
    return dataUrlToFile(url, label, type);
  });
  const view = frame.ownerDocument.defaultView ?? window;
  const copied = copyReview(review, view).catch(() => false);
  if (!paste) return (await copied) ? null : "copy";
  const composer = ref?.current;
  const draft = composer?.getSendContext();
  if (
    !composer ||
    !draft ||
    composer.getAttachmentTargetKey() !== composerTargetKey(thread) ||
    draft.answeringPendingUserInput ||
    !composer.acceptsNewAttachments ||
    draft.images.length + draft.files.length + files.length > PROVIDER_SEND_TURN_MAX_ATTACHMENTS
  )
    return "draft";
  const text = draft.prompt ? "\n\n" + plain : plain;
  const clipboardPaste = readPastedComposerClipboard({
    getData: (type) =>
      type === "text/plain"
        ? text
        : type === COMPOSER_CONTEXT_CLIPBOARD_MIME
          ? (fragment ?? "")
          : "",
  });
  if (!composer.insertTextAtEnd(text, { clipboardPaste })) return "draft";
  if (files.length) {
    const staged = await composer.attachFilesToThread(thread, files, { focus: false });
    const total = useComposerDraftStore.getState().getComposerDraft(thread)?.images.length ?? 0;
    if (!staged || total < draft.images.length + files.length) return "attachments";
  }
  if (!(await copied))
    toastManager.add({
      type: "warning",
      title: (await getMessages())(msg("Clipboard copy unavailable")),
    });
  if (frame.isConnected && ref.current?.getAttachmentTargetKey() === composerTargetKey(thread)) {
    closeRightPanel(thread, null);
    view.requestAnimationFrame(() => {
      if (ref.current?.getAttachmentTargetKey() === composerTargetKey(thread))
        ref.current.focusAtEnd();
    });
  }
  return null;
}
