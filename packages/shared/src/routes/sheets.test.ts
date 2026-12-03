import { describe, expect, test } from "vitest";

import {
    closeSheetLayer,
    openSheetLayer,
    parseSheetStack,
    popSheetLayer,
    pushSheetLayer,
    replaceSheetLayer,
    type SheetStackEntry,
    withSheetStack,
} from "./sheets";

const deal = (id: number): SheetStackEntry => ({ sheet: "deals.detail", entity: String(id) });
const product: SheetStackEntry = { sheet: "products.quick-edit", entity: "7" };
const review: SheetStackEntry = { sheet: "reviews.detail", entity: "3" };

describe("stack operations", () => {
    test("push stacks above everything open", () => {
        expect(pushSheetLayer([review], product)).toEqual([review, product]);
        expect(pushSheetLayer([], product)).toEqual([product]);
    });

    test("push of an id already open collapses back to it with the new entity", () => {
        expect(pushSheetLayer([deal(1), product], deal(2))).toEqual([deal(2)]);
    });

    test("replace swaps the layer at a depth and drops the layers above it", () => {
        expect(replaceSheetLayer([deal(1)], 0, deal(2))).toEqual([deal(2)]);
        expect(replaceSheetLayer([review, deal(1), product], 1, deal(2))).toEqual([review, deal(2)]);
    });

    test("replace outside the stack starts a fresh stack", () => {
        expect(replaceSheetLayer([review], -1, deal(2))).toEqual([deal(2)]);
        expect(replaceSheetLayer([review], 4, deal(2))).toEqual([deal(2)]);
    });

    test("pop removes only the top layer", () => {
        expect(popSheetLayer([review, product])).toEqual([review]);
        expect(popSheetLayer([])).toEqual([]);
    });
});

describe("withSheetStack", () => {
    test("keeps every other param and writes the stack readable and last", () => {
        expect(withSheetStack("?status=live&page=2", [review, { sheet: "taxonomy.detail", entity: "brand:4" }])).toBe(
            "?status=live&page=2&sheets=reviews.detail~3,taxonomy.detail~brand:4",
        );
    });

    test("replaces an existing stack and drops the param for an empty one", () => {
        expect(withSheetStack("sheets=deals.detail~1&q=x", [deal(2)])).toBe("?q=x&sheets=deals.detail~2");
        expect(withSheetStack("?sheets=deals.detail~1", [])).toBe("");
    });
});

/**
 * A model of the browser's session history over `?sheets=` URLs: the sheet system writes every open,
 * push, close and pop as a *push* and every prev / next as a *replace*. The assertions below are the
 * product promises (Back closes the top sheet, Forward reopens it, a reload restores the whole stack)
 * stated against the same codec the live system writes with.
 */
class SessionHistory {
    entries: string[];
    index = 0;

    constructor(initial: string) {
        this.entries = [initial];
    }

    get url(): string {
        return this.entries[this.index] ?? "";
    }

    get stack(): SheetStackEntry[] {
        return parseSheetStack(new URLSearchParams(this.url.split("?")[1] ?? "").get("sheets") ?? "");
    }

    write(next: SheetStackEntry[], mode: "push" | "replace"): void {
        const [path] = this.url.split("?");
        const url = `${path}${withSheetStack(this.url.split("?")[1] ?? "", next)}`;
        if (mode === "replace") {
            this.entries[this.index] = url;
            return;
        }
        this.entries = [...this.entries.slice(0, this.index + 1), url];
        this.index += 1;
    }

    navigate(url: string): void {
        this.entries = [...this.entries.slice(0, this.index + 1), url];
        this.index += 1;
    }

    back(): void {
        this.index = Math.max(0, this.index - 1);
    }

    forward(): void {
        this.index = Math.min(this.entries.length - 1, this.index + 1);
    }

    /** A reload re-reads the current URL and nothing else. */
    reload(): SheetStackEntry[] {
        return parseSheetStack(new URLSearchParams(this.url.split("?")[1] ?? "").get("sheets") ?? "");
    }
}

describe("history semantics", () => {
    test("opening pushes: Back closes the top sheet, Forward reopens it", () => {
        const history = new SessionHistory("/marketing/deals?status=live");
        history.write(openSheetLayer(history.stack, -1, deal(5)), "push");
        expect(history.stack).toEqual([deal(5)]);
        history.back();
        expect(history.stack).toEqual([]);
        expect(history.url).toBe("/marketing/deals?status=live");
        history.forward();
        expect(history.stack).toEqual([deal(5)]);
    });

    test("leaving the page and coming Back restores the sheet", () => {
        const history = new SessionHistory("/marketing/deals");
        history.write(openSheetLayer(history.stack, -1, deal(5)), "push");
        history.navigate("/orders");
        expect(history.stack).toEqual([]);
        history.back();
        expect(history.url).toBe("/marketing/deals?sheets=deals.detail~5");
        expect(history.stack).toEqual([deal(5)]);
    });

    test("a stacked sheet: Back pops one layer at a time", () => {
        const history = new SessionHistory("/products/reviews");
        history.write(openSheetLayer(history.stack, -1, review), "push");
        history.write(openSheetLayer(history.stack, 0, product), "push");
        expect(history.stack).toEqual([review, product]);
        history.back();
        expect(history.stack).toEqual([review]);
        history.back();
        expect(history.stack).toEqual([]);
        history.forward();
        history.forward();
        expect(history.stack).toEqual([review, product]);
    });

    test("prev / next replace: Back leaves the sheet instead of replaying every record", () => {
        const history = new SessionHistory("/marketing/deals");
        history.write(openSheetLayer(history.stack, -1, deal(1)), "push");
        history.write(replaceSheetLayer(history.stack, 0, deal(2)), "replace");
        history.write(replaceSheetLayer(history.stack, 0, deal(3)), "replace");
        expect(history.stack).toEqual([deal(3)]);
        history.back();
        expect(history.stack).toEqual([]);
    });

    test("closing pushes too: Back after a close reopens the sheet", () => {
        const history = new SessionHistory("/marketing/deals");
        history.write(openSheetLayer(history.stack, -1, deal(1)), "push");
        history.write(closeSheetLayer(history.stack, "deals.detail"), "push");
        expect(history.stack).toEqual([]);
        history.back();
        expect(history.stack).toEqual([deal(1)]);
    });

    test("a reload on a deep link restores the whole stack", () => {
        const history = new SessionHistory("/products/reviews?sheets=reviews.detail~3,products.quick-edit~7");
        expect(history.reload()).toEqual([review, product]);
    });
});
