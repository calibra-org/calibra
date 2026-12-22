import { NextIntlClientProvider } from "next-intl";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { labelOf, reasonOf } from "#/test/button-reason";

import fa from "../../../../../messages/fa.json";
import { DatePickerBody } from "../date-picker-body";
import { ACCEPT_SINGLE } from "../smart/parse-smart";
import type { DateFilterValue, Granularity, Operator } from "../types";
import { type UseDateFilterOptions, useDateFilter } from "../use-date-filter";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The month grid's lazy year list watches its sentinels; jsdom has no IntersectionObserver. */
class NoopIntersectionObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
        return [];
    }
}
vi.stubGlobal("IntersectionObserver", NoopIntersectionObserver);
/** …and scrolls the selected year into view, which jsdom does not lay out. */
Element.prototype.scrollIntoView ??= () => {};

/** پنجشنبه ۱۲ آذر ۱۴۰۵ (3 December 2026). */
const NOW = new Date(2026, 11, 3, 12, 0, 0);

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
});

const REPORT: Partial<UseDateFilterOptions> = {
    allowedGranularities: ["day"] satisfies Granularity[],
    allowedOperators: ["within"] satisfies Operator[],
    defaultOperator: "within",
    defaultGranularity: "day",
};

function Harness(props: Omit<UseDateFilterOptions, "locale">) {
    const state = useDateFilter({ ...props, locale: "fa" });
    return <DatePickerBody state={state} fieldLabel="بازهٔ گزارش" />;
}

function render(props: Partial<UseDateFilterOptions> = {}) {
    const onChange = vi.fn<(next: DateFilterValue | null) => void>();
    const onCancel = vi.fn();
    act(() => {
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                <Harness value={null} onChange={onChange} onCancel={onCancel} {...props} />
            </NextIntlClientProvider>,
        );
    });
    return { onChange, onCancel };
}

function field(): HTMLInputElement {
    const input = container.querySelector<HTMLInputElement>('input[role="combobox"]');
    if (input === null) throw new Error("no date field");
    return input;
}

function type(text: string) {
    const input = field();
    act(() => input.focus());
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    act(() => {
        setter?.call(input, text);
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

function press(key: string) {
    act(() => {
        field().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    });
}

function status(): string {
    const id = field().getAttribute("aria-describedby");
    return id === null ? "" : (document.getElementById(id)?.textContent ?? "");
}

function options(): string[] {
    return [...container.querySelectorAll('[role="option"]')].map((option) => option.textContent ?? "");
}

function applyButton(): HTMLButtonElement {
    const button = [...container.querySelectorAll("button")].find((candidate) => labelOf(candidate) === "اعمال");
    if (button === undefined) throw new Error("no apply button");
    return button;
}

describe("report window (ranges only)", () => {
    it("has no lone «بین» operator chip", () => {
        render(REPORT);
        expect(container.querySelector('[role="radiogroup"]')).toBeNull();
        expect(container.textContent).not.toContain("بین");
    });

    it("shows a standing hint before anything is typed", () => {
        render(REPORT);
        expect(status()).toContain("۱۰ تا ۲۰ بهمن");
    });

    it("understands the owner's range, previews it and applies it with Enter", () => {
        const { onChange } = render(REPORT);
        type("۱۳ آبان – 20 بهمن");
        expect(status()).toBe("۱۳ آبان – ۲۰ بهمن ۱۴۰۵ · ۹۸ روز");
        expect(field().value).toBe("۱۳ آبان – 20 بهمن");
        expect(field().getAttribute("aria-invalid")).toBe("false");
        expect(reasonOf(applyButton())).toBeNull();
        press("Enter");
        expect(onChange).toHaveBeenCalledWith({
            operator: "within",
            granularity: "day",
            calendar: "jalali",
            start: "1405-08-13",
            end: "1405-11-20",
        });
    });

    it("lists the other year and applies it from the keyboard", () => {
        const { onChange } = render(REPORT);
        type("۱۳ آبان – 20 بهمن");
        expect(options()).toHaveLength(2);
        expect(options()[1]).toContain("۱۳ آبان – ۲۰ بهمن ۱۴۰۴");
        press("ArrowDown");
        press("ArrowDown");
        press("Enter");
        expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ start: "1404-08-13", end: "1404-11-20" }));
    });

    it("jumps the calendar to what was typed", () => {
        render(REPORT);
        type("۲۰ بهمن ۱۴۰۵");
        expect(container.textContent).toContain("بهمن ۱۴۰۵");
        type("۵ تیر ۱۴۰۳");
        expect(container.textContent).toContain("تیر ۱۴۰۳");
    });

    it("turns one day into a one-day window", () => {
        const { onChange } = render(REPORT);
        type("20 بهمن");
        expect(status()).toBe("۲۰ بهمن ۱۴۰۴ — دوشنبه");
        press("Enter");
        expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ start: "1404-11-20", end: "1404-11-20" }));
    });

    it("explains a day the month lacks and refuses to apply", () => {
        const { onChange } = render(REPORT);
        type("۳۰ اسفند ۱۴۰۴");
        expect(status()).toBe("روز ۳۰ در اسفند ۱۴۰۴ نیست");
        expect(field().getAttribute("aria-invalid")).toBe("true");
        expect(reasonOf(applyButton())).toBe(fa.DatePicker.applyBlocked.typed);
        expect(options()).toEqual([expect.stringContaining("۲۹ اسفند ۱۴۰۴")]);
        press("Enter");
        expect(onChange).not.toHaveBeenCalled();
    });

    it("nudges gently while a word is half typed and offers the completion", () => {
        render(REPORT);
        type("20 به");
        expect(status()).toBe("منظورتان یکی از این‌هاست؟");
        expect(field().getAttribute("aria-invalid")).toBe("false");
        expect(options()[0]).toContain("۲۰ بهمن ۱۴۰۴");
    });

    it("reformats to the canonical words on blur, not while typing", () => {
        render(REPORT);
        type("1405/11/20");
        expect(field().value).toBe("1405/11/20");
        act(() => field().blur());
        expect(field().value).toBe("۲۰ بهمن ۱۴۰۵");
    });

    it("cancels with Esc", () => {
        const { onCancel, onChange } = render(REPORT);
        type("۳ روز پیش");
        press("Escape");
        expect(onCancel).toHaveBeenCalled();
        expect(onChange).not.toHaveBeenCalled();
    });
});

