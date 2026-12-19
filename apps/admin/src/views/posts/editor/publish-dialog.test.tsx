import { NextIntlClientProvider } from "next-intl";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import fa from "../../../../messages/fa.json";

import { PublishDialog } from "./publish-dialog";

/** The publish dialog opens on the choice the inspector's publish row made (a picked time), or the schedule. */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

async function render(props: { scheduledAt: string | null; initialWhen?: "now" | "later"; initialAt?: string | null }) {
    const onConfirm = vi.fn().mockResolvedValue(true);
    await act(async () => {
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                <PublishDialog
                    open
                    onOpenChange={() => {}}
                    mode="publish"
                    path="/blog/first"
                    categories={[]}
                    warnings={[]}
                    onConfirm={onConfirm}
                    {...props}
                />
            </NextIntlClientProvider>,
        );
    });
    for (let tick = 0; tick < 20 && !document.querySelector("[data-testid=post-publish-confirm]"); tick += 1) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
        });
    }
    return onConfirm;
}

const checked = () => document.querySelector("[role=dialog] [aria-checked=true], [role=dialog] [data-checked]")?.textContent;

async function confirm() {
    await act(async () => {
        document.querySelector<HTMLButtonElement>("[data-testid=post-publish-confirm]")?.click();
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

describe("PublishDialog", () => {
    it("opens on «همین حالا» for a draft", async () => {
        const onConfirm = await render({ scheduledAt: null });
        expect(checked()).toBe(fa.PostEditor.publish.now);
        await confirm();
        expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ publishAt: null }));
    });

    it("opens on «زمان‌بندی» with the time picked in the inspector, and sends it", async () => {
        const at = "2099-01-02T08:00:00.000Z";
        const onConfirm = await render({ scheduledAt: null, initialWhen: "later", initialAt: at });
        expect(checked()).toBe(fa.PostEditor.publish.later);
        await confirm();
        const request = onConfirm.mock.calls[0]![0] as { publishAt: string };
        expect(Date.parse(request.publishAt)).toBe(Date.parse(at));
    });

    it("prefers the picked time over the current schedule", async () => {
        const at = "2099-03-04T10:30:00.000Z";
        const onConfirm = await render({ scheduledAt: "2099-01-02T08:00:00.000Z", initialWhen: "later", initialAt: at });
        await confirm();
        const request = onConfirm.mock.calls[0]![0] as { publishAt: string };
        expect(Date.parse(request.publishAt)).toBe(Date.parse(at));
    });
});
