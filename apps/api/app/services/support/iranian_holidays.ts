/**
 * Iranian public holidays for Solar Hijri 1405 and 1406, the seed of `support_holidays` (the
 * support business calendar's days off, `docs/support.md` §4).
 *
 * - `fixed` rows are the Solar Hijri holidays (Nowruz 1–4 and 12–13 Farvardin, 14–15 Khordad,
 *   22 Bahman, 29 Esfand) converted with `jalaali-js`; they never move.
 * - `lunar` rows are the Lunar Hijri holidays placed with the Umm al-Qura calendar. Iran fixes the
 *   final dates by moon sighting, so any of them can land a day off: operators correct them in the
 *   console, and the seed is insert-only (it never overwrites or re-adds an edited or deleted row).
 *
 * `jalali` is for reading this file only. Two holidays on one day are two rows. Add the next year's
 * list as its own block before the year starts (the unit test checks the fixed rows against the
 * calendar, so a typo there fails CI).
 */

/** One seeded holiday. `date` is the Tehran day. */
export interface SeedHoliday {
    date: string;
    jalali: string;
    title: string;
    kind: "fixed" | "lunar";
}

export const IRANIAN_HOLIDAYS_1405_1406: readonly SeedHoliday[] = [
    { date: "2026-03-21", jalali: "1405/1/1", title: "عید نوروز", kind: "fixed" },
    { date: "2026-03-21", jalali: "1405/1/1", title: "تعطیل به مناسبت عید سعید فطر", kind: "lunar" },
    { date: "2026-03-22", jalali: "1405/1/2", title: "عید نوروز", kind: "fixed" },
    { date: "2026-03-23", jalali: "1405/1/3", title: "عید نوروز", kind: "fixed" },
    { date: "2026-03-24", jalali: "1405/1/4", title: "عید نوروز", kind: "fixed" },
    { date: "2026-04-01", jalali: "1405/1/12", title: "روز جمهوری اسلامی", kind: "fixed" },
    { date: "2026-04-02", jalali: "1405/1/13", title: "روز طبیعت", kind: "fixed" },
    { date: "2026-04-13", jalali: "1405/1/24", title: "شهادت امام جعفر صادق", kind: "lunar" },
    { date: "2026-05-27", jalali: "1405/3/6", title: "عید سعید قربان", kind: "lunar" },
    { date: "2026-06-04", jalali: "1405/3/14", title: "رحلت امام خمینی", kind: "fixed" },
    { date: "2026-06-04", jalali: "1405/3/14", title: "عید سعید غدیر خم", kind: "lunar" },
    { date: "2026-06-05", jalali: "1405/3/15", title: "قیام ۱۵ خرداد", kind: "fixed" },
    { date: "2026-06-24", jalali: "1405/4/3", title: "تاسوعای حسینی", kind: "lunar" },
    { date: "2026-06-25", jalali: "1405/4/4", title: "عاشورای حسینی", kind: "lunar" },
    { date: "2026-08-03", jalali: "1405/5/12", title: "اربعین حسینی", kind: "lunar" },
    { date: "2026-08-11", jalali: "1405/5/20", title: "رحلت رسول اکرم و شهادت امام حسن مجتبی", kind: "lunar" },
    { date: "2026-08-13", jalali: "1405/5/22", title: "شهادت امام رضا", kind: "lunar" },
    { date: "2026-08-21", jalali: "1405/5/30", title: "شهادت امام حسن عسکری", kind: "lunar" },
    { date: "2026-08-30", jalali: "1405/6/8", title: "میلاد رسول اکرم و امام جعفر صادق", kind: "lunar" },
    { date: "2026-11-13", jalali: "1405/8/22", title: "شهادت حضرت فاطمه زهرا", kind: "lunar" },
    { date: "2026-12-22", jalali: "1405/10/1", title: "ولادت امام علی", kind: "lunar" },
    { date: "2027-01-05", jalali: "1405/10/15", title: "مبعث رسول اکرم", kind: "lunar" },
    { date: "2027-01-23", jalali: "1405/11/3", title: "ولادت حضرت قائم", kind: "lunar" },
    { date: "2027-02-11", jalali: "1405/11/22", title: "پیروزی انقلاب اسلامی", kind: "fixed" },
    { date: "2027-02-28", jalali: "1405/12/9", title: "شهادت امام علی", kind: "lunar" },
    { date: "2027-03-09", jalali: "1405/12/18", title: "عید سعید فطر", kind: "lunar" },
    { date: "2027-03-10", jalali: "1405/12/19", title: "تعطیل به مناسبت عید سعید فطر", kind: "lunar" },
    { date: "2027-03-20", jalali: "1405/12/29", title: "ملی شدن صنعت نفت", kind: "fixed" },
    { date: "2027-03-21", jalali: "1406/1/1", title: "عید نوروز", kind: "fixed" },
    { date: "2027-03-22", jalali: "1406/1/2", title: "عید نوروز", kind: "fixed" },
    { date: "2027-03-23", jalali: "1406/1/3", title: "عید نوروز", kind: "fixed" },
    { date: "2027-03-24", jalali: "1406/1/4", title: "عید نوروز", kind: "fixed" },
    { date: "2027-04-01", jalali: "1406/1/12", title: "روز جمهوری اسلامی", kind: "fixed" },
    { date: "2027-04-02", jalali: "1406/1/13", title: "روز طبیعت", kind: "fixed" },
    { date: "2027-04-02", jalali: "1406/1/13", title: "شهادت امام جعفر صادق", kind: "lunar" },
    { date: "2027-05-16", jalali: "1406/2/26", title: "عید سعید قربان", kind: "lunar" },
    { date: "2027-05-24", jalali: "1406/3/3", title: "عید سعید غدیر خم", kind: "lunar" },
    { date: "2027-06-04", jalali: "1406/3/14", title: "رحلت امام خمینی", kind: "fixed" },
    { date: "2027-06-05", jalali: "1406/3/15", title: "قیام ۱۵ خرداد", kind: "fixed" },
    { date: "2027-06-14", jalali: "1406/3/24", title: "تاسوعای حسینی", kind: "lunar" },
    { date: "2027-06-15", jalali: "1406/3/25", title: "عاشورای حسینی", kind: "lunar" },
    { date: "2027-07-24", jalali: "1406/5/2", title: "اربعین حسینی", kind: "lunar" },
    { date: "2027-08-01", jalali: "1406/5/10", title: "رحلت رسول اکرم و شهادت امام حسن مجتبی", kind: "lunar" },
    { date: "2027-08-02", jalali: "1406/5/11", title: "شهادت امام رضا", kind: "lunar" },
    { date: "2027-08-10", jalali: "1406/5/19", title: "شهادت امام حسن عسکری", kind: "lunar" },
    { date: "2027-08-19", jalali: "1406/5/28", title: "میلاد رسول اکرم و امام جعفر صادق", kind: "lunar" },
    { date: "2027-11-02", jalali: "1406/8/11", title: "شهادت حضرت فاطمه زهرا", kind: "lunar" },
    { date: "2027-12-11", jalali: "1406/9/20", title: "ولادت امام علی", kind: "lunar" },
    { date: "2027-12-25", jalali: "1406/10/4", title: "مبعث رسول اکرم", kind: "lunar" },
    { date: "2028-01-12", jalali: "1406/10/22", title: "ولادت حضرت قائم", kind: "lunar" },
    { date: "2028-02-11", jalali: "1406/11/22", title: "پیروزی انقلاب اسلامی", kind: "fixed" },
    { date: "2028-02-17", jalali: "1406/11/28", title: "شهادت امام علی", kind: "lunar" },
    { date: "2028-02-26", jalali: "1406/12/7", title: "عید سعید فطر", kind: "lunar" },
    { date: "2028-02-27", jalali: "1406/12/8", title: "تعطیل به مناسبت عید سعید فطر", kind: "lunar" },
    { date: "2028-03-19", jalali: "1406/12/29", title: "ملی شدن صنعت نفت", kind: "fixed" },
];
