import { KEY_DOWN_METHOD } from "./protocol.ts";

if (window.parent !== window) {
  // #region kw:thread-preview
  let pageBack = false;
  window.addEventListener("message", ({ source, data }) => {
    if (source === window.parent && data?.method === "kw/page-back")
      pageBack = data.enabled === true;
  });
  window.addEventListener("mouseup", (event) => {
    if (!pageBack || !event.isTrusted || event.button !== 3 || event.defaultPrevented) return;
    event.preventDefault();
    window.parent.postMessage(
      {
        jsonrpc: "2.0",
        method: KEY_DOWN_METHOD,
        params: { key: "BrowserBack", code: "BrowserBack" },
      },
      "*",
    );
  });
  // #endregion kw:thread-preview
  window.addEventListener(
    "keydown",
    (event) => {
      if (
        !event.isTrusted ||
        event.key !== "Escape" ||
        event.isComposing ||
        event.repeat ||
        document.fullscreenElement ||
        document.querySelector(":modal")
      )
        return;
      // Register during capture to run after the page's existing bubble listeners.
      const forward = (bubbled) => {
        if (bubbled !== event || event.defaultPrevented || event.cancelBubble) return;
        window.parent.postMessage(
          {
            jsonrpc: "2.0",
            method: KEY_DOWN_METHOD,
            params: { key: event.key, code: event.code },
          },
          "*",
        );
      };
      window.addEventListener("keydown", forward);
      setTimeout(() => window.removeEventListener("keydown", forward));
    },
    true,
  );
}
