import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * The demo-shop importer (`dev:demo-shop`) decoded only a handful of HTML entities in the source
 * marketplace's text and then HTML-escaped the result, so descriptions were stored with
 * `&amp;laquo;` (shown to shoppers and in the admin editor as a literal `&laquo;`) and plain-text
 * fields (short description, key features, warranty, specs, reviews) with a literal `&laquo;`.
 * `htmlToPlain` now decodes every entity once; this repairs rows imported before the fix.
 *
 * Only typographic entities are rewritten, to their characters, whether escaped once (`&laquo;`) or
 * twice (`&amp;laquo;`). The markup-significant ones (`&amp;` `&lt;` `&gt;` `&quot;`) are left alone:
 * in HTML they are correct as written. The characters are safe in HTML text, plain text and JSON
 * strings alike. Idempotent: a repaired row no longer matches the WHERE pattern. No down: the old
 * text was wrong.
 */
const ENTITIES: ReadonlyArray<readonly [string, number]> = [
    ["laquo", 0xab],
    ["raquo", 0xbb],
    ["nbsp", 0xa0],
    ["zwnj", 0x200c],
    ["zwj", 0x200d],
    ["lrm", 0x200e],
    ["rlm", 0x200f],
    ["shy", 0xad],
    ["lsquo", 0x2018],
    ["rsquo", 0x2019],
    ["ldquo", 0x201c],
    ["rdquo", 0x201d],
    ["ndash", 0x2013],
    ["mdash", 0x2014],
    ["hellip", 0x2026],
    ["bull", 0x2022],
    ["middot", 0xb7],
    ["times", 0xd7],
    ["divide", 0xf7],
    ["plusmn", 0xb1],
    ["deg", 0xb0],
];

/**
 * Numeric quotes the source wrote as `&#34;` / `&#39;` (spec values: `13"`). In a jsonb string the
 * double quote must stay escaped, so it gets its own replacement there.
 */
const QUOTES: ReadonlyArray<readonly [string, string, string]> = [
    ["#34", "chr(34)", `'\\"'`],
    ["#39", "chr(39)", "chr(39)"],
];

/** `{0,1}`, not `?`: knex reads a `?` in raw SQL as a binding placeholder. */
const MATCH = `'&(amp;){0,1}(${[...ENTITIES.map(([name]) => name), ...QUOTES.map(([name]) => name)].join("|")});'`;

/**
 * `replace(replace(… expr …, '&amp;laquo;', chr(171)), '&laquo;', chr(171))` over every entity:
 * the double-escaped form first, then the single one.
 */
function decoded(expr: string, json: boolean): string {
    let out = expr;
    const pairs: Array<readonly [string, string]> = [
        ...ENTITIES.map(([name, code]) => [name, `chr(${code})`] as const),
        ...QUOTES.map(([name, text, inJson]) => [name, json ? inJson : text] as const),
    ];
    for (const [name, replacement] of pairs) {
        out = `replace(replace(${out}, '&amp;${name};', ${replacement}), '&${name};', ${replacement})`;
    }
    return out;
}

/** Text columns and jsonb (array-of-strings) columns per table. */
const TARGETS: ReadonlyArray<{ table: string; text: string[]; json: string[] }> = [
    {
        table: "product_translations",
        text: ["description", "short_description", "warranty"],
        json: ["key_features"],
    },
    { table: "product_brand_translations", text: ["description"], json: [] },
    { table: "product_category_translations", text: ["description"], json: [] },
    { table: "product_custom_attributes", text: ["name"], json: ["values"] },
    { table: "product_reviews", text: ["title", "body"], json: ["pros", "cons"] },
];

export default class extends BaseSchema {
    async up() {
        for (const { table, text, json } of TARGETS) {
            for (const column of text) {
                this.schema.raw(
                    `UPDATE "${table}" SET "${column}" = ${decoded(`"${column}"`, false)} WHERE "${column}" ~ ${MATCH}`,
                );
            }
            for (const column of json) {
                this.schema.raw(
                    `UPDATE "${table}" SET "${column}" = (${decoded(`"${column}"::text`, true)})::jsonb WHERE "${column}"::text ~ ${MATCH}`,
                );
            }
        }
    }

    async down() {
        /** Nothing to restore: the escaped text was the bug. */
    }
}