describe("list filter chip (every shape)", () => {
    it("keeps its operator chips", () => {
        render();
        expect(container.querySelector('[role="radiogroup"]')).not.toBeNull();
    });

    it("reads a typed day as «on that day»", () => {
        const { onChange } = render();
        type("دیروز");
        press("Enter");
        expect(onChange).toHaveBeenCalledWith({
            operator: "within",
            granularity: "day",
            calendar: "jalali",
            start: "1405-09-11",
            end: "1405-09-11",
        });
    });

    it("paints a typed day on the calendar it jumped to", () => {
        render();
        type("از ۱۰ بهمن");
        const selected = [...container.querySelectorAll('[role="gridcell"][aria-selected="true"]')].map((cell) =>
            cell.getAttribute("data-day"),
        );
        expect(selected).toEqual(["1404-11-10"]);
    });

    it("paints a typed range", () => {
        render(REPORT);
        type("۱۰ تا ۱۲ بهمن ۱۴۰۵");
        const selected = [...container.querySelectorAll('[role="gridcell"][aria-selected="true"]')].map((cell) =>
            cell.getAttribute("data-day"),
        );
        expect(selected).toEqual(["1405-11-10", "1405-11-11", "1405-11-12"]);
    });

    it("reads «از ۱۰ بهمن» as an open «after» bound", () => {
        const { onChange } = render();
        type("از ۱۰ بهمن");
        press("Enter");
        expect(onChange).toHaveBeenCalledWith({ operator: "after", granularity: "day", calendar: "jalali", value: "1404-11-10" });
    });

    it("reads a month as «in» that month", () => {
        const { onChange } = render();
        type("بهمن ۱۴۰۴");
        press("Enter");
        expect(onChange).toHaveBeenCalledWith({ operator: "in", granularity: "month", calendar: "jalali", value: "1404-11" });
    });
});

describe("single-day form field", () => {
    const SINGLE: Partial<UseDateFilterOptions> = {
        allowedGranularities: ["day"],
        allowedOperators: ["before"],
        accept: ACCEPT_SINGLE,
        prefer: "future",
    };

    it("leans forward for a schedule", () => {
        const { onChange } = render(SINGLE);
        type("20 بهمن");
        expect(status()).toBe("۲۰ بهمن ۱۴۰۵ — سه‌شنبه");
        press("Enter");
        expect(onChange).toHaveBeenCalledWith({
            operator: "before",
            granularity: "day",
            calendar: "jalali",
            value: "1405-11-20",
        });
    });

    it("asks for one day when a range is typed", () => {
        render(SINGLE);
        type("۱۰ تا ۲۰ بهمن");
        expect(status()).toBe("اینجا یک روز لازم است، نه یک بازه؛ یکی از روزهای زیر را انتخاب کنید");
        expect(options()).toHaveLength(2);
    });

    it("refuses a day before the minimum", () => {
        render({ ...SINGLE, min: new Date(2026, 11, 3) });
        type("دیروز");
        expect(status()).toBe("تاریخ نمی‌تواند قبل از ۱۲ آذر ۱۴۰۵ باشد");
        expect(reasonOf(applyButton())).toBe(fa.DatePicker.applyBlocked.typed);
    });
});
