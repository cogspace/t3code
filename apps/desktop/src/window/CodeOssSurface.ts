// @effect-diagnostics nodeBuiltinImport:off -- Workbench bootstrap uses native Electron and its on-disk assets.
import * as NodeCrypto from "node:crypto";
import * as NodeEvents from "node:events";
import * as Schema from "effect/Schema";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import {
  session,
  WebContentsView,
  type BrowserWindow,
  type BrowserWindowConstructorOptions,
  type Session,
} from "electron";
import {
  DesktopEditorResult,
  type DesktopCodeOssSurface,
  type DesktopEditorAction,
  type DesktopEditorContext,
} from "@t3tools/contracts";
import { CODE_OSS_ACTIVATE_CHANNEL } from "../ipc/channels.ts";

const WORKBENCH_READY = "vscode:t3-workbench-ready";
const WORKBENCH_REQUEST = "vscode:t3-workbench-request";
const WORKBENCH_RESULT = "vscode:t3-workbench-result";
const decodeResult = Schema.decodeUnknownSync(DesktopEditorResult);
const changed = new NodeEvents.EventEmitter();

const workbenchRoot = NodePath.resolve(__dirname, "../../../vendor/code-oss/out");

export const codeOssSchemes = [
  ...["vscode-file", "vscode-remote-resource", "vscode-managed-remote-resource"].map((scheme) => ({
    scheme,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  })),
  {
    scheme: "vscode-webview",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      allowServiceWorkers: true,
      codeCache: true,
    },
  },
];

type Target = Extract<DesktopCodeOssSurface, { workspace: string }>;
type WorkbenchMain = {
  startEmbeddedCodeMain: (
    host: {
      session: Session;
      createWindow(options: BrowserWindowConstructorOptions): BrowserWindow;
      ownsWorkbenchProcess(processId: number): boolean;
    },
    argv: string[],
  ) => Promise<(workspace: string) => Promise<void>>;
};
type Host = {
  target: Target | null;
  view: WebContentsView | null;
  workspace: string | null;
  workbenchWorkspace: string | null;
  threadId: string | null;
  start: Promise<(workspace: string) => Promise<void>> | null;
  pending: Promise<void>;
};

let owner: BrowserWindow | undefined;
let host: Host | undefined;
let context: (DesktopEditorContext & { window: BrowserWindow }) | undefined;

export function setEditorContext(window: BrowserWindow, next: DesktopEditorContext): void {
  if (!next.thread && context?.owner !== next.owner) return;
  context = { ...next, window };
  changed.emit("change");
}

function awaitWorkbench(
  active: NonNullable<typeof context>,
  threadId: string,
  workspace: string,
): Promise<{ state: Host; view: WebContentsView }> {
  return new Promise((resolve, reject) => {
    const signal = AbortSignal.timeout(15_000);
    const cleanup = () => {
      changed.off("change", check);
      signal.removeEventListener("abort", timeout);
    };
    const timeout = () => {
      cleanup();
      reject(new Error("Code - OSS did not become ready for this workspace."));
    };
    const check = () => {
      if (context !== active || active.window.isDestroyed()) {
        cleanup();
        reject(new Error("The active T3 thread changed."));
        return;
      }
      const state = host;
      if (state?.threadId === threadId && state.workbenchWorkspace === workspace && state.view) {
        cleanup();
        resolve({ state, view: state.view });
      }
    };
    changed.on("change", check);
    signal.addEventListener("abort", timeout, { once: true });
    check();
  });
}

function insideWorkspace(workspace: string, filePath: string): boolean {
  const relative = NodePath.relative(workspace, filePath);
  return (
    relative !== ".." && !relative.startsWith(`..${NodePath.sep}`) && !NodePath.isAbsolute(relative)
  );
}

