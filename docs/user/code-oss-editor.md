# Code - OSS Editor tab

In the Linux desktop app, the Editor tab opens a Code - OSS desktop workbench for the active thread's local folder. For a worktree-backed thread, that folder is its worktree. The tab includes Explorer, the editor, and the built-in terminal. Its separate Code - OSS profile starts with AI features disabled. Workspace Trust still applies.

## Enable the Editor tab

Use a local Code - OSS build and install `xdotool`, `xprop`, and `setpriv` (from util-linux). The desktop launcher must replace itself with the Code - OSS desktop process so T3 can find its window. For Arch's Code - OSS package, use the included launcher. Override `T3_CODE_OSS_ELECTRON` and `T3_CODE_OSS_ENTRY` if the package uses other paths.

From the fork checkout, run:

```sh
T3_CODE_OSS_EXECUTABLE="$PWD/apps/desktop/scripts/launch-code-oss.sh" pnpm run dev:desktop
```

In a local thread, open the right panel and choose **+ → Editor**. Maximize the panel from its toolbar when you want more room. Switching tabs hides the editor. Reopening it in the same folder brings back its existing window while T3 is running.

The feature uses X11 child windows and also works under XWayland. The fork's development launcher selects X11 when the feature is enabled. For a packaged build, start the desktop executable with `--ozone-platform=x11` and set `T3_CODE_OSS_EXECUTABLE` to the absolute launcher path. Web, mobile, and remote project folders do not offer the tab.
