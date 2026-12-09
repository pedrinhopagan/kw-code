import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { canSnooze } from "@t3tools/client-runtime/state/thread-settled";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { useGT, useMessages } from "gt-react";
import { AlarmClockOffIcon, ClockIcon } from "lucide-react";
import { useState } from "react";
import { requestCustomSnooze } from "~/components/customSnoozeDialogStore";
import {
  pickSnoozePreset,
  resolveSnoozePresets,
  type SnoozePreset,
} from "~/components/Sidebar.snooze";
import { Button } from "~/components/ui/button";
import {
  Menu,
  MenuItem,
  MenuItemDetail,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "~/components/ui/menu";

export interface ProjectClusterSnoozeProps {
  snoozed: boolean;
  allowed: boolean;
  timestampFormat: TimestampFormat;
  snoozeNow: string;
  onSnooze: (choice: Pick<SnoozePreset, "snoozedUntil">) => void;
  onWake: () => void;
}

export function SidebarProjectClusterSnooze(
  props: ProjectClusterSnoozeProps & { threads: readonly EnvironmentThreadShell[] },
) {
  const gt = useGT();
  const m = useMessages();
  const [presets, setPresets] = useState<readonly SnoozePreset[]>([]);
  const environmentId = props.threads[0]!.environmentId;
  const disabled =
    !props.allowed ||
    (!props.snoozed && !props.threads.every((t) => canSnooze(t, { now: props.snoozeNow })));
  return (
    <span className="absolute top-1/2 right-1 flex -translate-y-1/2 opacity-0 group-hover/cluster:opacity-100 has-focus-visible:opacity-100 has-data-popup-open:opacity-100">
      <Menu
        onOpenChange={(open) => {
          if (open && !props.snoozed)
            setPresets(resolveSnoozePresets(new Date(), props.timestampFormat, environmentId, m));
        }}
      >
        <MenuTrigger
          disabled={disabled}
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={props.snoozed ? gt`Acordar o grupo` : gt`Adiar o grupo`}
            />
          }
        >
          {props.snoozed ? <AlarmClockOffIcon /> : <ClockIcon />}
        </MenuTrigger>
        <MenuPopup align="end">
          {props.snoozed ? (
            <MenuItem onClick={props.onWake}>
              <AlarmClockOffIcon />
              {gt`Acordar ${{ count: props.threads.length }} threads`}
            </MenuItem>
          ) : (
            <>
              {presets.map((preset) => (
                <MenuItem
                  key={preset.id}
                  onClick={() => {
                    const choice = pickSnoozePreset(
                      presets,
                      preset.id,
                      props.timestampFormat,
                      environmentId,
                      m,
                    );
                    if (choice) props.onSnooze(choice);
                  }}
                >
                  {preset.label}
                  <MenuItemDetail>{preset.whenLabel}</MenuItemDetail>
                </MenuItem>
              ))}
              {presets.length ? <MenuSeparator /> : null}
              <MenuItem
                onClick={async () => {
                  const choice = await requestCustomSnooze();
                  if (choice) props.onSnooze(choice);
                }}
              >
                {gt`Personalizado…`}
              </MenuItem>
            </>
          )}
        </MenuPopup>
      </Menu>
    </span>
  );
}
