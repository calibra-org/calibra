import type { Locator, Page, TestInfo } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { Clip } from "./ready";

/**
 * Evidence captures for the audits a person signs off (`docs/a11y-checklist.md`): each one is attached
 * to the test report, and also written to `$MK_AUDIT_DIR/<project>/<name>.png` when that variable is
 * set (a review run's screenshot folder). They are evidence, not baselines: nothing compares them.
 * `clip` (a page capture only) pins a viewport region, e.g. `heroStageClip`'s visible frame.
 */
export async function capture(
    target: Page | Locator,
    testInfo: TestInfo,
    name: string,
    options: { clip?: Clip; style?: string } = {},
): Promise<void> {
    const body = await target.screenshot({ animations: "allow", ...options } as Parameters<Page["screenshot"]>[0]);
    await testInfo.attach(`${name}.png`, { body, contentType: "image/png" });
    const dir = process.env.MK_AUDIT_DIR;
    if (!dir) return;
    const folder = join(dir, testInfo.project.name);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, `${name}.png`), body);
}
