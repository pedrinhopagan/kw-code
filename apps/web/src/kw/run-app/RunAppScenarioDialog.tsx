import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";
import { DatabaseIcon, PlayIcon } from "lucide-react";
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
import { Label } from "~/components/ui/label";
import { Textarea } from "~/components/ui/textarea";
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
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [scenario, setScenario] = useState("");
  const [modelChoice, setModelChoice] = useRunAppModelChoice(props.environmentId);
  const examples = [
    [gt`Primeiro acesso`, gt`Uma conta nova, sem histórico, pronta para o primeiro acesso.`],
    [gt`Administrador`, gt`Uma conta de administrador com uma equipe e dois convites pendentes.`],
    [gt`Pedidos atrasados`, gt`Um cliente com três pedidos atrasados e um já entregue.`],
  ] as const;

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) setScenario("");
    props.onOpenChange(nextOpen);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    handleOpenChange(false);
    props.onSubmit(scenario.trim());
  };

  return (
    <Dialog open={props.open} onOpenChange={handleOpenChange}>
      <DialogPopup initialFocus={inputRef}>
        <DialogHeader>
          <DialogTitle>
            <span className="flex items-center gap-2.5">
              <DatabaseIcon className="size-5 text-success" aria-hidden />
              {gt`Cenário de teste`}
            </span>
          </DialogTitle>
          <DialogDescription>
            {gt`O agente prepara o banco local e abre o app no navegador.`}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <form id={formId} onSubmit={handleSubmit} className="flex flex-col gap-2">
            <Label htmlFor={inputId}>{gt`O que você quer testar?`}</Label>
            <Textarea
              ref={inputRef}
              id={inputId}
              rows={4}
              maxLength={1000}
              value={scenario}
              onChange={(event) => setScenario(event.target.value)}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  (event.ctrlKey || event.metaKey) &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder={gt`Deixe em branco para usar o contexto da conversa.`}
            />
            <div className="flex min-h-7 flex-wrap items-center gap-1.5">
              {scenario.trim() ? (
                <div className="flex w-full items-center justify-between text-xs text-muted-foreground">
                  <Button
                    variant="ghost-muted"
                    size="xs"
                    onClick={() => {
                      setScenario("");
                      inputRef.current?.focus();
                    }}
                  >{gt`Limpar`}</Button>
                  <span className="tabular-nums">{scenario.length} / 1000</span>
                </div>
              ) : (
                examples.map(([name, text]) => (
                  <Button
                    key={name}
                    variant="outline"
                    size="xs-pill"
                    onClick={() => {
                      setScenario(text);
                      inputRef.current?.focus();
                    }}
                  >
                    {name}
                  </Button>
                ))
              )}
            </div>
          </form>
        </DialogPanel>
        <DialogFooter variant="bare">
          <div className="me-auto flex min-w-0 items-center">
            <RunAppModelPicker
              environmentId={props.environmentId}
              projectId={props.projectId}
              choice={modelChoice}
              onChange={setModelChoice}
            />
          </div>
          <Button type="button" variant="ghost" onClick={() => handleOpenChange(false)}>
            {gt`Cancelar`}
          </Button>
          <Button form={formId} type="submit">
            <PlayIcon className="fill-current" aria-hidden />
            {gt`Preparar e abrir`}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
