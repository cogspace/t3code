import type { ScopedThreadRef } from "@t3tools/contracts";
import { useEffect, useId } from "react";
import { useRightPanelStore } from "~/rightPanelStore";

export function useCodeOssEditor(
  threadRef: ScopedThreadRef | null,
  workspace: string | undefined,
): void {
  const owner = useId();
  const threadId = threadRef?.threadId;
  const environmentId = threadRef?.environmentId;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the active chat with the native editor host while mounted
  useEffect(() => {
    const editor = window.desktopBridge?.codeOss;
    if (!editor || !threadId || !environmentId || !workspace) return;
    const off = editor.onOpen((targetThreadId) => {
      if (targetThreadId === threadId) {
        useRightPanelStore.getState().open({ threadId, environmentId }, "editor");
      }
    });
    void editor.setContext({ owner, thread: { threadId, workspace } }).catch(() => {});
    return () => {
      off();
      void editor.setContext({ owner, thread: null }).catch(() => {});
    };
  }, [owner, threadId, environmentId, workspace]);
}
