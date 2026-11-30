import type { DesktopCodeOssSurface } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

import { render, stubGlobal } from "../../../test/render";
import { CodeOssPanel } from "./CodeOssPanel";
import "../../index.css";

it("keeps the native editor visible beside a focused popover", async () => {
  const setSurface = vi.fn(async (_surface: DesktopCodeOssSurface) => null);
  using _bridge = stubGlobal("desktopBridge", { codeOss: { setSurface } });
  await using screen = await render(
    <>
      <div
        style={{ position: "fixed", display: "flex", left: 300, top: 50, width: 240, height: 240 }}
      >
        <CodeOssPanel threadId="thread" workspace="/workspace" visible />
      </div>
      <div
        role="dialog"
        data-slot="popover-popup"
        style={{ position: "fixed", left: 360, top: 80 }}
      >
        <button type="button">Overlapping popover</button>
      </div>
      <div role="dialog" data-slot="popover-popup" style={{ position: "fixed", left: 10, top: 80 }}>
        <button type="button">Adjacent popover</button>
      </div>
    </>,
  );
  const surface = () => setSurface.mock.lastCall?.[0];
  await expect.poll(surface).toMatchObject({ workspace: "/workspace" });

  await screen.getByRole("button", { name: "Overlapping popover" }).click();
  await expect.poll(surface).not.toHaveProperty("workspace");

  await screen.getByRole("button", { name: "Adjacent popover" }).click();
  await expect.poll(surface).toMatchObject({ workspace: "/workspace" });
});
