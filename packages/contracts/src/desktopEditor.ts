import * as Schema from "effect/Schema";
import { PositiveInt, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const DesktopEditorLocation = Schema.Struct({
  path: TrimmedNonEmptyString,
  line: Schema.optionalKey(PositiveInt),
  column: Schema.optionalKey(PositiveInt),
});
export type DesktopEditorLocation = typeof DesktopEditorLocation.Type;

export const DesktopEditorState = Schema.Struct({
  openFiles: Schema.Array(Schema.String),
  activeFile: Schema.NullOr(Schema.String),
  selection: Schema.NullOr(
    Schema.Struct({
      path: Schema.String,
      startLine: PositiveInt,
      startColumn: PositiveInt,
      endLine: PositiveInt,
      endColumn: PositiveInt,
      text: Schema.String,
      truncated: Schema.Boolean,
    }),
  ),
});
export type DesktopEditorState = typeof DesktopEditorState.Type;

export const DesktopEditorAction = Schema.Union([
  Schema.Struct({ type: Schema.Literal("inspect") }),
  Schema.Struct({ type: Schema.Literal("open"), location: DesktopEditorLocation }),
]);
export type DesktopEditorAction = typeof DesktopEditorAction.Type;

export const DesktopEditorResult = Schema.Union([
  Schema.Struct({ type: Schema.Literal("state"), state: DesktopEditorState }),
  Schema.Struct({ type: Schema.Literal("opened"), path: Schema.String }),
  Schema.Struct({ type: Schema.Literal("error"), message: Schema.String }),
]);
export type DesktopEditorResult = typeof DesktopEditorResult.Type;

export class DesktopEditorError extends Schema.TaggedError<DesktopEditorError>()(
  "DesktopEditorError",
  { message: Schema.String },
) {}
