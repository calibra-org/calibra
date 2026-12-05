import type { ScriptBeat } from "#/lib/in-view-script";

/**
 * Chapter 1's Composer script (craft §2.6 ۱٫۰), in ms after 40% of the shot is visible. Ordering is
 * drag-and-drop in the product, so the beat that carries the chapter is a section dragged above
 * another. The last beat's toast settles by 4.5 s (spring 415 ms), inside the 5 s rule.
 *
 * - `hover` 300: the pointer rests on the banner: its outline and type chip «بنر اصلی»;
 * - `lift` 1000: «پرفروش‌ترین‌ها» is picked up in the outline (lifted, ringed), and its section is
 *   outlined on the canvas;
 * - `move` 1400: it moves above «پیشنهاد شگفت‌انگیز» in the outline and on the canvas at once, a
 *   WAAPI FLIP (`#/lib/flip`) over the stylesheet's new `order`;
 * - `drop` 2100: the row settles, still selected;
 * - `theme` 2700: the theme card picks «کهربایی گرم» and the shop's colour crossfades to it (400 ms);
 * - `publish` 3700: «انتشار» is pressed;
 * - `published` 4000: the draft line reads «همه‌چیز منتشر شده» and the toast «منتشر شد» rises.
 */
export const COMPOSER_BEATS: readonly ScriptBeat[] = [
    { step: "hover", at: 300 },
    { step: "lift", at: 1000 },
    { step: "move", at: 1400 },
    { step: "drop", at: 2100 },
    { step: "theme", at: 2700 },
    { step: "publish", at: 3700 },
    { step: "published", at: 4000 },
];

/** The beat the FLIP reorder plays on. */
export const COMPOSER_FLIP_STEP = "move";
