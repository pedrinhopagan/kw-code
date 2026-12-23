import { useGT } from "gt-react";
import { AppWindowIcon } from "lucide-react";

import { Button } from "~/components/ui/button";
import { toastManager } from "~/components/ui/toast";
import { openUsageWindow, usageWindowSupported } from "./usageWindowStore";

export function OpenUsageWindowButton(props: { readonly onOpened: () => void }) {
  const gt = useGT();
  if (!usageWindowSupported) return null;
  const label = gt`Abrir em outra janela`;
  const reportFailure = (error?: unknown) =>
    toastManager.add({
      type: "error",
      title: gt`Não foi possível abrir a janela de Usage`,
      ...(error instanceof Error ? { description: error.message } : {}),
    });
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
