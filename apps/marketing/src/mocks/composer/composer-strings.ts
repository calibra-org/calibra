/**
 * The Composer labels chapter 1's shot prints, copied from the storefront editor's Persian catalogues
 * (`apps/web/messages/composer/fa/<file>.json`) and keyed `<file>:<path>`. The landing ships no
 * editor catalogue, so the strings are copied; `composer-strings.test.ts` reads those files and
 * fails when a key disappears or its value changes, so a relabel in the editor never leaves a stale
 * mock behind (as `admin-strings.ts` does for the admin).
 */
export const COMPOSER_STRINGS = {
    "editor:topbar.publish": "انتشار",
    "editor:topbar.desktop": "دسکتاپ",
    "editor:topbar.mobile": "گوشی",
    "editor:save.unpublished": "پیش‌نویس، منتشرنشده",
    "editor:save.published": "همه‌چیز منتشر شده",
    "editor:outline.title": "بخش‌های صفحه",
    "common:pages.home": "صفحهٔ اصلی",
    "common:zones.header": "سربرگ",
    "common:zones.main": "محتوای صفحه",
    "common:zones.footer": "پایین صفحه (همه صفحه‌ها)",
    "common:shell.undo": "برگرداندن",
    "common:shell.redo": "انجام دوباره",
    "common:shell.published": "منتشر شد",
    "banners:hero.label": "بنر اصلی",
    "sections-home:deals_rail.label": "پیشنهاد شگفت‌انگیز",
    "sections-home:best_sellers.label": "پرفروش‌ترین‌ها",
    "sections-home:story.label": "متن و تصویر",
    "theme:panel.title": "پوسته",
    "theme:sections.presets": "پوسته‌های آماده",
    "theme:presets.teal_market": "بازار فیروزه‌ای",
    "theme:presets.amber_light": "کهربایی گرم",
    "theme:presets.violet_fashion": "مد بنفش",
    "theme:presets.terracotta_beauty": "زیبایی سفالی",
    "theme:presets.forest_organic": "سبز طبیعی",
    "theme:presets.mono_minimal": "ساده و تک‌رنگ",
} as const;

export type ComposerStringKey = keyof typeof COMPOSER_STRINGS;

/** A Composer label. */
export function composerString(key: ComposerStringKey): string {
    return COMPOSER_STRINGS[key];
}
