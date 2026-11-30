import {
  DesktopEditorError,
  DesktopEditorLocation,
  DesktopEditorState,
  OrchestratorMcpFailure,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as DesktopBrowserChannel from "../../../preview/DesktopBrowserChannel.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";

const dependencies = [
  McpInvocationContext.McpInvocationContext,
  DesktopBrowserChannel.DesktopBrowserChannel,
];
const failure = Schema.Union([DesktopEditorError, OrchestratorMcpFailure]);

const EditorOpen = Tool.make("editor_open", {
  description:
    "Open an existing file in this thread's integrated Code - OSS editor in the local T3 desktop window. Use a workspace-relative or absolute path inside this workspace, optionally with a 1-based line and column.",
  parameters: DesktopEditorLocation,
  success: Schema.Struct({ path: Schema.String }),
  failure,
  failureMode: "return",
  dependencies: [...dependencies, ThreadManagementService.ThreadManagementService],
})
  .annotate(Tool.Title, "Open file in integrated editor")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const EditorContext = Tool.make("editor_context", {
  description:
    "Read this thread's integrated Code - OSS editor context in the local T3 desktop window. Returns open file paths, the active file, and the current selection with 1-based lines and columns and live text including unsaved changes.",
  success: DesktopEditorState,
  failure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "Read integrated editor context")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const EditorToolkit = Toolkit.make(EditorOpen, EditorContext);

const callerEditor = Effect.gen(function* () {
  const scope = yield* McpInvocationContext.McpInvocationContext;
  const { thread } = yield* McpInvocationContext.requireThreadScope(scope, "The integrated editor");
  const { editor } = yield* DesktopBrowserChannel.DesktopBrowserChannel;
  return { editor, threadId: thread.threadId };
});

const unexpected = (result: { type: string; message?: string }) =>
  new DesktopEditorError({ message: result.message ?? "Unexpected integrated editor response." });

export const layer = McpToolAccess.toLayer(EditorToolkit, {
  editor_open: McpToolAccess.actsAsCaller((location) =>
    Effect.gen(function* () {
      const { editor, threadId } = yield* callerEditor;
      const result = yield* editor(threadId, { type: "open", location });
      return result.type === "opened" ? { path: result.path } : yield* unexpected(result);
    }),
  ),
  editor_context: McpToolAccess.readsAsCaller(() =>
    Effect.gen(function* () {
      const { editor, threadId } = yield* callerEditor;
      const result = yield* editor(threadId, { type: "inspect" });
      return result.type === "state" ? result.state : yield* unexpected(result);
    }),
  ),
});
