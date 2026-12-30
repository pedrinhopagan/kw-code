import { useLocation, useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { MessagesSquareIcon, WorkflowIcon } from "lucide-react";
import { useNavigateToMainApp } from "~/components/sidebar/mainAppLocation";
import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useSidebarMobile } from "~/components/ui/sidebar";
import { useWorkflowEnvironmentIds } from "~/components/workflows/useWorkflowEnvironmentIds";

export function WorkflowShortcut({
  onBackdrop = false,
  measureOnly = false,
}: {
  onBackdrop?: boolean;
  measureOnly?: boolean;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const returnToChat = useNavigateToMainApp();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const inWorkflows = useLocation({
    select: ({ pathname }) => pathname === "/workflows" || pathname === "/workflows/",
  });
  const environments = useWorkflowEnvironmentIds();
  if (!inWorkflows && environments.length === 0) return null;

  if (measureOnly) return <div className="ml-2 w-7" />;

  const label = inWorkflows ? gt`Threads` : gt`Open workflows`;
  const Icon = inWorkflows ? MessagesSquareIcon : WorkflowIcon;
  return (
    <SharedTooltipTrigger
      label={label}
      side="bottom"
      render={
        <Button
          aria-label={label}
          className="relative z-10 shrink-0 [-webkit-app-region:no-drag]"
          size="icon-sm"
          variant={onBackdrop ? "media-action" : "ghost"}
          onClick={() => {
            if (isMobile) setOpenMobile(false);
            if (inWorkflows) void returnToChat();
            else void navigate({ to: "/workflows" });
          }}
        />
      }
    >
      <Icon className="size-4" />
    </SharedTooltipTrigger>
  );
}