export async function runEditorAction(
  threadId: string,
  action: DesktopEditorAction,
): Promise<DesktopEditorResult> {
  const active = context;
  if (!active?.thread || active.thread.threadId !== threadId || active.window.isDestroyed()) {
    throw new Error("Open this thread in the local T3 desktop window first.");
  }
  const workspace = await NodeFSP.realpath(active.thread.workspace);
  if (action.type === "open") {
    const location = action.location;
    const requested = NodePath.resolve(active.thread.workspace, location.path);
    const path = await NodeFSP.realpath(requested).catch(() => null);
    if (!path || !(await NodeFSP.stat(path).catch(() => null))?.isFile()) {
      throw new Error(`File does not exist or is inaccessible: ${requested}`);
    }
    if (!insideWorkspace(workspace, path)) {
      throw new Error(`The file is outside this thread's workspace: ${requested}`);
    }
    action = { type: "open", location: { ...location, path } };
    if (context !== active) throw new Error("The active T3 thread changed.");
    active.window.webContents.send(CODE_OSS_ACTIVATE_CHANNEL, threadId);
  } else if (host?.threadId !== threadId || !host.view) {
    throw new Error("Open the Code - OSS Editor tab for this thread first.");
  }
  const { state, view } = await awaitWorkbench(active, threadId, workspace);
  const contents = view.webContents;
  if (contents.isDestroyed()) throw new Error("The Code - OSS workbench closed.");
  const requestId = NodeCrypto.randomUUID();
  const result = await new Promise<DesktopEditorResult>((resolve, reject) => {
    const signal = AbortSignal.timeout(8_000);
    const timeout = () => {
      cleanup();
      reject(new Error("Code - OSS did not answer the editor request."));
    };
    const cleanup = () => {
      signal.removeEventListener("abort", timeout);
      contents.ipc.removeListener(WORKBENCH_RESULT, receive);
    };
    const receive = (event: Electron.IpcMainEvent, id: unknown, value: unknown) => {
      if (id !== requestId || event.senderFrame !== contents.mainFrame) return;
      cleanup();
      try {
        resolve(decodeResult(value));
      } catch (error) {
        reject(error);
      }
    };
    contents.ipc.on(WORKBENCH_RESULT, receive);
    signal.addEventListener("abort", timeout, { once: true });
    try {
      contents.send(WORKBENCH_REQUEST, requestId, workspace, action);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
  if (context !== active || state.threadId !== threadId || state.workbenchWorkspace !== workspace) {
    throw new Error("The active editor workspace changed.");
  }
  return result;
}

export function codeOssAvailable(platform: NodeJS.Platform): boolean {
  return (
    platform === "linux" &&
    NodeFS.existsSync(NodePath.join(workbenchRoot, "vs/code/electron-main/main.js"))
  );
}

function createWorkbenchWindow(
  window: BrowserWindow,
  state: Host,
  codeSession: Session,
  options: BrowserWindowConstructorOptions,
): BrowserWindow {
  if (state.view !== null) throw new Error("The Editor tab already has a workbench.");
  const view = new WebContentsView({
    webPreferences: { ...options.webPreferences, session: codeSession },
  });
  state.view = view;
  view.setVisible(false);
  window.contentView.addChildView(view);
  const contents = view.webContents;
  contents.on("did-start-navigation", ({ isMainFrame, isSameDocument }) => {
    if (!isMainFrame || isSameDocument) return;
    state.workbenchWorkspace = null;
    changed.emit("change");
  });
  contents.ipc.on(WORKBENCH_READY, (event, workspace: unknown) => {
    if (event.senderFrame !== contents.mainFrame || typeof workspace !== "string") return;
    state.workbenchWorkspace = workspace;
    changed.emit("change");
  });
  window.once("closed", () => {
    if (!contents.isDestroyed()) contents.close();
  });

  return new Proxy(window, {
    get(target, key) {
      switch (key) {
        case "webContents":
          return contents;
        case "loadURL":
          return contents.loadURL.bind(contents);
        case "focus":
          return () => contents.focus();
        case "setTitle":
        case "setTitleBarOverlay":
        case "setBounds":
        case "show":
        case "hide":
        case "maximize":
        case "minimize":
        case "restore":
        case "setFullScreen":
        case "setMenuBarVisibility":
          return () => {};
        case "close":
        case "destroy":
          return () => view.setVisible(false);
        default: {
          const value: unknown = Reflect.get(target, key, target);
          return typeof value === "function" ? value.bind(target) : value;
        }
      }
    },
  });
}

async function startCodeOss(
  window: BrowserWindow,
  state: Host,
  workspace: string,
  stateDir: string,
) {
  const profile = NodePath.join(stateDir, "embedded-code-oss");
  const user = NodePath.join(profile, "user-data", "User");
  await NodeFSP.mkdir(user, { recursive: true });
  await Promise.all([
    NodeFSP.writeFile(NodePath.join(profile, "argv.json"), "{}\n", { flag: "wx" }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "EEXIST") throw error;
      },
    ),
    NodeFSP.writeFile(
      NodePath.join(user, "settings.json"),
      JSON.stringify({
        "chat.disableAIFeatures": true,
        "workbench.startupEditor": "none",
        "workbench.secondarySideBar.defaultVisibility": "hidden",
        "window.customTitleBarVisibility": "never",
        "window.titleBarStyle": "native",
        "window.menuBarVisibility": "toggle",
        "window.restoreWindows": "none",
      }),
      { flag: "wx" },
    ).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error;
    }),
  ]);

  process.env.VSCODE_DEV = "1";
  process.env.VSCODE_PORTABLE = profile;
  const codeSession = session.fromPartition("persist:t3-code-oss-workbench");
  const url = (relative: string) =>
    NodeURL.pathToFileURL(NodePath.join(workbenchRoot, relative)).href;
  const bootstrap = (await import(url("bootstrap-esm.js"))) as { bootstrapESM(): Promise<void> };
  await bootstrap.bootstrapESM();
  const main = (await import(url("vs/code/electron-main/main.js"))) as WorkbenchMain;
  return main.startEmbeddedCodeMain(
    {
      session: codeSession,
      createWindow: (options) => createWorkbenchWindow(window, state, codeSession, options),
      ownsWorkbenchProcess(processId) {
        const contents = state.view?.webContents;
        return !!contents && !contents.isDestroyed() && contents.mainFrame.processId === processId;
      },
    },
    [
      process.execPath,
      workbenchRoot,
      "--user-data-dir",
      profile,
      "--extensions-dir",
      NodePath.join(profile, "extensions"),
      "--shared-data-dir",
      NodePath.join(profile, "shared-data"),
      "--disable-updates",
      "--new-window",
      workspace,
    ],
  );
}

