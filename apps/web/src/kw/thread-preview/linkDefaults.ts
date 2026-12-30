import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import {
  ensureClientSettingsHydrated,
  getClientSettings,
  persistClientSettingsUpdate,
} from "~/hooks/useSettings";

export async function adoptThreadLinkDefaults() {
  const key = "kw.threadLinkDefaults.v1";
  if (localStorage.getItem(key)) return;
  await ensureClientSettingsHydrated();
  const settings = getClientSettings();
  const { browserLinkTarget, fileLinkOpenTarget } = DEFAULT_CLIENT_SETTINGS;
  if (
    settings.browserLinkTarget !== browserLinkTarget ||
    settings.fileLinkOpenTarget !== fileLinkOpenTarget
  ) {
    await persistClientSettingsUpdate((current) => ({
      ...current,
      browserLinkTarget,
      fileLinkOpenTarget,
    }));
  }
  localStorage.setItem(key, "1");
}
