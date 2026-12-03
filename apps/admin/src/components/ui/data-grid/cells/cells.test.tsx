import { NextIntlClientProvider } from "next-intl";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { toast } from "#/components/ui/toast";
import { Percent } from "#/icons";

import fa from "../../../../../messages/fa.json";

import {
    BooleanMark,
    DataGridCellCode,
    DataGridCellCount,
    DataGridCellDate,
    DataGridCellEntity,
    DataGridCellId,
    DataGridCellImage,
    DataGridCellMeter,
    DataGridCellMoney,
    DataGridCellRating,
    DataGridCellType,
} from "./index";
import { DataGridCellTags } from "./list";

/**
 * The cell vocabulary's rendered contract (CELLS.md): Persian digits, the anchor weights, muted
 * secondary lines and empties, the rationed tones, and the accessible names behind glyph-only marks.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({ children, href, className, title }: { children: ReactNode; href: string; className?: string; title?: string }) => (
        <a href={href} className={className} title={title}>
            {children}
        </a>
    ),
}));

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
    vi.restoreAllMocks();
});

function render(node: ReactNode) {
    act(() =>
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                {node}
            </NextIntlClientProvider>,
        ),
    );
}

const $ = (selector: string) => container.querySelector<HTMLElement>(selector);
const NOW = new Date(2026, 11, 2, 10, 0);
const at = (days: number, hours = 0) => new Date(2026, 11, 2 + days, 10 + hours, 0).toISOString();

describe("DataGridCellId", () => {
    it("renders the number at 600 with Persian digits and a hash, as the row link", () => {
        render(<DataGridCellId value={1240} locale="fa" href="/orders/9" />);
        const link = $("a");
        expect(link?.textContent).toBe("#۱۲۴۰");
        expect(link?.getAttribute("href")).toBe("/orders/9");
        expect(link?.className).toContain("font-semibold");
        expect(link?.className).not.toContain("text-link");
    });

    it("shows a muted dash when the number is missing", () => {
        render(<DataGridCellId value={null} locale="fa" />);
        expect(container.textContent).toBe("—");
        expect($("span")?.className).toContain("text-muted-foreground");
    });
});

describe("DataGridCellCode", () => {
    it("isolates the code LTR, weights it as the row identity, and copies it without opening the row", async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
        const add = vi.spyOn(toast, "add").mockReturnValue("t");
        const rowClick = vi.fn();
        render(
            // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- test stand-in for the row's click handler
            <div onClick={rowClick}>
                <DataGridCellCode value="SUMMER25" identity copy={{ label: "کپی کد" }} />
            </div>,
        );
        expect($("bdi")?.getAttribute("dir")).toBe("ltr");
        expect($("code")?.className).toContain("font-medium");
        expect($("code")?.className).toContain("text-foreground");
        const button = $("button[aria-label='کپی کد']");
        expect(button?.className).toContain("group-hover/row:opacity-100");
        await act(async () => {
            button?.click();
        });
        expect(writeText).toHaveBeenCalledWith("SUMMER25");
        expect(rowClick).not.toHaveBeenCalled();
        expect(add).toHaveBeenCalledWith(expect.objectContaining({ title: "کپی شد" }));
    });

    it("keeps a secondary code muted", () => {
        render(<DataGridCellCode value="zarinpal" />);
        expect($("code")?.className).toContain("text-muted-foreground");
    });
});

describe("DataGridCellEntity", () => {
    it("shows the name at 500 over a muted secondary line, with one neutral label", () => {
        render(<DataGridCellEntity name="علی احمدی" secondary="۰۹۱۲ ۴۴۰ ۲۳۱۹" label="مهمان" />);
        const name = $("[title='علی احمدی']");
        expect(name?.className).toContain("font-medium");
        expect(container.textContent).toContain("مهمان");
        expect($("[title='۰۹۱۲ ۴۴۰ ۲۳۱۹']")?.className).toContain("text-muted-foreground");
    });

    it("shows a muted «بی‌نام» for a nameless person and never promotes the phone", () => {
        render(<DataGridCellEntity name="" secondary="09124402319" />);
        const name = $("[title='بی‌نام']");
        expect(name?.className).toContain("text-muted-foreground");
        expect(name?.className).not.toContain("font-medium");
    });
});

describe("DataGridCellImage", () => {
    it("falls back to a glyph on the inset tile at the table size", () => {
        render(<DataGridCellImage src={null} size={8} />);
        const tile = $("span");
        expect(tile?.className).toContain("size-8");
        expect(tile?.className).toContain("bg-inset");
        expect(tile?.className).toContain("text-faint");
        expect(tile?.querySelector("svg")).not.toBeNull();
    });

    it("contains product cut-outs and covers photos", () => {
        render(<DataGridCellImage src="/a.webp" />);
        expect($("img")?.className).toContain("object-contain");
        render(<DataGridCellImage src="/a.webp" fit="cover" />);
        expect($("img")?.className).toContain("object-cover");
    });
});

describe("DataGridCellType", () => {
    const indicator = { icon: Percent, tone: "info" } as const;

    it("heads the value with a 24px toned circle over the muted type label", () => {
        render(<DataGridCellType indicator={indicator} label="درصدی" value="۱۵٪" />);
        const circle = $("[data-tone]");
        expect(circle?.dataset.tone).toBe("info");
        expect(circle?.className).toContain("size-6");
        expect(circle?.className).toContain("bg-info-subtle");
        expect(container.textContent).toBe("۱۵٪درصدی");
    });

    it("drops the tint when the row's accents are spent, keeping the glyph", () => {
        render(<DataGridCellType indicator={indicator} label="درصدی" value="۱۵٪" muted />);
        expect($("[data-tone]")?.dataset.tone).toBe("neutral");
        expect($("[data-tone] svg")).not.toBeNull();
    });

    it("says the label once when it is the value", () => {
        render(<DataGridCellType indicator={indicator} label="ارسال رایگان" value="ارسال رایگان" />);
        expect(container.textContent).toBe("ارسال رایگان");
    });

    it("names an icon-only circle for assistive tech", () => {
        render(<DataGridCellType indicator={indicator} label="درصدی" iconOnly />);
        expect($("[role='img']")?.getAttribute("aria-label")).toBe("درصدی");
    });
});

describe("DataGridCellMoney", () => {
    it("renders digits in the foreground and the unit muted", () => {
        render(<DataGridCellMoney value={45_400_000} locale="fa" anchor />);
        const amount = $("[title]");
        expect(amount?.className).toContain("font-medium");
        expect(amount?.textContent).toBe("۴٬۵۴۰٬۰۰۰تومان");
        expect(amount?.lastElementChild?.className).toContain("text-muted-foreground");
    });

    it("mutes zero and keeps a non-anchor amount at 400", () => {
        render(<DataGridCellMoney value={0} locale="fa" />);
        expect($("[title]")?.className).toContain("text-muted-foreground");
        expect($("[title]")?.className).toContain("font-normal");
    });

    it("marks a negative only in a mixed-sign column", () => {
        render(<DataGridCellMoney value={-50_000} locale="fa" signed />);
        expect(container.querySelector(".text-negative")).not.toBeNull();
        render(<DataGridCellMoney value={-50_000} locale="fa" />);
        expect(container.querySelector(".text-negative")).toBeNull();
    });

    it("strikes the old price and states the discount without a chip or red", () => {
        render(<DataGridCellMoney value={750_000} compareAt={1_000_000} locale="fa" />);
        expect($(".line-through")?.textContent).toBe("۱۰۰٬۰۰۰");
        expect(container.textContent).toContain("۲۵٪");
        expect(container.querySelector(".text-danger, .text-negative")).toBeNull();
    });
});

describe("DataGridCellCount", () => {
    it("emphasises a count above zero and mutes zero", () => {
        render(<DataGridCellCount value={12} locale="fa" />);
        expect($("span")?.className).toContain("font-medium");
        expect(container.textContent).toBe("۱۲");
        render(<DataGridCellCount value={0} locale="fa" />);
        expect($("span")?.className).toContain("text-muted-foreground");
        expect($("span")?.className).not.toContain("font-medium");
    });

    it("leaves the cell blank when zero is the column's norm", () => {
        render(<DataGridCellCount value={0} locale="fa" blankWhenZero />);
        expect(container.textContent).toBe("");
    });
});

describe("DataGridCellMeter", () => {
    it("is a Base UI meter: «۱۲ از ۵۰» over a neutral fill", () => {
        render(<DataGridCellMeter value={12} max={50} locale="fa" />);
        const meter = $("[role='meter']");
        expect(meter?.getAttribute("aria-valuenow")).toBe("12");
        expect(meter?.getAttribute("aria-valuemax")).toBe("50");
        expect(meter?.dataset.tone).toBe("neutral");
        expect(container.textContent).toContain("۱۲از ۵۰");
        expect(container.querySelector(".bg-control")).not.toBeNull();
        expect(container.querySelector(".bg-primary")).toBeNull();
    });

    it("turns warning from 80% and danger at the cap", () => {
        render(<DataGridCellMeter value={40} max={50} locale="fa" />);
        expect($("[role='meter']")?.dataset.tone).toBe("warning");
        render(<DataGridCellMeter value={55} max={50} locale="fa" />);
        expect($("[role='meter']")?.dataset.tone).toBe("danger");
        expect($("[role='meter']")?.getAttribute("aria-valuenow")).toBe("50");
    });

    it("shows the count over «بدون سقف» without a bar when there is no cap", () => {
        render(<DataGridCellMeter value={7} max={null} locale="fa" />);
        expect($("[role='meter']")).toBeNull();
        expect(container.textContent).toBe("۷بدون سقف");
        expect(container.textContent).not.toContain("∞");
    });
});

describe("DataGridCellDate", () => {
    it("is relative within a week with the full date and time on hover", () => {
        render(<DataGridCellDate value={at(-1)} locale="fa" now={NOW} />);
        const time = $("time");
        expect(time?.textContent).toBe("دیروز");
        expect(time?.getAttribute("title")).toBeTruthy();
        expect(time?.className).toContain("text-muted-foreground");
    });

    it("is absolute beyond a week", () => {
        render(<DataGridCellDate value={at(-30)} locale="fa" now={NOW} />);
        expect($("time")?.textContent).not.toMatch(/پیش|دیگر/);
    });

    it("puts the time under the day", () => {
        render(<DataGridCellDate value={at(0, 4)} locale="fa" now={NOW} withTime />);
        expect($("time")?.textContent).toBe("امروز");
        expect(container.textContent).toContain("۱۴:۰۰");
    });

    it("tones a deadline: warning within a week, quiet when the pill already says it passed", () => {
        render(<DataGridCellDate value={at(5)} locale="fa" now={NOW} kind="deadline" absoluteBelow />);
        expect($("time")?.dataset.tone).toBe("warning");
        expect($("time")?.textContent).toBe("۵ روز دیگر");
        expect(container.querySelector(".text-meta")).not.toBeNull();
        render(<DataGridCellDate value={at(-2)} locale="fa" now={NOW} kind="deadline" signalledElsewhere />);
        expect($("time")?.dataset.tone).toBeUndefined();
        expect($("time")?.className).toContain("text-muted-foreground");
    });

    it("never tones a timeline date", () => {
        render(<DataGridCellDate value={at(-30)} locale="fa" now={NOW} />);
        expect($("time")?.dataset.tone).toBeUndefined();
    });
});

describe("BooleanMark", () => {
    it("is a foreground check for yes (not green) and a muted dash for no", () => {
        render(<BooleanMark value />);
        expect($("span")?.className).toContain("text-foreground");
        expect($("span")?.className).not.toContain("text-success");
        expect(container.textContent).toBe("بله");
        render(<BooleanMark value={false} />);
        expect(container.textContent).toBe("—خیر");
    });

    it("leaves false blank (but announced) when only true is worth seeing", () => {
        render(<BooleanMark value={false} onlyTrue />);
        expect($(".sr-only")?.textContent).toBe("خیر");
        expect(container.textContent).not.toContain("—");
    });
});

describe("DataGridCellTags", () => {
    it("renders every value through the list cell, readable in full by a screen reader, with no title", () => {
        render(<DataGridCellTags items={["تهران", "البرز", "قم", "اصفهان"]} locale="fa" />);
        expect($('[data-slot="chip-list"]')).not.toBeNull();
        expect($(".sr-only")?.textContent).toBe("۴ مورد: تهران، البرز، قم، اصفهان");
        expect(container.querySelectorAll("[title]")).toHaveLength(0);
    });

    it("shows the muted dash with no tags", () => {
        render(<DataGridCellTags items={[]} locale="fa" />);
        expect(container.textContent).toBe("—");
    });
});

describe("DataGridCellRating", () => {
    it("fills rounded stars and announces the score without a digit on screen", () => {
        render(<DataGridCellRating value={3.6} locale="fa" />);
        expect(container.querySelectorAll("svg[data-filled]")).toHaveLength(4);
        expect(container.querySelectorAll("svg")).toHaveLength(5);
        /** The shared `RatingStars` row is the image; its label carries the score (no digit on screen). */
        expect($("[role=img]")?.getAttribute("aria-label")).toBe("۴ از ۵");
    });
});
