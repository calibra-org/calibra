import { NextIntlClientProvider } from "next-intl";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AdminDeliverySlotConfig, AdminDeliverySlotConfigInput } from "#/lib/queries/shipping";

import en from "../../../../messages/en.json";
import fa from "../../../../messages/fa.json";

vi.mock("#/components/ui/toast", () => ({ toast: { add: vi.fn() } }));

const { DeliverySlotsEditor } = await import("./delivery-slots-dialog");

/** React only flushes `act` batches synchronously when this flag is set. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CONFIG: AdminDeliverySlotConfig = {
    shipping_method_id: 3,
    timezone: "Asia/Tehran",
    configured: true,
    enabled: true,
    delivery_days: [1, 2, 3, 4, 6, 7],
    lead_time_minutes: 120,
    same_day_cutoff: null,
    days_ahead: 7,
    day_surcharges: {},
    closed_dates: [],
    windows: [
        { id: 11, starts_at: "09:00", ends_at: "13:00", capacity: null, surcharge: 0, position: 0 },
        { id: 12, starts_at: "13:00", ends_at: "17:00", capacity: 5, surcharge: 0, position: 1 },
        { id: 13, starts_at: "17:00", ends_at: "21:00", capacity: null, surcharge: 100_000, position: 2 },
    ],
    updated_at: null,
};

const ROW_HEIGHT = 40;
let container: HTMLDivElement;
let root: Root;

/** jsdom has no layout; give each sortable row a rect from its index so ↑/↓ find neighbours. */
function stubLayout() {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
        const row = this.closest("[data-sortable-id]");
        const siblings = row?.parentElement ? Array.from(row.parentElement.children) : [];
        const index = row === null ? 0 : siblings.indexOf(row);
        const top = index * ROW_HEIGHT;
        return {
            x: 0,
            y: top,
            top,
            left: 0,
            right: 300,
            bottom: top + ROW_HEIGHT,
            width: 300,
            height: ROW_HEIGHT,
            toJSON: () => ({}),
        } as DOMRect;
    });
}

beforeEach(() => {
    stubLayout();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
});

function render(locale: "fa" | "en", onSubmit: (payload: AdminDeliverySlotConfigInput) => void, config = CONFIG) {
    act(() =>
        root.render(
            <NextIntlClientProvider locale={locale} messages={locale === "fa" ? fa : en} timeZone="Asia/Tehran">
                <DeliverySlotsEditor formId="slots" config={config} onSubmit={onSubmit} />
            </NextIntlClientProvider>,
        ),
    );
}

function submit() {
    const form = container.querySelector("form")!;
    act(() => {
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
}

function moveHandles(): HTMLButtonElement[] {
    return Array.from(container.querySelectorAll<HTMLButtonElement>("button[aria-label^='Move']"));
}

async function key(target: HTMLElement, code: string) {
    await act(async () => {
        target.dispatchEvent(new KeyboardEvent("keydown", { code, key: code, bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

function setInput(input: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
        setter.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

/** Opens a `TimePicker` by its trigger id, types `value` into its dialog and applies it. */
async function pickTime(id: string, value: string) {
    await act(async () => {
        container.querySelector<HTMLButtonElement>(`#${id}`)!.click();
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const dialog = document.querySelector<HTMLElement>("[role='dialog']")!;
    setInput(dialog.querySelector<HTMLInputElement>("input")!, value);
    await act(async () => {
        Array.from(dialog.querySelectorAll("button"))
            .find((b) => b.textContent === "Apply")!
            .click();
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

describe("DeliverySlotsEditor", () => {
    it("renders one sortable row per window with Saturday-first weekday chips", () => {
        render("fa", vi.fn());
        expect(container.querySelectorAll("[data-sortable-id]")).toHaveLength(3);
        const chips = Array.from(container.querySelectorAll<HTMLButtonElement>("button[aria-pressed]"));
        expect(chips.map((chip) => chip.textContent)).toEqual([
            "شنبه",
            "یکشنبه",
            "دوشنبه",
            "سه‌شنبه",
            "چهارشنبه",
            "پنجشنبه",
            "جمعه",
        ]);
        expect(chips.find((chip) => chip.textContent === "جمعه")?.getAttribute("aria-pressed")).toBe("false");
    });

    it("saves windows in the dragged order", async () => {
        const onSubmit = vi.fn();
        render("en", onSubmit);
        const handle = moveHandles()[0]!;
        handle.focus();
        await key(handle, "Space");
        await key(handle, "ArrowDown");
        await key(handle, "Space");
        submit();
        expect(onSubmit).toHaveBeenCalledTimes(1);
        const payload = onSubmit.mock.calls[0]![0] as AdminDeliverySlotConfigInput;
        expect(payload.windows.map((w) => w.id)).toEqual([12, 11, 13]);
    });

    it("adds and removes windows", () => {
        const onSubmit = vi.fn();
        render("en", onSubmit);
        const add = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Add window")!;
        act(() => add.click());
        expect(container.querySelectorAll("[data-sortable-id]")).toHaveLength(4);
        const remove = container.querySelector<HTMLButtonElement>("button[aria-label='Remove window 13:00–17:00']")!;
        act(() => remove.click());
        submit();
        const payload = onSubmit.mock.calls[0]![0] as AdminDeliverySlotConfigInput;
        expect(payload.windows).toEqual([
            { id: 11, starts_at: "09:00", ends_at: "13:00", capacity: null, surcharge: 0 },
            { id: 13, starts_at: "17:00", ends_at: "21:00", capacity: null, surcharge: 100_000 },
            { starts_at: "21:00", ends_at: "24:00", capacity: null, surcharge: 0 },
        ]);
    });

    it("blocks Save while a window ends before it starts, and says why on the row", async () => {
        const onSubmit = vi.fn();
        render("en", onSubmit);
        await pickTime("slots-end-0", "08:00");
        submit();
        expect(onSubmit).not.toHaveBeenCalled();
        expect(container.textContent).toContain("A window must end after it starts.");
        await pickTime("slots-end-0", "12:00");
        submit();
        expect(onSubmit).toHaveBeenCalledTimes(1);
    });

    it("sends the whole calendar document", async () => {
        const onSubmit = vi.fn();
        render("en", onSubmit);
        const friday = Array.from(container.querySelectorAll<HTMLButtonElement>("button[aria-pressed]")).find(
            (chip) => chip.textContent === "Friday",
        )!;
        act(() => friday.click());
        await pickTime("slots-cutoff", "۱۱:۳۰");
        setInput(container.querySelector<HTMLInputElement>("#slots-ahead")!, "10");
        submit();
        expect(onSubmit.mock.calls[0]![0]).toMatchObject({
            enabled: true,
            delivery_days: [1, 2, 3, 4, 5, 6, 7],
            lead_time_minutes: 120,
            same_day_cutoff: "11:30",
            days_ahead: 10,
            day_surcharges: {},
            closed_dates: [],
        });
    });
});
