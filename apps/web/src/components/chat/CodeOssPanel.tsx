import { T } from "gt-react";
import { useEffect, useId, useRef, useState } from "react";
import { observeResize } from "~/lib/observeResize";

export function CodeOssPanel({
  workspace,
  threadId,
  visible,
}: {
  readonly threadId: string;
  readonly workspace: string | undefined;
  readonly visible: boolean;
}) {
  const owner = useId();
  const slot = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<{ workspace: string; error: string | null } | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the native child window aligned to the visible editor slot
  useEffect(() => {
    const bridge = window.desktopBridge?.codeOss;
    const element = slot.current;
    if (!bridge || !element || !workspace || !visible) return;

    let disposed = false;
    let frame = 0;
    let previous = "";
    const publish = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const rect = element.getBoundingClientRect();
        const resizeHandle = element
          .closest("[data-preview-panel-mode]")
          ?.querySelector(":scope > [data-right-panel-resize-handle]");
        // The native child sits above the renderer, including the divider's pointer hit area.
        const x = Math.max(0, rect.left, resizeHandle?.getBoundingClientRect().right ?? 0);
        const y = Math.max(0, rect.top);
        const width = Math.min(window.innerWidth, rect.right) - x;
        const height = Math.min(window.innerHeight, rect.bottom) - y;
        const scale = window.devicePixelRatio;
        const focusedPopup = document.activeElement?.closest(
          '[role="menu"], [role="dialog"], [role="alertdialog"]',
        );
        if (
          width <= 0 ||
          height <= 0 ||
          document.visibilityState === "hidden" ||
          (focusedPopup && !focusedPopup.contains(element))
        ) {
          if (!previous) return;
          previous = "";
          void bridge.setSurface({ owner }).catch(() => {});
          return;
        }
        const layout = `${x}:${y}:${width}:${height}:${scale}`;
        if (layout === previous) return;
        previous = layout;
        const finish = (error: string | null) => {
          if (!disposed) setStatus({ workspace, error });
        };
        void bridge
          .setSurface({ owner, workspace, threadId, bounds: { x, y, width, height, scale } })
          .then(finish, (cause: unknown) =>
            finish(cause instanceof Error ? cause.message : String(cause)),
          );
      });
    };

    const stopObserving = observeResize(element, publish);
    window.addEventListener("resize", publish);
    document.addEventListener("visibilitychange", publish);
    document.addEventListener("focusin", publish);
    document.addEventListener("transitionend", publish);
    publish();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      stopObserving();
      window.removeEventListener("resize", publish);
      document.removeEventListener("visibilitychange", publish);
      document.removeEventListener("focusin", publish);
      document.removeEventListener("transitionend", publish);
      void bridge.setSurface({ owner }).catch(() => {});
    };
  }, [owner, threadId, visible, workspace]);

  return (
    <div ref={slot} data-code-oss-panel className="relative flex min-h-0 flex-1 bg-background">
      {!workspace ? (
        <p className="m-auto px-4 text-center text-sm text-muted-foreground">
          <T>The editor is available for local folders in the configured desktop app.</T>
        </p>
      ) : status?.workspace !== workspace ? (
        <p role="status" className="m-auto text-sm text-muted-foreground">
          <T>Starting Code - OSS…</T>
        </p>
      ) : status.error ? (
        <p role="alert" className="m-auto px-4 text-center text-sm text-muted-foreground">
          {status.error}
        </p>
      ) : null}
    </div>
  );
}
