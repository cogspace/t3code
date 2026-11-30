# Code - OSS Editor tab

The Linux desktop development build can host the Code - OSS workbench in the Editor tab. The desktop workbench includes Explorer, the editor, and the integrated terminal. It uses its own Electron session and profile, with Code - OSS AI features disabled by default. Workspace Trust still applies.

## Build and open the workbench

The Code - OSS source is checked into `vendor/code-oss` at upstream release 1.138.0. Build its development workbench with its own Node.js and npm toolchain. Node.js 24 is required.

```sh
cd vendor/code-oss
npm ci
npm run transpile-client
npm run build-fast-extensions
cd ../..
pnpm run dev:desktop
```

In a local thread, open the right panel and choose **+ → Editor**. Maximize the panel when you want more room. The Editor follows the folder or worktree of the active thread.

This source build runs in a native Electron view in T3's window. The native view uses the desktop workbench and its local services. The Editor tab is currently available in the Linux development build with compiled Code - OSS sources present.

## Open a file or share a selection

File links in chat open in the Editor when the file is in the active local workspace. If a link points to a file from another branch, open the checkout that contains it before following the link.

Ask the agent to open a file or a specific line, or select text in the Editor and ask about your selection. The agent can use `editor_open` and `editor_context` while your thread is open in the local desktop app. It can see the open workspace files, the active file, and the selected text, including unsaved edits.

## Install extensions

Open **Extensions** in the workbench to browse the Open VSX Registry. You can also run **Extensions: Install from VSIX** from the workbench's command palette. The embedded editor has its own extension profile, so extensions installed in another editor need to be installed here too.
