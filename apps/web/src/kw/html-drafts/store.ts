import { randomUUID } from "~/lib/utils";

type Value = string | File[];
interface Entry {
  key: string;
  value: Value;
  stamp: string;
}
interface Revision {
  id: string;
  time: number;
}
const revisions = "revisions";
const drafts = "drafts";
const stores = [revisions, drafts];
const writes = new Map<string, Promise<void>>();
const limit = 64 * 1024 * 1024;
const range = (...path: string[]) => IDBKeyRange.bound(path, [...path, []], false, true);
const size = (value: Value) =>
  typeof value === "string" ? value.length : value.reduce((sum, f) => sum + f.size, 0);
const isPosition = (key: string) => key.startsWith("local:judge/") && key.endsWith("/_lugar");
const sensitive =
  /password|passphrase|passcode|senha|secret|segredo|token|api[-_ ]?key|private[-_ ]?key|authorization|credential|one[-_ ]?time[-_ ]?code|(?:^|[^a-z])(?:auth|cookie|session[-_]?id|jwt|pin|otp|cvv|cvc|pwd|cc-number|cc-csc)(?:$|[^a-z])/i;
const credential =
  /-----BEGIN [\w ]*PRIVATE KEY-----|\bBearer\s+[\w.-]{12,}|\b(?:sk-[\w-]{20,}|gh[pousr]_[\w]{20,}|github_pat_\w{20,})|["']?(?:password|passphrase|passcode|pwd|senha|secret|client[_-]?secret|session[_-]?id|access[_-]?token|refresh[_-]?token|token|api[_-]?key|private[_-]?key|authorization)["']?\s*[:=]\s*["']?[^\s"']/i;

function accepts(key: string, value: unknown): value is Value | null {
  if (key.length > 2048 || !/^(local|triage|field):/.test(key) || sensitive.test(key)) return false;
  if (value === null) return true;
  if (typeof value === "string")
    return value.length <= limit && !credential.test(value) && !value.includes("/api/assets/");
  return (
    key.startsWith("field:") &&
    Array.isArray(value) &&
    value.length <= 128 &&
    value.every(
      (file) =>
        file instanceof File &&
        !/(?:^|\.)env(?:\.|$)|\.(?:key|pem|pfx|p12|kdbx)$|^id_(rsa|ed25519)$/i.test(file.name),
    )
  );
}

let opening: Promise<IDBDatabase> | undefined;
function database() {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("kw:html-drafts", 1);
    request.onupgradeneeded = () => {
      for (const name of stores) request.result.createObjectStore(name);
    };
    request.onerror = () => {
      opening = undefined;
      reject(request.error);
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = db.onversionchange = () => {
        opening = undefined;
        db.close();
      };
      resolve(db);
    };
  }));
}

function complete(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}

async function flush(scope: string) {
  while (writes.has(scope)) await writes.get(scope);
}

async function snapshot(
  db: IDBDatabase,
  scope: string,
  revision: string,
): Promise<{ history: Revision[]; rows: Entry[] }> {
  await flush(scope);
  const tx = db.transaction(stores);
  const history = tx.objectStore(revisions).getAll(range(scope)) as IDBRequest<Revision[]>;
  const rows = tx.objectStore(drafts).getAll(range(scope, revision)) as IDBRequest<Entry[]>;
  await complete(tx);
  if (writes.has(scope)) return snapshot(db, scope, revision);
  return { history: history.result, rows: rows.result };
}