async function renderSurface(window: BrowserWindow, state: Host, stateDir: string) {
  const target = state.target;
  if (!target || window.isDestroyed()) {
    state.view?.setVisible(false);
    return;
  }
  const workspace = await NodeFSP.realpath(target.workspace);
  if (!(await NodeFSP.stat(workspace)).isDirectory()) throw new Error("Select a local folder.");
  if (!state.start) {
    state.start = startCodeOss(window, state, workspace, stateDir);
    await state.start;
  } else {
    const open = await state.start;
    if (workspace !== state.workspace) await open(workspace);
  }
  state.workspace = workspace;
  state.threadId = target.threadId;
  changed.emit("change");
  if (state.target !== target) return;
  const view = state.view;
  if (view === null || view.webContents.isDestroyed()) throw new Error("Code - OSS did not open.");
  const zoom = window.webContents.getZoomFactor();
  const { x, y, width, height } = target.bounds;
  view.setBounds({
    x: Math.ceil(x * zoom),
    y: Math.ceil(y * zoom),
    width: Math.max(1, Math.floor(width * zoom)),
    height: Math.max(1, Math.floor(height * zoom)),
  });
  view.setVisible(true);
}

export async function setCodeOssSurface(
  window: BrowserWindow,
  input: DesktopCodeOssSurface,
  environment: { readonly platform: NodeJS.Platform; readonly stateDir: string },
): Promise<void> {
  if (!codeOssAvailable(environment.platform))
    throw new Error("Build the in-tree Code - OSS first.");
  if (owner && owner !== window) throw new Error("The Editor belongs to another T3 window.");
  owner = window;
  const state = (host ??= {
    target: null,
    view: null,
    workspace: null,
    workbenchWorkspace: null,
    threadId: null,
    start: null,
    pending: Promise.resolve(),
  });
  if ("workspace" in input) {
    if (!NodePath.isAbsolute(input.workspace))
      throw new Error("Select an absolute workspace path.");
    state.target = input;
  } else {
    if (state.target?.owner !== input.owner) return;
    state.target = null;
  }
  const render = state.pending.then(() => renderSurface(window, state, environment.stateDir));
  state.pending = render.catch(() => {});
  return render;
}
