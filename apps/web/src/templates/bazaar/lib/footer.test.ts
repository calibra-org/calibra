import { BAZAAR_MANIFEST, DEFAULT_FOOTER_COLUMNS, FOOTER_SECTIONS } from "@calibra/composer/bazaar";
import type { LinkValue } from "@calibra/links";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { footerColumns, footerContact, footerSeals, footerSocial, linkLabel, socialLayout, TOP_CATEGORY_LINKS } from "./footer";

/**
 * The footer's rendering rules: link columns resolve structured links to localized URLs (labels
 * from the link, the target, or the template), automatic columns list the top categories, and
 * social / seal / contact values become URLs only through fixed templates.
 */

const categories = Array.from({ length: 8 }, (_, index) => ({ name: `Cat ${index}`, href: `/category/c-${index}` }));
const fallbackLabel = (link: LinkValue) => (link.kind === "page" ? `page:${link.key}` : link.kind === "deals" ? "deals" : null);
const context = (locale = "fa", entities = {}) => ({ locale, entities, categories, fallbackLabel });

describe("footer link columns", () => {
    it("renders the default columns exactly like the hand-written footer", () => {
        const fa = footerColumns(DEFAULT_FOOTER_COLUMNS, context("fa"));
        assert.deepEqual(
            fa.map((column) => column.title),
            ["دسته‌بندی‌ها", "حساب کاربری", "راهنمای خرید"],
        );
        assert.equal(fa[0]!.links.length, TOP_CATEGORY_LINKS);
        assert.deepEqual(fa[0]!.links[0], {
            key: "fc_categories:/category/c-0",
            label: "Cat 0",
            href: "/category/c-0",
            external: false,
        });
        assert.deepEqual(
            fa[1]!.links.map((link) => [link.label, link.href]),
            [
                ["سفارش‌ها", "/account/orders"],
                ["لیست‌های من", "/account/lists"],
                ["آدرس‌ها", "/account/addresses"],
                ["مرجوعی‌ها", "/account/returns"],
            ],
        );
        const en = footerColumns(DEFAULT_FOOTER_COLUMNS, context("en"));
        assert.deepEqual(
            en[2]!.links.map((link) => [link.label, link.href]),
            [
                ["All products", "/products"],
                ["Special offers", "/deals"],
                ["Cart", "/cart"],
                ["All categories", "/categories"],
            ],
        );
    });

    it("resolves entity links to the target's current slug and name, and drops unpublished or missing targets", () => {
        const columns = [
            {
                id: "fc_help01",
                title: { fa: "راهنما", en: "Help" },
                source: "links",
                links: [
                    { id: "fl_cat001", link: { v: 1, kind: "category", id: 12 } },
                    { id: "fl_cat002", link: { v: 1, kind: "category", id: 13 } },
                    { id: "fl_cat003", link: { v: 1, kind: "category", id: 99 } },
                    { id: "fl_ext001", link: { v: 1, kind: "url", href: "https://blog.example.com/" } },
                    { id: "fl_page01", link: { v: 1, kind: "page", key: "brands" } },
                ],
            },
        ];
        const entities = {
            "category:12": { slug: "phones", label: "Phones", published: true },
            "category:13": { slug: "hidden", label: "Hidden", published: false },
        };
        const [column] = footerColumns(columns, context("en", entities));
        assert.deepEqual(
            column!.links.map((link) => [link.label, link.href, link.external]),
            [
                ["Phones", "/category/phones", false],
                ["page:brands", "/brands", false],
            ],
        );
    });

    it("shows an external link only with a label, opens it externally, and keeps the merchant's order", () => {
        const [column] = footerColumns(
            [
                {
                    id: "fc_help01",
                    title: { fa: "راهنما" },
                    source: "links",
                    links: [
                        {
                            id: "fl_ext001",
                            link: { v: 1, kind: "url", href: "https://blog.example.com/", label: { fa: "وبلاگ" } },
                        },
                        { id: "fl_deal01", link: { v: 1, kind: "deals" } },
                    ],
                },
            ],
            context("en"),
        );
        assert.deepEqual(
            column!.links.map((link) => [link.label, link.href, link.external]),
            [
                ["وبلاگ", "https://blog.example.com/", true],
                ["deals", "/deals", false],
            ],
        );
    });

    it("refuses unsafe or malformed values instead of rendering them", () => {
        const columns = footerColumns(
            [
                {
                    id: "fc_bad001",
                    title: { fa: "x" },
                    source: "links",
                    links: [{ id: "fl_js0001", link: "javascript:alert(1)" }],
                },
                { id: "fc_bad002", title: null, source: "links", links: [{ id: "fl_ok0001", link: { v: 1, kind: "deals" } }] },
                "nope",
            ],
            context(),
        );
        assert.deepEqual(columns, []);
        assert.deepEqual(footerColumns(undefined, context()), []);
    });

    it("labels: own label, then the target's name, then the template's", () => {
        const ctx = { locale: "fa", entities: { "product:7": { slug: "p", label: "گوشی", published: true } }, fallbackLabel };
        assert.equal(linkLabel({ v: 1, kind: "product", id: 7, label: { fa: "خرید" } }, ctx), "خرید");
        assert.equal(linkLabel({ v: 1, kind: "product", id: 7 }, ctx), "گوشی");
        assert.equal(linkLabel({ v: 1, kind: "page", key: "cart" }, ctx), "page:cart");
    });
});

