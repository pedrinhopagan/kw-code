import { msg, useGT } from "gt-react";
import { AppWindowIcon } from "lucide-react";

import { Button } from "~/components/ui/button";
import { toastManager } from "~/components/ui/toast";
import { m } from "~/i18n/messages";
import { openUsageWindow, usageWindowSupported } from "./usageWindowStore";

function reportFailure(error?: unknown) {
  toastManager.add({
    type: "error",
    title: m(msg("Não foi possível abrir a janela de Usage")),
    ...(error instanceof Error ? { description: error.message } : {}),
  });
}

export function OpenUsageWindowButton(props: { readonly onOpened: () => void }) {
  const gt = useGT();
  if (!usageWindowSupported) return null;
  const label = gt`Abrir em outra janela`;
  return (
    <Button
      size="icon-sm"
      variant="ghost"
      aria-label={label}
      title={label}
      onClick={() => {
        void openUsageWindow().then((opened) => {
          if (opened) props.onOpened();
          else reportFailure();
        }, reportFailure);
      }}
    >
      <AppWindowIcon className="size-3.5" />
    </Button>
  );
}
