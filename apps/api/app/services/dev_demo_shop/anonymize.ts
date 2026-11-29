import { createHash } from "node:crypto";

import { asciiDigits } from "#services/dev_demo_shop/jalali";

/**
 * Reviews and questions on the source site are written by real people. The demo shop keeps what they
 * said (text, rating, date, reactions) but never who they are:
 *
 * - the author is replaced by a generated Persian name, **deterministic per review id** (a re-run
 *   gives the same fake name, two reviews by the same real person get unrelated names);
 * - user ids, profile handles, avatars and seller names are never read by the importer;
 * - phone numbers, emails and URLs inside the text are cut out ({@link stripPii}); a text that is
 *   mostly personal data is dropped entirely.
 */

const FIRST_NAMES = [
    "آرش",
    "بهار",
    "کیان",
    "نگار",
    "سامان",
    "مهسا",
    "پویا",
    "ترانه",
    "رامین",
    "شیدا",
    "امید",
    "یاسمن",
    "بردیا",
    "الناز",
    "فرهاد",
    "ستاره",
    "کاوه",
    "مینا",
    "نیما",
    "پرستو",
    "سینا",
    "رها",
    "آیدین",
    "هانیه",
    "میلاد",
    "سپیده",
    "شهاب",
    "نازنین",
    "بابک",
    "گلاره",
    "مازیار",
    "آناهیتا",
    "پدرام",
    "ساغر",
    "رضا",
    "مریم",
    "حامد",
    "زهره",
    "علی",
    "فاطمه",
];

const LAST_NAMES = [
    "رستمی",
    "کیانی",
    "مرادی",
    "شریفی",
    "نوروزی",
    "کاظمی",
    "افشار",
    "جهانگیری",
    "صالحی",
    "رحیمی",
    "پارسا",
    "مهرآبادی",
    "طاهری",
    "یزدانی",
    "فرهمند",
    "بهرامی",
    "سلطانی",
    "قاسمی",
    "نیک‌نام",
    "آزادی",
    "شکوهی",
    "اسدی",
    "کریمی",
    "امینی",
    "حسینی",
    "تهرانی",
    "ملکی",
    "زمانی",
    "روشن",
    "اکبری",
];

/** A stable fake Persian full name for a source record id (review / question / answer). */
export function fakePersianName(sourceId: string | number): string {
    const digest = createHash("sha256").update(`demo-reviewer:${sourceId}`).digest();
    const first = FIRST_NAMES[digest.readUInt16BE(0) % FIRST_NAMES.length]!;
    const last = LAST_NAMES[digest.readUInt16BE(2) % LAST_NAMES.length]!;
    return `${first} ${last}`;
}

/** A stable, obviously fake email for the required `reviewer_email` column. */
export function fakeReviewerEmail(sourceId: string | number): string {
    const digest = createHash("sha256").update(`demo-reviewer:${sourceId}`).digest("hex").slice(0, 12);
    return `reviewer-${digest}@demo.calibra.invalid`;
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const URL_RE = /\b(?:https?:\/\/|www\.)\S+/gi;
/** Iranian mobiles (`09…`, `+989…`, `00989…`, `989…`) and landlines (`0xx-xxxxxxxx`), spaces/dashes tolerated. */
const PHONE_RE = /(?:\+|00)?(?:98[\s-]?)?0?9\d(?:[\s-]?\d){8}|\b0\d{2,3}[\s-]?\d{3,4}[\s-]?\d{4}\b/g;
/** Any long digit run (card numbers, national ids, phones in any layout) — applied before {@link PHONE_RE}. */
const LONG_DIGITS_RE = /\+?\d(?:[\s-]?\d){9,}/g;

export interface StrippedText {
    text: string;
    removed: number;
}

/**
 * Remove emails, URLs, phone numbers and long digit runs from user text. Digits are normalised to
 * ASCII first so Persian-digit numbers are caught too.
 */
export function stripPii(input: string): StrippedText {
    let removed = 0;
    const cut = (_match: string) => {
        removed += 1;
        return "";
    };
    const text = asciiDigits(input)
        .replace(EMAIL_RE, cut)
        .replace(URL_RE, cut)
        .replace(LONG_DIGITS_RE, cut)
        .replace(PHONE_RE, cut)
        .replace(/[ \t]{2,}/g, " ")
        .trim();
    return { text, removed };
}

/**
 * Clean one user-written text for import: PII stripped, whitespace tidied. `null` when nothing
 * meaningful is left (empty, or the text was mostly personal data).
 */
export function cleanUserText(input: unknown, minLength = 2): string | null {
    if (typeof input !== "string") return null;
    const original = input.trim();
    if (original.length === 0) return null;
    const { text, removed } = stripPii(original);
    if (text.length < minLength) return null;
    if (removed > 0 && text.length < original.length * 0.4) return null;
    return text;
}
