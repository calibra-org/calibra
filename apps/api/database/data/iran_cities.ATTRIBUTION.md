# Iran cities dataset — sources, licences, cleaning log

`iran_cities.json` (seeded by `database/seed_modules/system/iran_cities_seeder.ts`) and the county
files next to it (`iran_counties.json`, `iran_city_to_county.json`) are built at development time by
`scripts/build-iran-cities-data.ts` / `scripts/build-iran-counties-data.ts`. The app never fetches
these sources at runtime.

## Sources

| Data | Source | Licence |
| --- | --- | --- |
| Persian city names per province, counties | [sajaddp/list-of-cities-in-Iran](https://github.com/sajaddp/list-of-cities-in-Iran) (`dist/json/cities-filtered.json`, `counties.json`, `provinces.json`) | GPL-3.0. The names are used as factual geographic data (place names are facts, not creative expression); this file is the attribution. |
| English city names | [Wikidata](https://www.wikidata.org/) items that are an instance of "city of Iran" ([Q56557504](https://www.wikidata.org/wiki/Q56557504)), English label, matched by Persian label inside the same province | CC0 1.0 (public domain dedication) |

Province codes `IR-01` … `IR-31` follow the repo's own ordering in `regions_seeder.ts` (sajaddp's
province id − 99); they line up one-for-one with the Persian province names.

## Dataset shape

```json
[{ "provinceCode": "IR-07", "capital": "اهواز", "cities": [{ "seq": 11, "fa": "اهواز", "en": "Ahvaz" }] }]
```

`seq` is the stable suffix of the city's region code (`IR-07-011`). It was the city's alphabetical
position in the first build and never changes or gets reused afterwards, so existing
`customer_addresses.city_id` references keep pointing at the same city across rebuilds. Cities are
listed in Persian collation; the API lists the province capital first.

## Cleaning log (2026-11-30)

Audit of the original bundle (1,193 rows from the first build) against the current upstream data and
Wikidata. What was found and done:

1. **Municipal zones listed as cities — removed (37 rows).** Upstream lists a big city's districts as
   `<city><n>`: تبریز1–8 (IR-04), اهواز1–8 (IR-07), شیراز1–8 (IR-08), سبزوار1–2 (IR-10), بروجرد1–2
   (IR-16), بوشهر1–2 (IR-19), شهریار1–3 (IR-24), بجنورد1–2 (IR-29), بیرجند1–2 (IR-30). Every base city
   is in the list. Upstream also has خرم آباد1–3 and اسلام‌شهر1–3, which are skipped by the same rule.
   Migration `1750012300000_collapse_iran_city_zones` re-points every reference to a removed row at
   its base city and deletes it; the seeder skips any digit-suffixed name with a warning.
2. **A neighbourhood listed as a city — removed.** `تجریش` (IR-24) is part of Tehran (district 1);
   folded into `تهران` by the same migration (`IRAN_CITY_MERGES` in `app/services/iran_city_names.ts`).
   Upstream rows that are municipal districts are skipped too: `مشهد ثامن` (Mashhad's Samen district)
   and `یزد_منطقه تاریخی` (Yazd's historic district).
3. **Missing cities — 303 added.** The first build lacked every upstream city whose name had changed
   or been added since, including two province capitals (`خرم آباد`, `بندر عباس`) and many large
   cities such as `قایم شهر`, `نجف آباد`, `خمینی شهر`, `شاهین شهر`, `تربت حیدریه`, `تربت جام`,
   `چاه بهار`, `بستان آباد`, `اسلام آباد غرب`, `سرپل ذهاب`). They get new `seq`s after the existing
   ones. An upstream name already present under another spelling (spacing / ZWNJ / آ vs ا) is not
   added twice. Two new same-name cities of one province are disambiguated by county:
   `علی آباد (جیرفت)` / `علی آباد (ارزوییه)` (IR-09). `هشتپر (تالش)` keeps upstream's alternate name.
4. **Spelling fixes (madda lost in the first build) — 7 rows renamed in place, codes unchanged:**
   خیراباد → خیرآباد, قادراباد → قادرآباد (IR-08), شاهپوراباد → شاهپورآباد (IR-16), جعفراباد →
   جعفرآباد (IR-17), خسرواباد → خسروآباد, سعیداباد → سعیدآباد (IR-24), فخراباد → فخرآباد (IR-25).
   Upstream names are cleaned on the way in: Arabic ي/ك → Persian ی/ک, whitespace collapsed, a ZWNJ
   next to a space or at either end dropped (`گوزلدره‌ سفلی` → `گوزلدره سفلی`), a
   stand-alone `اباد` → `آباد`, `آبادغرب` → `آباد غرب`, `a/b` alternates reduced to the first name.
5. **Checked, nothing to fix:** no Latin letters or digits besides the zones, no Arabic ي/ك, no stray
   or doubled whitespace, no leading/trailing ZWNJ, no duplicates after normalization, list sorted.
6. **Wrong-province spot check.** 26 names occur in more than one province. Each was checked against
   upstream's county assignment and, where possible, the English Wikipedia
   [List of cities in Iran by province](https://en.wikipedia.org/wiki/List_of_cities_in_Iran_by_province)
   (2016 census): e.g. سردشت (West Azerbaijan, Khuzestan, Chaharmahal & Bakhtiari — Lordegan county,
   confirmed — and Hormozgan), کرند (Kermanshah; Golestan = "Korand", confirmed), مهر and میمه in
   Ilam (both confirmed), فیروزآباد (Fars, Lorestan, Ardabil), نورآباد (Fars, Lorestan), اردکان (Fars,
   Yazd). These are genuinely different towns sharing a name. لاهیجان (IR-04, Tabriz county),
   میرآباد (IR-06), سده and گرماب (IR-10), بهارستان (IR-19) aren't in the 2016 census table but carry a
   consistent county upstream and are most likely post-2016 city designations — kept.

## English names

1,102 of 1,458 cities have an English name from Wikidata. Labels are only taken when exactly one
"city of Iran" item of that province matches the Persian name, and only when they look like a place
name: Wikidata vandalism / CamelCase labels were rejected (`Kazerun7kj`, `ChamGolek`, `SalehShahr`,
`ShoolAbad`, `Yazdanshahr NajafAbad`). The other 356 (mostly towns added in step 3 and ambiguous
names) stay `null`, and the English UI falls back to the Persian name. Names are never transliterated
by hand.
