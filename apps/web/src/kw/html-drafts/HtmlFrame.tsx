import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { HistoryIcon } from "lucide-react";
import {
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";

import { useOpenLink } from "~/browser/useOpenLink";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog";
import { toastManager } from "~/components/ui/toast";
import { useComposerHandleContext } from "~/composerHandleContext";
import type { Page, PageHistory, PageHost, PageSource } from "./page";
import { hidePage, pageId, showPage } from "./pagePool";

interface FrameProps {
  src: string;
  title: string;
  sandbox: PageSource["sandbox"];
  ref: RefObject<HTMLIFrameElement | null>;
  className?: string;
  style?: CSSProperties | undefined;
  inert?: boolean;
  "aria-hidden"?: true | undefined;
  allow?: string;
  loading?: "eager" | "lazy";
  onLoad?: (event: { readonly currentTarget: HTMLIFrameElement }) => void;
}

interface Props extends FrameProps {
  scope: string | undefined;
  threadRef?: ScopedThreadRef | undefined;
  revision?: string | undefined;
}

export function HtmlFrame({ scope, threadRef, revision, ...props }: Props) {
  if (!scope || props.src.startsWith("data:")) return <iframe {...props} sandbox={props.sandbox} />;
  return (
    <DraftFrame key={scope} scope={scope} threadRef={threadRef} revision={revision} {...props} />
  );
}

function DraftFrame(props: Props & { scope: string }) {
  const { scope, threadRef, revision, src, title, sandbox, allow, loading, ref } = props;
  const gt = useGT();
  const openLink = useOpenLink(threadRef);
  const composer = useComposerHandleContext();
  const [history, setHistory] = useState<PageHistory>();
  const slot = useRef<HTMLDivElement>(null);
  const page = useRef<Page>(null);
  const id = pageId(scope, threadRef, sandbox);

  const host: PageHost = {
    composer,
    openLink,
    onLoad: (frame) => props.onLoad?.({ currentTarget: frame }),
    onHistory: setHistory,
    onSaveFailed: () =>
      toastManager.add({
        type: "error",
        timeout: 0,
        title: gt`Could not save HTML changes`,
        description: gt`Local storage is unavailable or full. Try again after freeing space or allowing storage.`,
      }),
    onConflict: () =>
      toastManager.add({
        type: "warning",
        timeout: 0,
        title: gt`Another window changed this review. Your changes were saved separately.`,
      }),
  };
  const dress = (frame: HTMLIFrameElement) => {
    frame.title = title;
    frame.className = props.className ?? "";
    frame.style.cssText = "";
    Object.assign(frame.style, props.style);
    frame.inert = props.inert === true;
    frame.ariaHidden = props["aria-hidden"] ? "true" : null;
  };

  const show = useEffectEvent(
    (element: HTMLDivElement, identity: Pick<PageSource, "id" | "revision" | "src">) =>
      showPage({ ...identity, scope, threadRef, sandbox, allow, loading }, element, host, dress),
  );
  const ready = useEffectEvent((shown: Page) => shown.show(host));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- places the page's live iframe, which outlives this component, in the slot
  useLayoutEffect(() => {
    if (!slot.current) return;
    const shown = show(slot.current, { id, revision, src });
    page.current = shown;
    ref.current = shown.frame;
    ready(shown);
    return () => {
      page.current = null;
      ref.current = null;
      hidePage(shown);
    };
  }, [id, revision, src, ref]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mirrors props onto the iframe, which React does not own
  useLayoutEffect(() => {
    if (!page.current) return;
    page.current.setHost(host);
    dress(page.current.frame);
  });

  return (
    <>
      <div ref={slot} className="contents" />
      {history && !props.inert ? (
        <div className="absolute right-2 bottom-2">
          <Dialog>
            <DialogTrigger
              render={<Button variant="glass" size="icon-xs" aria-label={gt`Recover changes`} />}
            >
              <HistoryIcon />
            </DialogTrigger>
            <DialogPopup>
              <DialogHeader>
                <DialogTitle>{gt`Recover changes`}</DialogTitle>
                <DialogDescription>{gt`Allow this version of ${{ file: title }} to read a saved copy’s answers and attachments? Choose a copy only if you trust the file. Your current changes will be kept separately.`}</DialogDescription>
              </DialogHeader>
              <div className="flex max-h-64 flex-col gap-1 overflow-auto">
                {history.versions.map(({ id: version, time }) => (
                  <Button
                    key={version}
                    variant="outline"
                    onClick={() => void history.recover(version)}
                  >
                    {new Date(time).toLocaleString()}
                  </Button>
                ))}
              </div>
            </DialogPopup>
          </Dialog>
        </div>
      ) : null}
    </>
  );
}