export async function openDraft(scope: string, revision: string) {
  const db = await database();
  const { history, rows } = await snapshot(db, scope, revision);
  const entries = new Map(rows.map((entry) => [entry.key, entry]));
  const values = new Map(rows.map(({ key, value }) => [key, value]));
  const previous = history.filter(({ id }) => id !== revision).toSorted((a, b) => b.time - a.time);
  let total = rows.reduce((sum, entry) => sum + size(entry.value), 0);
  let branch = revision;
  async function write(key: string, value: Value | null, conflict: () => void) {
    const old = entries.get(key);
    const next = total - (old ? size(old.value) : 0) + (value === null ? 0 : size(value));
    if (next > limit || (!old && entries.size >= 4096)) throw new Error("QuotaExceededError");
    let target = branch;
    if (Array.isArray(value)) {
      value = await Promise.all(
        value.map(async (file) => {
          const bytes = await file.arrayBuffer();
          if (
            (file.type.startsWith("text/") ||
              /\.(?:json|toml|xml|ya?ml|ini|txt|csv)$/i.test(file.name)) &&
            credential.test(new TextDecoder().decode(bytes))
          )
            throw new Error("Sensitive file");
          return new File([bytes], file.name, { type: file.type, lastModified: file.lastModified });
        }),
      );
    }
    const entry = value === null ? null : { key, value, stamp: randomUUID() };
    const transaction = db.transaction(stores, "readwrite", { durability: "strict" });
    const store = transaction.objectStore(drafts);
    const check = store.get([scope, branch, key]) as IDBRequest<Entry | undefined>;
    check.onsuccess = () => {
      if (check.result?.stamp !== old?.stamp && check.result?.value !== value && !isPosition(key)) {
        target = randomUUID();
        for (const row of entries.values()) store.put(row, [scope, target, row.key]);
      }
      if (entry) {
        store.put(entry, [scope, target, key]);
      } else {
        store.delete([scope, target, key]);
      }
      if (!isPosition(key)) {
        if (entry === null) {
          const remaining = store.count(range(scope, target));
          remaining.onsuccess = () => {
            if (remaining.result === 0) transaction.objectStore(revisions).delete([scope, target]);
          };
        } else
          transaction.objectStore(revisions).put({ id: target, time: Date.now() }, [scope, target]);
      }
    };
    await complete(transaction);
    total = next;
    if (entry) entries.set(key, entry);
    else entries.delete(key);
    if (target !== branch) {
      branch = target;
      conflict();
    }
  }
  async function recover(from: string) {
    await flush(scope);
    const transaction = db.transaction(stores, "readwrite", { durability: "strict" });
    const store = transaction.objectStore(drafts);
    const versions = transaction.objectStore(revisions);
    const current = store.getAll(range(scope, revision)) as IDBRequest<Entry[]>;
    const rows = store.getAll(range(scope, from)) as IDBRequest<Entry[]>;
    rows.onsuccess = () => {
      if (rows.result.length === 0) return transaction.abort();
      if (current.result.some(({ key }) => !isPosition(key))) {
        const copy = randomUUID();
        for (const row of current.result) store.put(row, [scope, copy, row.key]);
        versions.put({ id: copy, time: Date.now() }, [scope, copy]);
      }
      store.delete(range(scope, revision));
      for (const row of rows.result)
        store.add({ ...row, stamp: randomUUID() }, [scope, revision, row.key]);
      versions.put({ id: revision, time: Date.now() }, [scope, revision]);
    };
    await complete(transaction);
  }
  function connect(port: MessagePort, failed: () => void, conflict: () => void) {
    port.onmessage = (event: MessageEvent<{ id: number; key: string; value: unknown }>) => {
      const data = event.data;
      if (!data || !Number.isSafeInteger(data.id) || typeof data.key !== "string") return;
      const { id, key, value } = data;
      if (key.startsWith("local:judge/") && key.endsWith("/_teste")) return;
      if (!accepts(key, value)) {
        if (!sensitive.test(key) || key.startsWith("local:judge/")) failed();
        port.postMessage({ id, ok: false });
        return;
      }
      const pending = (writes.get(scope) ?? Promise.resolve())
        .then(() => write(key, value, conflict))
        .then(
          () => {
            port.postMessage({ id, ok: true });
          },
          () => {
            failed();
            port.postMessage({ id, ok: false });
          },
        );
      writes.set(scope, pending);
      void pending.then(() => {
        if (writes.get(scope) === pending) writes.delete(scope);
      });
    };
  }
  return { values, previous, recover, connect };
}
