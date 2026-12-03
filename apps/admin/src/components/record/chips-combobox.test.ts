import { describe, expect, it } from "vitest";

import { filterOptions, withCreateOption } from "./chips-combobox";

const options = [
    { id: 1, label: "کفش" },
    { id: 2, label: "Shoes", sublabel: "کفش ورزشی" },
    { id: 3, label: "Bags" },
];

describe("ChipsCombobox helpers", () => {
    it("filters a fixed list by label or sublabel, case-insensitively", () => {
        expect(filterOptions(options, "").map((o) => o.id)).toEqual([1, 2, 3]);
        expect(filterOptions(options, "shoe").map((o) => o.id)).toEqual([2]);
        expect(filterOptions(options, "کفش").map((o) => o.id)).toEqual([1, 2]);
    });

    it("offers «ایجاد» only when nothing matches the query exactly", () => {
        const create = (q: string) => `ایجاد «${q}»`;
        expect(withCreateOption(options, "", create)).toHaveLength(3);
        expect(withCreateOption(options, " bags ", create)).toHaveLength(3);
        const withRow = withCreateOption(options, "Hats", create);
        expect(withRow.at(-1)).toEqual({ id: "__create__:Hats", label: "ایجاد «Hats»" });
    });
});
