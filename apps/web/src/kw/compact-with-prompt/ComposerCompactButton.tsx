import { useGT } from "gt-react";
import { FoldVerticalIcon } from "lucide-react";
import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";

export function ComposerCompactButton(props: {
  withPrompt: boolean;
  acceptsFocus: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  const gt = useGT();
  const label = props.withPrompt ? (
    <>
      <div>{gt`Compactar e enviar (Ctrl+Enter)`}</div>
      <div className="text-muted-foreground">
        {props.acceptsFocus
          ? gt`O /compact leva só o texto, com as skills só pelo nome; a mensagem completa, com imagens e skills, vai na fila.`
          : gt`Compacta primeiro e depois envia a mensagem completa.`}
      </div>
    </>
  ) : (
    gt`Compactar conversa`
  );
  return (
    <SharedTooltipTrigger
      render={
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={props.disabled}
          onPointerDown={(event) => event.preventDefault()}
          onClick={props.onClick}
          aria-label={props.withPrompt ? gt`Compactar e enviar` : gt`Compactar conversa`}
          {...(props.withPrompt ? { "data-composer-compact-with-prompt": "true" } : {})}
        />
      }
      label={label}
    >
      <FoldVerticalIcon />
    </SharedTooltipTrigger>
  );
}
