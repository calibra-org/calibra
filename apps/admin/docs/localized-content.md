# Localized content: one language at a time

How the admin edits shop text that exists in more than one language (titles, names, descriptions, SEO). Code: [`src/components/localized/`](../src/components/localized).

## The model

- **Each shop has one main language.** It is Persian (`fa`) today. Nothing in the admin may assume `fa` is the only possible main language: read it from `useEditingLocale().mainLocale`, never compare against `"fa"`.
- **Required fields live in the main language.** A title or name must exist in the main language; other languages are optional translations.
- **Other languages fall back to the main one.** A missing translation shows the main-language text (`displayLocalized`).
- **Slugs are one per item for every language.** A slug field is never per language.
- **A form edits ONE language, the editing language.** No form shows «عنوان (فارسی)» next to «عنوان (انگلیسی)». Labels never name the language («عنوان», not «عنوان (فارسی)»). A shop with 30 languages gets the same single field.
- **Lists, tables, headers and pickers show the main language** (`displayLocalized(value, mainLocale)`), whatever the interface language.

Stored translations in other languages are **kept**: the API, the database and the storefront still hold and serve them. The admin only stops showing them in forms.

## The API

```ts
import {
    useEditingLocale,      // { editingLocale, mainLocale, isMainLocale, direction }
    EditingLocaleProvider, // sets the editing language for the forms below it (not mounted yet)
    LocalizedInput,        // <Input> bound to value[editingLocale]; onChange gets the whole map back
    LocalizedTextarea,     // the same for <Textarea>
    useLocalizedControlProps, // { lang, dir } for a react-hook-form control
    localizedName,         // "title" + "fa" → "title.fa" (the RHF path of one language)
    readLocalized, writeLocalized, displayLocalized, fromTranslations, localizedPatch,
} from "#/components/localized";
import { localizedRowText, withTranslation } from "#/components/localized/translation-rows";
```

A localized value is a `LocalizedText`: `{ fa: "…", en: "…", … }`, holding **every stored language**. Seed it from the API's `translations` array with `fromTranslations(rows, "title")` (or `localizedRowText` for a taxonomy row). Never seed a form from the string the API resolved for the request (`Accept-Language`): under the English interface that string is English, and saving it into the main language would overwrite it.

Two ways to bind a field:

```tsx
/** Controlled state. */
<LocalizedInput id="page-title" value={title} onChange={setTitle} />

/** react-hook-form: register the editing language's path; the other keys stay as seeded. */
const { editingLocale, isMainLocale } = useEditingLocale();
<Input {...useLocalizedControlProps()} {...form.register(localizedName("title", editingLocale), {
    validate: (v) => (isMainLocale && !v.trim() ? t("titleRequired") : true),
})} />
```

## The save rule

**A save never wipes stored text in another language.** Every body builder sends the editing language only, or, where the API replaces a whole set, sends the other languages back exactly as stored. Never `null` or `""` for a language the form did not edit.

| Form | API semantics | What the admin sends |
|---|---|---|
| Collections, products (detail + quick edit), categories, brands, tags, attributes, terms, shipping methods | Translations upserted per language; an omitted language is untouched | `translations: [{ locale: editingLocale, … }]` only |
| Pages (create, settings, SEO) | `title.{locale}` / `seo.{locale}` keys; an omitted key is untouched; `title.en: null` **deletes** the English version with its SEO | Only the editing language's changed keys |
| Coupons | `translations` **replaces** the whole set | The set only when the editing language's description changed, and then every stored language resent as stored |

Two catches the builders handle:

- The product and taxonomy upsert merges every column of a row it is sent: a row without `description` writes `NULL`. So a row goes out complete (quick edit resends the stored description, purchase note and button text; the inspectors resend the stored description).
- The API resolves `name` / `title` for the request's `Accept-Language`. Display may use it; editing may not.

Tests per form type assert that a save leaves `en` intact: `collection-form.test.ts`, `pages/detail/form.test.ts`, `quick-edit-schema.test.ts`, `method-delivery.test.ts`, `coupon-form.test.ts`, `content-locale.test.ts`.

## Guards

- `raayti/one-language-fields` (`toolings/lint`): no text field pinned to a literal `lang`, no `register("titleEn")`, no `t("descriptionFa")`.
- `src/lib/i18n/one-language-labels.test.ts`: no message names a language in a field label, and no language-suffixed content key.

## Next: the editing-language switcher and the Translations page

Both are drop-ins on top of this:

1. **«زبان ویرایش» switcher.** A control in the record header (`RecordPage` header `actions`) that lists the shop's languages and wraps the record's form in `<EditingLocaleProvider mainLocale={shop.mainLocale} editingLocale={chosen}>`. Every `LocalizedInput`, `localizedName` path, body builder and required check already follows `editingLocale`, so nothing else changes. Remount the form on a switch (key the provider's child by the language) so validation and dirty state start fresh. When `editingLocale !== mainLocale`, show the main-language text as the field's placeholder (`displayLocalized`) and mark nothing required.
2. **The shop's main language.** When `GET /admin/shop` exposes `primary_locale` (the tenant already stores it), pass it from the authenticated layout's `ShopInfo` into one `EditingLocaleProvider` around the shell. `DEFAULT_MAIN_LOCALE` stays the fallback.
3. **Translations page.** A grid of records × languages, each cell an `EditingLocaleProvider` around the same field components, saving through the same body builders with that cell's language. The save rule holds unchanged: each save sends its own language only.
