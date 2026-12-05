import { expect, type Page, test, type TestInfo } from "@playwright/test";

import { HIDE_HEADER, heroStageClip, openReady } from "./ready";

/**
 * The hero motion's ACCEPTANCE probes (PLAN §4 P3): the story walks to its hold and replays, a pause
 * freezes the frame mid-beat, the control works from the keyboard, and reduced motion and Save-Data
 * show the final state with the control hidden. The `@visual` block pins one frame per timeline point
 * (§3.2's t ≈ 0, 3.6, 5.0, 7.5, 9.8 s as the steps they land on): each is caught by pausing on its
 * step, so the baseline never depends on how fast the runner is. Each frame is clipped to the part of
 * the stage on screen with the header hidden (`heroStageClip`): at 768–1295 the stage is wider than
 * the viewport, and a locator capture would add the cropped-off canvas and whatever sits over it.
 */

const hero = (page: Page) => page.locator("[data-hero]");
const control = (page: Page) => page.locator("[data-hero-control]");
/** Whether the run is the reduced-motion project (decided before opening: the control never wakes there). */
const isReduced = (testInfo: TestInfo) => testInfo.project.use.reducedMotion === "reduce";
/** The full story runs from 1024 up; below it the story holds after S3 (§3.2). */
const isShort = (page: Page) => (page.viewportSize()?.width ?? 0) < 1024;

/** Opens `/` and waits for the director to take the control (idle time, then its own chunk). */
async function openPlaying(page: Page) {
    await openReady(page);
    await expect(control(page)).toBeEnabled();
}

/** Pauses with the pointer moved off the pill, so its own hover fade is not read as motion. */
async function pause(page: Page) {
    await control(page).click();
    await page.mouse.move(8, 8);
    await expect(control(page)).toHaveText("ادامه");
}

/**
 * Pauses the moment the director sets `step`, from inside the page (a MutationObserver presses the
 * control in the same task), so a step that lasts 300ms is never missed between two polls.
 */
async function pauseOn(page: Page, step: string) {
    await page.evaluate(
        (target) =>
            new Promise<void>((resolve) => {
                const root = document.querySelector<HTMLElement>("[data-hero]")!;
                const check = () => {
                    if (root.dataset.step !== target) return;
                    observer.disconnect();
                    document.querySelector<HTMLButtonElement>("[data-hero-control]")!.click();
                    resolve();
                };
                const observer = new MutationObserver(check);
                observer.observe(root, { attributes: true, attributeFilter: ["data-step"] });
                check();
            }),
        step,
    );
    await page.mouse.move(8, 8);
    await expect(control(page)).toHaveText("ادامه");
}

