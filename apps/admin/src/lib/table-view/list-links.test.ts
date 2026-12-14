import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A link into a list comes from the route table (`routes.<list>.generate(undefined, { filter })`), never a hand-written query string.
 * A list reads only its own grammar (`filter[]=field:op:value`) and declared extras, so a
 * `/products/reviews?product=12` link silently opened every review in the shop with nothing on
 * screen to say so. This scan keeps such links from coming back.
 */
const SRC = join(process.cwd(), "src");

/** Every list route `ListRoute` names. A string literal that starts with one of them and a `?` is a hand-built list link. */
const LIST_ROUTES = [
    "/orders",
    "/products",
    "/products/reviews",
    "/customers",
    "/coupons",
    "/returns",
    "/pages",
    "/posts",
    "/posts/tags",
    "/tax/rates",
];

/** Record params lists never read: the legacy spellings each list now translates on load. */
const LEGACY_PARAMS = ["product", "customer_id", "coupon", "class"];

function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return sourceFiles(path);
        if (!/\.(tsx?|mts)$/.test(path) || /\.test\.tsx?$/.test(path)) return [];
        return [path];
    });
}

const escape = (value: string) => value.replace(/[/.]/g, "\\$&");
const LIST_LINK = new RegExp(`[\`"'](?:${LIST_ROUTES.map(escape).join("|")})\\?`);
const LEGACY_LINK = new RegExp(`[\`"']/[a-z/-]*\\?(?:[^\`"'\\s]*&)?(?:${LEGACY_PARAMS.join("|")})=`);

function offenders(pattern: RegExp): string[] {
    const out: string[] = [];
    for (const file of sourceFiles(SRC)) {
        const lines = readFileSync(file, "utf8").split("\n");
        lines.forEach((line, index) => {
            const code = line.replace(/\/\/.*$/, "");
            if (/^\s*(\*|\/\*\*)/.test(code)) return;
            if (pattern.test(code)) out.push(`${relative(SRC, file)}:${index + 1}: ${line.trim()}`);
        });
    }
    return out;
}

describe("links into lists", () => {
    it("never hand-write a query string onto a list route (use routes.<list>.generate)", () => {
        expect(offenders(LIST_LINK)).toEqual([]);
    });

    it("never use a legacy record param (?product= / ?customer_id= / ?coupon= / ?class=)", () => {
        expect(offenders(LEGACY_LINK)).toEqual([]);
    });

    it("the scan itself catches both shapes", () => {
        expect(LIST_LINK.test("href={`/products/reviews?product=${id}`}")).toBe(true);
        expect(LIST_LINK.test('router.push("/orders?customer_id=7")')).toBe(true);
        expect(LIST_LINK.test('href={"/orders/new?customer=7"}')).toBe(false);
        expect(LIST_LINK.test("`/products/categories?sheets=x`")).toBe(false);
        expect(LEGACY_LINK.test("`/tax/rates?class=${id}`")).toBe(true);
        expect(LEGACY_LINK.test("`/x?tab=1&coupon=A`")).toBe(true);
        expect(LEGACY_LINK.test("`/orders/new?customer=7`")).toBe(false);
    });
});
