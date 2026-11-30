// @effect-diagnostics nodeBuiltinImport:off -- This desktop boundary owns native child processes and prepares their portable profiles.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import { app, type BrowserWindow } from "electron";
import type { DesktopCodeOssSurface } from "@t3tools/contracts";

const exec = NodeUtil.promisify(NodeChildProcess.execFile);
type VisibleSurface = Extract<DesktopCodeOssSurface, { workspace: string }>;
type Editor = { process: NodeChildProcess.ChildProcess; windowId: string };
type Host = {
  active: VisibleSurface | null;
  shown: Editor | null;
  editors: Map<string, Editor>;
  pending: Promise<void>;
};

const hosts = new WeakMap<BrowserWindow, Host>();

export function codeOssAvailable(platform: NodeJS.Platform): boolean {
  return (
    platform === "linux" &&
    Boolean(process.env.DISPLAY) &&
    NodePath.isAbsolute(process.env.T3_CODE_OSS_EXECUTABLE ?? "") &&
    app.commandLine.getSwitchValue("ozone-platform") === "x11"
  );
}

async function xdotool(...args: string[]): Promise<string> {
  const { stdout } = await exec("xdotool", args, { timeout: 20_000 });
  return stdout.trim();
}

function hostFor(window: BrowserWindow): Host {
  const existing = hosts.get(window);
  if (existing) return existing;

  const host: Host = {
    active: null,
    shown: null,
    editors: new Map(),
    pending: Promise.resolve(),
  };
  hosts.set(window, host);
  window.once("closed", () => {
    host.active = null;
    for (const editor of host.editors.values()) editor.process.kill();
  });
  return host;
}

async function startEditor(workspace: string, parentId: string, stateDir: string): Promise<Editor> {
  const executable = process.env.T3_CODE_OSS_EXECUTABLE;
  if (!executable) throw new Error("T3_CODE_OSS_EXECUTABLE is missing.");
  const key = NodeCrypto.createHash("sha256").update(workspace).digest("hex").slice(0, 20);
  const profile = NodePath.join(stateDir, "code-oss", key);
  await NodeFSP.mkdir(NodePath.join(profile, "user-data", "User"), { recursive: true });
  await NodeFSP.writeFile(
    NodePath.join(profile, "user-data", "User", "settings.json"),
    JSON.stringify(
      {
        "chat.disableAIFeatures": true,
        "workbench.startupEditor": "none",
        "window.titleBarStyle": "native",
        "window.menuBarVisibility": "toggle",
        "workbench.secondarySideBar.defaultVisibility": "hidden",
        "window.customTitleBarVisibility": "never",
      },
      null,
      2,
    ),
    { flag: "wx" },
  ).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "EEXIST") throw error;
  });

  const env: NodeJS.ProcessEnv = { ...process.env, VSCODE_PORTABLE: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VSCODE_IPC_HOOK_CLI;
  const child = NodeChildProcess.spawn(
    "setpriv",
    [
      "--pdeathsig",
      "TERM",
      "--",
      executable,
      "--ozone-platform=x11",
      "--new-window",
      "--skip-welcome",
      "--skip-release-notes",
      workspace,
    ],
    { cwd: workspace, env, stdio: "ignore" },
  );
  try {
    await new Promise<void>((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", reject);
    });
    const result = await xdotool(
      "search",
      "--sync",
      "--onlyvisible",
      "--all",
      "--limit",
      "1",
      "--pid",
      String(child.pid),
      "--class",
      "^code-oss$",
    );
    if (!/^\d+$/.test(result) || child.exitCode !== null || child.signalCode !== null) {
      throw new Error("The Code - OSS launcher must exec the desktop process.");
    }
    await xdotool("windowreparent", result, parentId, "windowunmap", result);
    return { process: child, windowId: result };
  } catch (error) {
    child.kill();
    throw error;
  }
}

async function renderSurface(window: BrowserWindow, host: Host, stateDir: string): Promise<void> {
  const target = host.active;
  const workspace = target ? await NodeFSP.realpath(target.workspace).catch(() => null) : null;
  const previous = host.shown;
  if (previous && (!workspace || previous !== host.editors.get(workspace))) {
    host.shown = null;
    await xdotool("windowunmap", previous.windowId).catch(() => {});
  }
  if (target === null || window.isDestroyed()) return;
  if (workspace === null || !(await NodeFSP.stat(workspace)).isDirectory()) {
    throw new Error("The editor needs an existing local folder.");
  }

  const parentId = String(window.getNativeWindowHandle().readUInt32LE(0));
  let editor = host.editors.get(workspace);
  if (!editor) {
    if ((await xdotool("getwindowpid", parentId)) !== String(process.pid)) {
      throw new Error("Start the T3 Code desktop app with --ozone-platform=x11.");
    }
    editor = await startEditor(workspace, parentId, stateDir);
    if (window.isDestroyed()) {
      editor.process.kill();
      return;
    }
    host.editors.set(workspace, editor);
    const started = editor;
    editor.process.once("exit", () => {
      if (host.editors.get(workspace) === started) host.editors.delete(workspace);
      if (host.shown === started) host.shown = null;
    });
  }
  const { stdout: frameExtents } = await exec("xprop", ["-id", parentId, "_GTK_FRAME_EXTENTS"], {
    timeout: 2_000,
  });
  const current = host.active;
  if (current?.owner !== target.owner || current.workspace !== target.workspace) return;

  // GTK client-side shadows are part of the parent X window, outside Chromium's viewport.
  const frame = / = (\d+), \d+, (\d+), \d+/.exec(frameExtents);
  const left = Number(frame?.[1] ?? 0);
  const top = Number(frame?.[2] ?? 0);
  const { x, y, width, height, scale } = current.bounds;
  const pixelLeft = Math.ceil(x * scale);
  const pixelTop = Math.ceil(y * scale);
  const id = editor.windowId;
  const size = (value: number) => String(Math.max(1, value));
  await xdotool(
    "windowmove",
    id,
    String(left + pixelLeft),
    String(top + pixelTop),
    "windowsize",
    id,
    size(Math.floor((x + width) * scale) - pixelLeft),
    size(Math.floor((y + height) * scale) - pixelTop),
    "windowmap",
    id,
    "windowraise",
    id,
  );
  host.shown = editor;
}

export async function setCodeOssSurface(
  window: BrowserWindow,
  input: DesktopCodeOssSurface,
  environment: { readonly platform: NodeJS.Platform; readonly stateDir: string },
): Promise<void> {
  if (!codeOssAvailable(environment.platform)) throw new Error("The native editor is unavailable.");
  const host = hostFor(window);
  if ("workspace" in input) {
    if (!NodePath.isAbsolute(input.workspace))
      throw new Error("The editor needs an absolute workspace path.");
    host.active = input;
  } else {
    if (input.owner !== host.active?.owner) return;
    host.active = null;
  }
  const render = host.pending.then(() => renderSurface(window, host, environment.stateDir));
  host.pending = render.catch(() => {});
  return render;
}
