import rule from "../rules/one-language-fields.js";

import { ruleTester } from "./helpers.js";

ruleTester.run("one-language-fields", rule, {
    valid: [
        /** The editing language comes from the context, never a literal. */
        "<Input lang={editingLocale} dir={direction} />",
        "<Input {...useLocalizedControlProps()} />",
        "<LocalizedInput value={title} onChange={setTitle} />",
        /** A `lang` on something that is not a field (a preview, a bdi) is fine. */
        '<div lang="fa" dir="rtl">{title}</div>',
        '<bdi lang="en">{slug}</bdi>',
        /** One field registered per editing language. */
        'form.register(localizedName("title", editingLocale))',
        'form.register("slug")',
        't("title")',
        't("fields.description")',
        /** Unrelated language options keep their names. */
        't("headerEn")',
        't("digitStyleFa")',
        /** Not a translate or register call. */
        'toast("titleEn")',
        'console.log("titleFa")',
    ],
    invalid: [
        { code: '<Input id="page-title-en" lang="en" dir="ltr" />', errors: [{ messageId: "pinnedLang", data: { lang: "en" } }] },
        { code: '<Textarea lang={"fa"} rows={3} />', errors: [{ messageId: "pinnedLang", data: { lang: "fa" } }] },
        { code: '<textarea lang="en" />', errors: [{ messageId: "pinnedLang", data: { lang: "en" } }] },
        { code: 'form.register("titleEn")', errors: [{ messageId: "suffixedField", data: { key: "titleEn" } }] },
        { code: 'register("descriptionFa")', errors: [{ messageId: "suffixedField", data: { key: "descriptionFa" } }] },
        { code: 't("titleFa")', errors: [{ messageId: "suffixedLabel", data: { key: "titleFa" } }] },
        {
            code: 'tList("fields.descriptionEn")',
            errors: [{ messageId: "suffixedLabel", data: { key: "fields.descriptionEn" } }],
        },
        { code: 't("seoEn")', errors: [{ messageId: "suffixedLabel", data: { key: "seoEn" } }] },
        { code: 'form.register("seoFaTitle")', errors: [{ messageId: "suffixedField", data: { key: "seoFaTitle" } }] },
    ],
});