describe("footer social, seals and contact", () => {
    it("lays social icons out evenly on phones and in one row on desktops", () => {
        assert.deepEqual(socialLayout(9), { "--social-cols": "5", "--social-row": "372px" });
        assert.deepEqual(socialLayout(7), { "--social-cols": "7", "--social-row": "288px" });
        assert.deepEqual(socialLayout(1), { "--social-cols": "1", "--social-row": "36px" });
    });

    it("builds profile URLs from fixed per-network templates", () => {
        assert.deepEqual(
            footerSocial([
                { network: "instagram", handle: "volta.shop" },
                { network: "whatsapp", handle: "989121234567" },
                { network: "myspace", handle: "x" },
                { network: "telegram", handle: "" },
            ]),
            [
                { network: "instagram", url: "https://www.instagram.com/volta.shop/" },
                { network: "whatsapp", url: "https://wa.me/989121234567" },
            ],
        );
    });

    it("links each seal to its provider's verification page", () => {
        assert.deepEqual(
            footerSeals([
                { provider: "enamad", id: "19077", code: "sScdOJOzhFxtcEqkjP7P" },
                { provider: "samandehi", id: "28177", code: "uiwkmcsirfthjyoejyoe" },
                { provider: "ecunion", id: "digikala.com", code: "35858775acf0232a8063" },
                { provider: "evil", id: "1", code: "2" },
            ]),
            [
                { provider: "enamad", href: "https://trustseal.enamad.ir/?id=19077&Code=sScdOJOzhFxtcEqkjP7P" },
                { provider: "samandehi", href: "https://logo.samandehi.ir/Verify.aspx?id=28177&p=uiwkmcsirfthjyoejyoe" },
                { provider: "ecunion", href: "https://ecunion.ir/verify/digikala.com?token=35858775acf0232a8063" },
            ],
        );
    });

    it("formats phones as tap-to-call links and hides an empty block", () => {
        const contact = footerContact(
            {
                phones: ["02161930000", "09121234567", "not-a-phone"],
                email: "help@volta.ir",
                hours: { fa: "۹ تا ۲۱" },
                address: null,
            },
            "fa",
        );
        assert.deepEqual(contact, {
            phones: [
                { display: "021-6193 0000", href: "tel:02161930000" },
                { display: "0912 123 4567", href: "tel:09121234567" },
            ],
            email: { display: "help@volta.ir", href: "mailto:help@volta.ir" },
            hours: "۹ تا ۲۱",
            address: null,
        });
        assert.equal(footerContact({ phones: [], email: null, hours: null, address: null }, "fa"), null);
    });
});

describe("footer copy", () => {
    type Catalog = Record<string, unknown>;
    const read = (locale: string, area: string): Catalog =>
        JSON.parse(readFileSync(new URL(`../../../../messages/composer/${locale}/${area}.json`, import.meta.url), "utf8"));
    const resolve = (catalog: Catalog, key: string) =>
        key
            .replace(/^composer\./, "")
            .split(".")
            .reduce<unknown>((node, part) => (node && typeof node === "object" ? (node as Catalog)[part] : undefined), catalog);

    for (const locale of ["fa", "en"]) {
        it(`every footer section key resolves in ${locale}`, () => {
            const catalog = { ...read(locale, "common"), sections: read(locale, "sections-footer") };
            const keys = FOOTER_SECTIONS.flatMap((definition) => [
                definition.label,
                definition.description,
                ...definition.settings.flatMap((field) => [field.label, ...(field.help ? [field.help] : [])]),
                ...["contact", "columns", "social", "about", "seals"].map((reason) => `composer.sections.footer.empty.${reason}`),
            ]);
            assert.deepEqual(
                keys.filter((key) => typeof resolve(catalog, key) !== "string"),
                [],
            );
            assert.equal(typeof resolve(catalog, BAZAAR_MANIFEST.site!.label), "string");
        });
    }
});
