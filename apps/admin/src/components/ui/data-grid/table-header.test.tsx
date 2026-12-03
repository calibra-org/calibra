import { NextIntlClientProvider } from "next-intl";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DataTable as SimpleDataTable } from "#/components/DataTable";
import { TABLE_HEAD_CLASS, TABLE_HEAD_TRIGGER_CLASS, TableHead, tableSortGlyphClass } from "#/components/ui/table";

import fa from "../../../../messages/fa.json";

import { COLUMN_RESIZE_HANDLE_CLASS } from "./data-table";
import { DataTableColumnHeader } from "./data-table-column-header";
import { DENSITY_CLASSES, HEAD_HEIGHTS } from "./types";

/**
 * The one table header every admin and console table shares (spec `apps/admin/AGENTS.md` → "One
 * table header, with column separators"): a tinted band, a rule, inline-end separators, a
 * whole-cell trigger with a hover-revealed glyph, density-matched heights and a neutral resize edge.
 */

vi.mock("#/lib/i18n/navigation", () => ({
    Link: () => null,
    getPathname: () => "/",
    usePathname: () => "/",
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

function render(node: ReactNode) {
    act(() => {
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa}>
                {node}
            </NextIntlClientProvider>,
        );
    });
}

const classes = (value: string) => value.split(/\s+/).filter(Boolean);

/** The paint rules both panels import from panel-kit, comments dropped and whitespace collapsed. */
const HEAD_CSS = readFileSync(join(__dirname, "../../../../../../packages/panel-kit/src/table-head.css"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ");

function ruleFor(selector: string): string {
    const at = HEAD_CSS.indexOf(`${selector} {`);
    expect(at, selector).toBeGreaterThanOrEqual(0);
    return HEAD_CSS.slice(at, HEAD_CSS.indexOf("}", at));
}

describe("table-head.css", () => {
    const base = ruleFor('[data-slot="table-head"]');

    it("paints an opaque tinted band from the header hook, with the console's inset as fallback", () => {
        expect(base).toContain("background-color: hsl(var(--table-header, var(--inset)))");
    });

    it("draws the rule and an inset inline-end separator as background images", () => {
        expect(base).toContain("linear-gradient(to top, hsl(var(--table-rule, var(--border-strong))) 1px, transparent 1px)");
        expect(base).toContain(
            "linear-gradient(var(--table-separator-to), hsl(var(--table-separator, var(--border))) 1px, transparent 1px)",
        );
        expect(base).toContain("background-size: 100% 100%, 100% 50%");
    });

    it("keeps only the rule on the last cell", () => {
        expect(ruleFor('[data-slot="table-head"]:last-child')).toContain("background-size: 100% 100%, 0 0");
    });

    /** The separator sits on the inline-end edge, where the resize handle is, in both directions. */
    it("flips the separator's edge under RTL", () => {
        expect(base).toContain("--table-separator-to: to left");
        expect(ruleFor('[dir="rtl"] [data-slot="table-head"]')).toContain("--table-separator-to: to right");
    });

    it("tints the band on hover only when the cell holds a trigger", () => {
        expect(ruleFor('[data-slot="table-head"]:has([data-table-head-trigger]):hover')).toContain(
            "background-color: hsl(var(--table-header-hover, var(--muted)))",
        );
    });

    it("sits in the components layer, so a cell's own utilities still win", () => {
        expect(HEAD_CSS.trim().startsWith("@layer components {")).toBe(true);
    });

    it("is imported by both panels", () => {
        for (const app of ["admin", "platform"]) {
            const css = readFileSync(join(__dirname, `../../../../../${app}/src/styles/globals.css`), "utf8");
            expect(css, app).toContain('@import "../../../../packages/panel-kit/src/table-head.css";');
        }
    });
});

describe("TABLE_HEAD_CLASS", () => {
    const head = classes(TABLE_HEAD_CLASS);

    it("carries no paint of its own: the band, rule and separators come from table-head.css", () => {
        expect(head.some((c) => /^(\S+:)?bg-/.test(c))).toBe(false);
    });

    it("sets quiet medium-weight labels from the label hook", () => {
        expect(head).toEqual(
            expect.arrayContaining([
                "font-medium",
                "text-meta",
                "text-[hsl(var(--table-header-foreground,var(--muted-foreground)))]",
            ]),
        );
    });

    it("centres a select-all checkbox instead of nudging it to the baseline", () => {
        expect(TABLE_HEAD_CLASS).not.toContain("translate-y");
    });

    it("is what TableHead renders", () => {
        render(
            <table>
                <thead>
                    <tr>
                        <TableHead className="text-end">Total</TableHead>
                    </tr>
                </thead>
            </table>,
        );
        const th = container.querySelector("th");
        expect(th?.getAttribute("data-slot")).toBe("table-head");
        expect(classes(th?.className ?? "")).toEqual(expect.arrayContaining(["group/table-head", "text-end"]));
        expect(classes(th?.className ?? "")).not.toContain("text-start");
    });
});

describe("TABLE_HEAD_TRIGGER_CLASS and the sort glyph", () => {
    it("stretches the trigger over the cell and rings the cell on keyboard focus", () => {
        const overlay = ruleFor("[data-table-head-trigger]::after");
        expect(overlay).toContain("position: absolute");
        expect(overlay).toContain("inset: 0");
        const focus = ruleFor("[data-table-head-trigger]:focus-visible::after");
        expect(focus).toContain("outline: 2px solid hsl(var(--ring))");
        expect(focus).toContain("outline-offset: -2px");
    });

    it("mirrors label and glyph in an end-aligned (numeric) cell", () => {
        expect(classes(TABLE_HEAD_TRIGGER_CLASS)).toContain("[th.text-end_&]:flex-row-reverse");
    });

    it("always shows the sorted arrow and reveals the neutral one on hover or focus", () => {
        expect(classes(tableSortGlyphClass(true))).toContain("text-foreground");
        expect(classes(tableSortGlyphClass(true))).not.toContain("opacity-0");
        expect(classes(tableSortGlyphClass(false))).toEqual(
            expect.arrayContaining([
                "opacity-0",
                "group-hover/table-head:opacity-100",
                "group-focus-within/table-head:opacity-100",
                "pointer-coarse:opacity-100",
            ]),
        );
    });
});

describe("DataTableColumnHeader", () => {
    const noop = () => {};

    it("makes the label and glyph one menu trigger, with the sort state as its tooltip", () => {
        render(<DataTableColumnHeader title="Total" columnId="total" sort={{ id: "total", direction: "desc" }} onSort={noop} />);
        const trigger = container.querySelector("[data-table-head-trigger]");
        expect(trigger?.tagName).toBe("BUTTON");
        expect(trigger?.textContent).toContain("Total");
        expect(trigger?.getAttribute("data-sort-active")).toBe("desc");
        expect(trigger?.getAttribute("title")).toBe(`Total · ${fa.DataGrid.columns.sortedDesc}`);
    });

    it("offers the sort on an unsorted column through the hover-revealed glyph", () => {
        render(<DataTableColumnHeader title="Total" columnId="total" sort={{ id: "date", direction: "desc" }} onSort={noop} />);
        const trigger = container.querySelector("[data-table-head-trigger]");
        expect(trigger?.hasAttribute("data-sort-active")).toBe(false);
        expect(trigger?.getAttribute("title")).toBe(`Total · ${fa.DataGrid.columns.sortHint}`);
        expect(trigger?.querySelector("svg")?.getAttribute("class")).toContain("opacity-0");
    });

    it("renders a plain label when the column neither sorts nor has a menu", () => {
        render(<DataTableColumnHeader title="Note" columnId="note" sort={undefined} onSort={noop} canSort={false} />);
        expect(container.querySelector("[data-table-head-trigger]")).toBeNull();
        expect(container.textContent).toBe("Note");
    });
});

describe("density", () => {
    it("gives the header the same height scale as the rows", () => {
        for (const [density, px] of Object.entries(HEAD_HEIGHTS)) {
            const head = DENSITY_CLASSES[density as keyof typeof DENSITY_CLASSES].head;
            expect(Number(head.replace("h-", "")) * 4).toBe(px);
        }
        expect(HEAD_HEIGHTS.compact).toBeLessThan(HEAD_HEIGHTS.cozy);
        expect(HEAD_HEIGHTS.comfortable).toBeGreaterThan(HEAD_HEIGHTS.cozy);
    });
});

describe("the column resize handle", () => {
    it("is a strip on the inline-end edge with a resize cursor and no fill of its own", () => {
        const handle = classes(COLUMN_RESIZE_HANDLE_CLASS);
        expect(handle).toEqual(expect.arrayContaining(["cursor-col-resize", "end-0", "w-2"]));
        expect(handle.some((c) => /(^|:)bg-/.test(c))).toBe(false);
    });

    it("draws its line on the same edge as the separator: neutral on hover, violet only for focus or a drag", () => {
        expect(ruleFor("[data-column-resize]::after")).toContain("inset-inline-end: 0");
        expect(ruleFor('[data-slot="table-head"]:hover [data-column-resize]::after')).toContain("hsl(var(--border-strong))");
        expect(ruleFor("[data-column-resize]:hover::after")).toContain("hsl(var(--control))");
        expect(ruleFor('[data-column-resize]:focus-visible::after, [data-column-resize][data-resizing="true"]::after')).toContain(
            "hsl(var(--ring))",
        );
        expect(HEAD_CSS).not.toContain("--primary");
    });
});

describe("the simple DataTable", () => {
    it("renders its header cells through TableHead, sticky over the rows", () => {
        render(
            <SimpleDataTable<{ id: number; total: string }>
                columns={[
                    { id: "name", header: "Name", cell: (row) => String(row.id) },
                    { id: "total", header: "Total", cell: (row) => row.total, className: "text-end" },
                ]}
                rows={[{ id: 1, total: "10" }]}
                getRowKey={(row) => row.id}
                emptyState={null}
            />,
        );
        const ths = Array.from(container.querySelectorAll("th"));
        expect(ths.map((th) => th.getAttribute("data-slot"))).toEqual(["table-head", "table-head"]);
        expect(ths.every((th) => classes(th.className).includes("sticky"))).toBe(true);
        expect(classes(ths[1]?.className ?? "")).toContain("text-end");
    });
});

/** Every admin table header goes through `TableHead`; only the print documents keep their own `<th>`. */
describe("no hand-rolled header cells", () => {
    const SRC = join(__dirname, "../../../");
    const ALLOWED = new Set(["views/orders/print/invoice-view.tsx", "views/orders/print/packing-slip-view.tsx"]);

    function walk(dir: string, out: string[]) {
        for (const name of readdirSync(dir)) {
            const path = join(dir, name);
            if (statSync(path).isDirectory()) walk(path, out);
            else if (path.endsWith(".tsx") && !path.endsWith(".test.tsx")) out.push(path);
        }
        return out;
    }

    it("finds no raw <th> outside the shared primitives and the print views", () => {
        const offenders = walk(SRC, [])
            .map((path) => path.slice(SRC.length))
            .filter((rel) => !ALLOWED.has(rel))
            /** A JSX `<th>` (a backticked `<th>` in a doc comment is prose). */
            .filter((rel) => /(^|[^`])<th[\s>]/m.test(readFileSync(join(SRC, rel), "utf8")));
        expect(offenders).toEqual([]);
    });

    it("never gives a column header its own fill: the band comes from TABLE_HEAD_CLASS", () => {
        const FILL = /headerClassName:\s*["'`][^"'`]*\bbg-(?!inherit\b)[a-z]/;
        const offenders = walk(SRC, [])
            .map((path) => path.slice(SRC.length))
            .filter((rel) => FILL.test(readFileSync(join(SRC, rel), "utf8")));
        expect(offenders).toEqual([]);
    });
});
