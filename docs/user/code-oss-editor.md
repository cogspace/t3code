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
