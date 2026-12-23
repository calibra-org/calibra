/**
 * The shops the sign-up's preview shows (`apps/marketing/src/mocks/signup-preview`), read off the sample
 * shops themselves: one home page per kind of shop, opened in a browser on a running local spin, its
 * words, prices, colours and pictures written to the landing. Run it again after a sample shop changes:
 *
 *     node apps/api/scripts/build-signup-shops.mjs [origin, default web.local.raayti.localhost:13143]
 *
 * Writes `apps/marketing/src/content/signup-shops.json` and `apps/marketing/public/art/shops/<kind>/`.
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import sharp from "sharp";

const HOST = process.argv[2] ?? "web.local.raayti.localhost:13143";
const SHOPS = {
    fashion: "avan",
    digital: "electro",
    beauty: "rozha",
    home: "khaneno",
    food: "banooch",
    jewellery: "zarnab",
    handicraft: "honarkade",
    other: "hamechiz",
};
/** How many products the rail shows, and the picture sizes: about twice what the window draws. */
const DEALS = 7;
const SIZES = { hero: [1440, 72], pair: [760, 72], tile: [440, 72], deal: [240, 76], offer: [150, 74] };

const marketing = path.join(import.meta.dirname, "../../marketing");
const art = path.join(marketing, "public/art/shops");
const { chromium } = createRequire(path.join(marketing, "package.json"))("@playwright/test");

/** Runs in the page: what the home says, and where its pictures are. */
function readHome() {
    const all = (selector, root = document) => [...root.querySelectorAll(selector)];
    const text = (element) => element?.textContent.trim() ?? "";
    const own = (element) =>
        [...element.childNodes]
            .filter((node) => node.nodeType === 3)
            .map((node) => node.data)
            .join("")
            .trim();
    const style = (element) => getComputedStyle(element);
    const original = (image) => new URL(image.currentSrc || image.src).searchParams.get("url") ?? image.src;

    const sections = all("main section");
    const strip = all("main a").find((link) => link.textContent.includes("همین حالا"));
    const rail = sections.find((section) => section.querySelector("article") && text(section).startsWith("پیشنهادهای ویژه"));
    const banners = (section) =>
        all("a", section).map((link) => {
            const [title, second] = all("bdi", link).map(text);
            return { title, second, photo: original(link.querySelector("img")) };
        });
    const rows = sections.filter((section) => !section.querySelector("article") && section !== sections[0]);
    const photos = (section) => all("img", section).length;
    const tiles = rows.find((section) => photos(section) === 4 && !section.querySelector("h2"));
    const pair = rows.find((section) => photos(section) === 2 && !section.querySelector("h2"));
    const offers = rows.filter(
        (section) => photos(section) === 4 && /^(تخفیف|برترین)‌های/.test(text(section.querySelector("h2"))),
    );
    const [hero] = banners(sections[0]);
    const place = all("header button").find((button) => text(button).includes("انتخاب آدرس"));
    const [, from, to] = style(strip).backgroundImage.match(/(oklch\([^)]*\)).*?(oklch\([^)]*\))/);
    return {
        colors: {
            accent: style(all("header a span").find((span) => own(span).length === 1)).backgroundColor,
            ink: style(all("span", place).at(-1)).color,
            from,
            to,
            soft: style(all("main nav li a > span:first-child")[3]).backgroundColor,
            wash: style(document.querySelector("header form")).backgroundColor,
        },
        onSale: text(strip.querySelector("span")),
        categories: all("header nav a").map(text).slice(1, 6),
        hero: { title: hero.title, subtitle: hero.second, photo: hero.photo },
        tiles: banners(tiles).map(({ title, photo }) => ({ title, photo })),
        pair: banners(pair).map(({ title, photo }) => ({ title, photo })),
        deals: all("article", rail).map((card) => {
            const spans = all("span", card).map(own).filter(Boolean);
            const price = spans.findIndex((value) => value === "تومان") - 1;
            return {
                name: text(card.querySelector("a bdi")),
                price: spans[price],
                was: own(card.querySelector("del")) || text(card.querySelector("del")).replace(/^[^۰-۹]*/, ""),
                off: spans.find((value) => value.startsWith("٪")),
                photo: original(card.querySelector("img")),
            };
        }),
        offers: offers.slice(0, 4).map((card) => ({
            title: text(card.querySelector("h2")),
            photos: all("img", card).map(original),
            off: all("li", card).map((item) => /٪[۰-۹]+/.exec(text(item))?.[0] ?? ""),
        })),
    };
}

/** Enough of a long product name for its two lines on the card. */
const shorten = (name) => (name.length > 64 ? `${name.slice(0, name.lastIndexOf(" ", 62))}…` : name);

async function picture(url, size, file) {
    const [width, quality] = SIZES[size];
    const answer = await fetch(url);
    if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
    const input = sharp(Buffer.from(await answer.arrayBuffer())).resize({ width, withoutEnlargement: true });
    await writeFile(path.join(art, file), await input.webp({ quality }).toBuffer());
}

const browser = await chromium.launch();
const context = await browser.newContext({ ignoreHTTPSErrors: true, locale: "fa-IR", viewport: { width: 1280, height: 2600 } });
const shops = {};
await rm(art, { recursive: true, force: true });
for (const [kind, slug] of Object.entries(SHOPS)) {
    const page = await context.newPage();
    await page.goto(`https://${slug}.${HOST}/`, { waitUntil: "load" });
    await page.waitForTimeout(1500);
    const { hero, tiles, pair, deals, offers, ...rest } = await page.evaluate(readHome);
    await page.close();
    const shown = deals.slice(0, DEALS);
    await mkdir(path.join(art, kind), { recursive: true });
    await Promise.all([
        picture(hero.photo, "hero", `${kind}/hero.webp`),
        ...tiles.map((tile, index) => picture(tile.photo, "tile", `${kind}/tile-${index + 1}.webp`)),
        ...pair.map((banner, index) => picture(banner.photo, "pair", `${kind}/pair-${index + 1}.webp`)),
        ...shown.map((deal, index) => picture(deal.photo, "deal", `${kind}/deal-${index + 1}.webp`)),
        ...offers.flatMap((offer, card) =>
            offer.photos.map((photo, index) => picture(photo, "offer", `${kind}/offer-${card + 1}-${index + 1}.webp`)),
        ),
    ]);
    shops[kind] = {
        ...rest,
        hero: { title: hero.title, subtitle: hero.subtitle },
        tiles: tiles.map((tile) => tile.title),
        pair: pair.map((banner) => banner.title),
        deals: shown.map(({ photo: _photo, name, ...deal }) => ({ name: shorten(name), ...deal })),
        offers: offers.map(({ title, off }) => ({ title, off })),
    };
}
await browser.close();
await writeFile(path.join(marketing, "src/content/signup-shops.json"), `${JSON.stringify(shops, null, 4)}\n`);
