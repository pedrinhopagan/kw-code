import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";
import { useId, useRef, useState, type FormEvent } from "react";

import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { RunAppModelPicker } from "./RunAppModelPicker";
import { useRunAppModelChoice } from "./useRunAppModel";

export function RunAppScenarioDialog(props: {
  readonly open: boolean;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | null;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSubmit: (scenario: string) => void;
}) {
  const gt = useGT();
  const formId = useId();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [scenario, setScenario] = useState("");
  const [modelChoice, setModelChoice] = useRunAppModelChoice(props.environmentId);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) setScenario("");
    props.onOpenChange(nextOpen);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = scenario.trim();
    setScenario("");
    props.onOpenChange(false);
    props.onSubmit(trimmed);
  };

  return (
    <Dialog open={props.open} onOpenChange={handleOpenChange}>
      <DialogPopup className="max-w-md" initialFocus={inputRef}>
        <DialogHeader>
          <DialogTitle>{gt`Preparar ambiente e banco`}</DialogTitle>
          <DialogDescription>
            {gt`Reaproveita o ambiente da conversa, ajusta dados locais se necessário e abre no navegador.`}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <form id={formId} onSubmit={handleSubmit} className="space-y-2">
            <Label htmlFor={inputId}>{gt`Cenário de dados (opcional)`}</Label>
            <Input
              ref={inputRef}
              id={inputId}
              value={scenario}
              onChange={(event) => setScenario(event.target.value)}
              placeholder={gt`ex.: conta admin com 3 pedidos atrasados`}
            />
          </form>
        </DialogPanel>
        <DialogFooter variant="bare">
          <div className="mr-auto flex items-center">
            <RunAppModelPicker
              environmentId={props.environmentId}
              projectId={props.projectId}
              choice={modelChoice}
              onChange={setModelChoice}
              variant="pill"
            />
          </div>
          <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
            {gt`Cancelar`}
          </Button>
          <Button form={formId} type="submit">
            {gt`Preparar e abrir`}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
