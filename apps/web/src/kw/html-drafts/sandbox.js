(() => {
  const { port1: host, port2 } = new MessageChannel();
  const nonce = document.currentScript.dataset.preview;
  window.addEventListener("load", () => parent.postMessage(nonce, "*", [port2]), { once: true });

  host.onmessage = ({ data: { html, values, fragment, enabled, links, chat } }) => {
    host.onmessage = null;
    host.addEventListener("message", ({ data }) => {
      if (typeof data.parked === "boolean") setParked(data.parked);
    });
    document.open();
    if (fragment) location.hash = fragment;
    if (links) {
      if (links === "file") window.addEventListener("click", openLink);
      window.addEventListener("auxclick", openLink);
    }
    if (enabled) install(values);
    if (chat)
      document.addEventListener("DOMContentLoaded", () => connectJudge(chat), { once: true });
    document.write(html);
    document.close();
  };

  const paused = new Set();
  function hold({ target }) {
    target.pause();
    if (target.muted) paused.add(target);
  }
  function setParked(parked) {
    if (parked) {
      document.addEventListener("play", hold, true);
      for (const target of document.querySelectorAll("video,audio")) {
        if (!target.paused) hold({ target });
      }
      return;
    }
    document.removeEventListener("play", hold, true);
    for (const media of paused) media.play().catch(() => {});
    paused.clear();
  }

  function connectJudge(chat) {
    const api = window.TriageComposer;
    const summary = document.querySelector("#j-summary");
    const confirm = summary?.querySelector("#j-export");
    const origin = summary?.querySelector("#j-origin")?.getAttribute("href");
    if (!api?.copy || !confirm) return;
    const sameThread = origin === chat;
    const errors = {
      inactive: "Clique de novo para copiar a revisão.",
      copy: "Não foi possível copiar. A revisão continua aqui.",
      draft: "O chat não pôde receber a revisão. Confira o rascunho e o limite de anexos.",
      attachments: "O texto foi colado, mas faltam anexos. Confira o rascunho antes de enviar.",
      failed: "Não foi possível concluir. Sua revisão continua aqui.",
    };
    confirm.querySelector("span").textContent = sameThread
      ? "Copiar e colar no chat"
      : "Copiar revisão";
    for (const button of [confirm, document.querySelector("#j-copy")]) {
      if (!button?.onclick) continue;
      const click = button.onclick;
      button.onclick = null;
      button.addEventListener("click", (event) => {
        if (!event.isTrusted) return;
        const copy = api.copy;
        const paste = sameThread && button === confirm;
        api.copy = async ({ plain, images, fragment, missing }) => {
          if (missing.length) throw new Error("Contexto indisponível · " + missing.join(", "));
          const { port1, port2 } = new MessageChannel();
          const result = new Promise((resolve) => {
            port1.onmessage = ({ data }) => resolve(data);
          });
          host.postMessage({ review: { plain, images, fragment, paste } }, [port2]);
          const error = await result;
          port1.close();
          if (error) throw new Error(errors[error] ?? errors.failed);
          if (button === confirm) summary.close();
        };
        try {
          return click.call(button, event);
        } finally {
          api.copy = copy;
        }
      });
    }
  }

  function openLink(event) {
    if (!event.isTrusted || event.defaultPrevented || event.button > 1) return;
    const link = event.composedPath().find((node) => node.matches?.("a[href]:not([download])"));
    const href = link?.getAttribute("href")?.trim();
    if (!href || !/^https?:\/\//i.test(href)) return;
    event.preventDefault();
    host.postMessage(
      {
        url: href,
        external:
          event.button === 1 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey,
      },
      [],
    );
  }

  function install(values) {
    const pending = new Map();
    let sequence = 0;
    host.onmessage = ({ data: { id, ok } }) => {
      pending.get(id)?.(ok);
      pending.delete(id);
    };
    function save(key, value, done) {
      const id = ++sequence;
      if (done) pending.set(id, done);
      host.postMessage({ id, key, value }, []);
      if (value === null) values.delete(key);
      else values.set(key, value);
    }

    const local = new Map();
    for (const [name, value] of values) {
      if (name.startsWith("local:")) local.set(name.slice(6), value);
    }
    const storage = {
      get length() {
        return local.size;
      },
      key(index) {
        return Array.from(local.keys())[index] ?? null;
      },
      getItem(name) {
        return local.get(String(name)) ?? null;
      },
      setItem(name, value) {
        const key = String(name);
        const text = String(value);
        if (local.get(key) === text) return;
        save("local:" + key, text);
        local.set(key, text);
      },
      removeItem(name) {
        const key = String(name);
        if (local.delete(key)) save("local:" + key, null);
      },
      clear() {
        for (const key of local.keys()) storage.removeItem(key);
      },
    };
    const proxy = new Proxy(storage, {
      get(target, key) {
        return key in target ? target[key] : local.get(key);
      },
      set(_, key, value) {
        storage.setItem(key, value);
        return true;
      },
      deleteProperty(_, key) {
        storage.removeItem(key);
        return true;
      },
      ownKeys: () => Array.from(local.keys()),
      getOwnPropertyDescriptor(_, key) {
        if (local.has(key)) return { enumerable: true, configurable: true, value: local.get(key) };
      },
      has: (target, key) => key in target || local.has(key),
    });
    Object.defineProperty(window, "localStorage", { value: proxy });

    Object.defineProperty(window, "indexedDB", {
      value: {
        open(name, version) {
          if (name !== "triage-drafts" || version !== 1)
            throw new DOMException("Unsupported database", "NotSupportedError");
          const request = {
            result: {
              transaction(store) {
                if (store !== "reviews") throw new DOMException("Unknown store", "NotFoundError");
                const tx = {
                  objectStore() {
                    return {
                      get(key) {
                        const value = values.get("triage:" + key);
                        queueMicrotask(() => tx.oncomplete?.());
                        return { result: value ? JSON.parse(value) : undefined };
                      },
                      put(value, key) {
                        save("triage:" + key, JSON.stringify(value), (ok) => {
                          if (ok) tx.oncomplete?.();
                          else tx.onerror?.();
                        });
                        return { result: key };
                      },
                    };
                  },
                };
                return tx;
              },
            },
          };
          queueMicrotask(() => request.onsuccess?.());
          return request;
        },
      },
    });

    const controls =
      'input,textarea,select,[contenteditable="true"],[contenteditable=""],[contenteditable="plaintext-only"]';
    function field(el) {
      if (
        !el.matches(controls) ||
        el.closest('[data-no-persist], [autocomplete="off" i], .ProseMirror, .tc')
      )
        return;
      if (
        el instanceof HTMLInputElement &&
        /^(password|hidden|submit|reset|button|image)$/.test(el.type)
      )
        return;
      const label = [
        el.id,
        el.name,
        el.autocomplete,
        el.placeholder,
        el.getAttribute("aria-label"),
        el.labels?.[0]?.textContent,
      ].join(" ");
      if (
        /pass(word|code|phrase)?\b|senha|secret|segredo|token|api.?key|chave|one.time|\botp\b|\bpin\b|cc-|credit.card|cartão|cvv|cvc|authenticat/i.test(
          label,
        )
      )
        return;
      const group = el.type === "radio" ? el.name : "";
      const id = group || el.id || el.name || "";
      const peers = Array.from(document.querySelectorAll(controls)).filter(
        (other) =>
          other.type === el.type &&
          (group ? other.name : other.id || other.name || "") === id &&
          other.form === el.form,
      );
      const form = el.form ? Array.from(document.forms).indexOf(el.form) : -1;
      return (
        "field:" + JSON.stringify([form, el.type ?? el.tagName, id, group ? 0 : peers.indexOf(el)])
      );
    }
    function capture(event) {
      const el = event.target;
      if (!(el instanceof HTMLElement)) return;
      const key = field(el);
      if (!key) return;
      let value;
      if (el.type === "file") {
        if (event.type === "change") save(key, Array.from(el.files));
        return;
      }
      if (el.type === "checkbox") value = el.checked;
      else if (el.type === "radio") {
        if (!el.checked) return;
        value = el.value;
      } else if (el.multiple && el.selectedOptions)
        value = Array.from(el.selectedOptions, (option) => option.value);
      else value = el.isContentEditable ? el.innerText : el.value;
      const text = JSON.stringify(value);
      if (text !== values.get(key)) save(key, text);
    }
    document.addEventListener("input", capture, true);
    document.addEventListener("change", capture, true);
    document.addEventListener(
      "reset",
      (event) => {
        queueMicrotask(() => {
          if (event.defaultPrevented) return;
          for (const el of event.target.elements) {
            const key = field(el);
            if (key && values.has(key)) save(key, null);
          }
        });
      },
      true,
    );
    document.addEventListener(
      "DOMContentLoaded",
      () => {
        if (!Array.from(values.keys()).some((key) => key.startsWith("field:"))) return;
        for (const el of document.querySelectorAll(controls)) {
          const stored = values.get(field(el));
          if (stored === undefined) continue;
          if (el.type === "file") {
            const transfer = new DataTransfer();
            for (const file of stored) transfer.items.add(file);
            el.files = transfer.files;
            continue;
          }
          const value = JSON.parse(stored);
          if (el.type === "checkbox") el.checked = value;
          else if (el.type === "radio") el.checked = el.value === value;
          else if (el.multiple && el.options) {
            for (const option of el.options) option.selected = value.includes(option.value);
          } else if (el.isContentEditable) el.innerText = value;
          else el.value = value;
        }
      },
      { once: true },
    );
  }
})();