test.describe("hero motion", () => {
    test("plays once to the hold, offers a replay, and the replay starts over from S1", async ({ page }, testInfo) => {
        test.skip(isReduced(testInfo), "reduced motion has no story");
        await openPlaying(page);
        await expect(hero(page)).toHaveAttribute("data-step", /.+/, { timeout: 6_000 });
        await expect(hero(page)).toHaveAttribute("data-step", "end", { timeout: 12_000 });
        await expect(control(page)).toHaveText("پخش دوباره");
        await expect(control(page)).toHaveAccessibleName("پخش دوباره انیمیشن پنل نمونه");
        await control(page).click();
        await expect(hero(page)).not.toHaveAttribute("data-step", /.+/);
        await expect(control(page)).toHaveText("توقف");
        await expect(hero(page)).toHaveAttribute("data-step", /^s1b?$/, { timeout: 2_000 });
    });

    test("a pause freezes the frame mid-beat, and resuming carries on", async ({ page }, testInfo) => {
        test.skip(isReduced(testInfo), "reduced motion has no story");
        await openPlaying(page);
        await pauseOn(page, "s3");
        await page.waitForTimeout(200);
        const frame = page.locator(".mk-hero-stage");
        const first = await frame.screenshot();
        await page.waitForTimeout(1_000);
        expect((await frame.screenshot()).equals(first)).toBe(true);
        await expect(hero(page)).toHaveAttribute("data-step", "s3");
        await control(page).click();
        await expect(hero(page)).toHaveAttribute("data-step", /^(s3b|s4|end)$/, { timeout: 2_000 });
    });

    test("a pause during the entrance still lets the frame finish fading in", async ({ page }, testInfo) => {
        test.skip(isReduced(testInfo), "reduced motion has no entrance");
        await openPlaying(page);
        await pause(page);
        await page.waitForTimeout(3_000);
        await expect(page.locator(".mk-hero-app")).toHaveCSS("opacity", "1");
        await expect(hero(page)).not.toHaveAttribute("data-step", /.+/);
    });

    test("the control works from the keyboard and its name, not aria-pressed, carries the state", async ({ page }, testInfo) => {
        test.skip(isReduced(testInfo), "reduced motion hides the control");
        await openPlaying(page);
        await control(page).focus();
        await expect(control(page)).toHaveAccessibleName("توقف انیمیشن پنل نمونه");
        await expect(control(page)).not.toHaveAttribute("aria-pressed");
        await page.keyboard.press("Space");
        await expect(control(page)).toHaveAccessibleName("ادامه انیمیشن پنل نمونه");
        await expect(control(page)).not.toHaveAttribute("aria-pressed");
        await page.keyboard.press("Enter");
        await expect(control(page)).toHaveAccessibleName("توقف انیمیشن پنل نمونه");
    });

    test("reduced motion shows the final state with the control hidden and no story", async ({ page }, testInfo) => {
        test.skip(!isReduced(testInfo), "the reduced-motion project only");
        await openReady(page);
        await page.waitForTimeout(1_500);
        await expect(hero(page)).not.toHaveAttribute("data-step", /.+/);
        await expect(control(page)).toHaveCSS("visibility", "hidden");
        const kpi = page.locator(".mk-hero-app .text-kpi").first().locator("[data-v='after']");
        await expect(kpi).toHaveCSS("opacity", "1");
    });

    test("Save-Data shows the final state with the control hidden", async ({ page }, testInfo) => {
        test.skip(isReduced(testInfo), "reduced motion settles the gate before Save-Data is read");
        await page.addInitScript(() => {
            Object.defineProperty(navigator, "connection", { value: { saveData: true }, configurable: true });
        });
        await openReady(page);
        await expect(page.locator("html")).toHaveAttribute("data-save-data", "", { timeout: 3_000 });
        const moving = await page.evaluate(
            () =>
                document
                    .querySelector("[data-hero]")!
                    .getAnimations({ subtree: true })
                    .filter((animation) => animation instanceof CSSTransition).length,
        );
        expect(moving, "Save-Data snaps to the final state; no beat transitions").toBe(0);
        await expect(control(page)).toHaveCSS("visibility", "hidden");
        const kpi = page.locator(".mk-hero-app .text-kpi").first().locator("[data-v='after']");
        await expect(kpi).toHaveCSS("opacity", "1");
        await page.waitForTimeout(4_000);
        await expect(hero(page)).not.toHaveAttribute("data-step", /.+/);
    });
});

test.describe("hero timeline @visual", () => {
    /** Each point of the timeline, as the step it lands on; the short story has no S5b. */
    const points = [
        { name: "t0-calm", step: null },
        { name: "t3.6-s1b", step: "s1b" },
        { name: "t5.0-s3", step: "s3" },
        { name: "t7.5-s5b", step: "s5b" },
        { name: "t9.8-end", step: "end" },
    ] as const;

    for (const point of points) {
        test(point.name, async ({ page }, testInfo) => {
            test.skip(isReduced(testInfo), "reduced motion has no timeline (its final state is the hero baseline)");
            await openPlaying(page);
            test.skip(point.step === "s5b" && isShort(page), "the short story stops after S3");
            if (point.step === null) {
                await pause(page);
                await page.waitForTimeout(3_000);
            } else if (point.step === "end") {
                await expect(hero(page)).toHaveAttribute("data-step", "end", { timeout: 12_000 });
            } else {
                await pauseOn(page, point.step);
            }
            await page.addStyleTag({ content: HIDE_HEADER });
            const clip = await heroStageClip(page);
            await expect(page).toHaveScreenshot(`hero-${point.name}.png`, { clip });
        });
    }
});
