import { fileURLToPath } from "node:url";
import sharp, { type OverlayOptions } from "sharp";

/**
 * LOCAL-DEV ONLY. Composes demo banner artwork for the demo shops from their own product photos,
 * the shop's brand colour and a Persian headline — original artwork, never a copy of the source
 * marketplace's banners. Everything is drawn with sharp (SVG shapes + Pango text), so it runs
 * offline. Text is set in Vazirmatn, the storefront's own face, from the static files bundled in
 * `resources/fonts/vazirmatn/` (OFL): the API image has no system fonts, so Pango would otherwise
 * draw every Persian glyph as a missing-glyph box.
 */

const FONT = "Vazirmatn";

/** The bundled file for each Pango weight the banners use; anything else falls back to Bold. */
const FONT_FILES: Record<string, string> = {
    normal: "Vazirmatn-Regular.ttf",
    bold: "Vazirmatn-Bold.ttf",
    heavy: "Vazirmatn-Black.ttf",
};

/** `resources/fonts/vazirmatn/<file>`, resolved from this module (the same layout in source and build). */
function fontFile(weight: string): string {
    const file = FONT_FILES[weight] ?? FONT_FILES.bold!;
    return fileURLToPath(new URL(`../../../resources/fonts/vazirmatn/${file}`, import.meta.url));
}

export interface Rgb {
    r: number;
    g: number;
    b: number;
}

export interface Oklch {
    l: number;
    c: number;
    h: number;
}

/** Parses `oklch(60% 0.14 175)` (lightness as % or 0–1). Returns `null` for anything else. */
export function parseOklch(css: string): Oklch | null {
    const match = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)/i.exec(css.trim());
    if (!match) return null;
    const l = Number(match[1]) / (match[2] === "%" ? 100 : 1);
    return { l, c: Number(match[3]), h: Number(match[4]) };
}

function gammaEncode(x: number): number {
    const v = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, v)) * 255);
}

/** OKLCH → sRGB (clamped). */
export function oklchToRgb({ l, c, h }: Oklch): Rgb {
    const rad = (h * Math.PI) / 180;
    const a = c * Math.cos(rad);
    const b = c * Math.sin(rad);
    const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return {
        r: gammaEncode(4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_),
        g: gammaEncode(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_),
        b: gammaEncode(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_),
    };
}

export function hex({ r, g, b }: Rgb): string {
    return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** A colour theme derived from one brand accent: deep, base and soft tones of the same hue. */
export interface ArtTheme {
    deep: string;
    base: string;
    bright: string;
    soft: string;
    ink: string;
}

export function themeFrom(accent: Oklch, hueShift = 0): ArtTheme {
    const h = (accent.h + hueShift + 360) % 360;
    const c = Math.max(accent.c, 0.09);
    return {
        deep: hex(oklchToRgb({ l: 0.3, c: c * 0.8, h })),
        base: hex(oklchToRgb({ l: Math.min(accent.l, 0.55), c, h })),
        bright: hex(oklchToRgb({ l: 0.72, c: c * 0.9, h: (h + 25) % 360 })),
        soft: hex(oklchToRgb({ l: 0.95, c: 0.03, h })),
        ink: hex(oklchToRgb({ l: 0.28, c: c * 0.7, h })),
    };
}

function escapeMarkup(text: string): string {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

interface RenderedText {
    input: Buffer;
    width: number;
    height: number;
}

/** One block of right-aligned Persian text (Pango), wrapped to `width`. */
async function text(
    content: string,
    options: { size: number; color: string; weight?: string; width: number },
): Promise<RenderedText> {
    const weight = options.weight ?? "bold";
    const markup = `<span foreground="${options.color}" weight="${weight}">${escapeMarkup(content)}</span>`;
    const { data, info } = await sharp({
        text: {
            text: markup,
            font: `${FONT} ${options.size}`,
            fontfile: fontFile(weight),
            rgba: true,
            dpi: 72,
            width: options.width,
            align: "right",
            wrap: "word",
        },
    })
        .png()
        .toBuffer({ resolveWithObject: true });
    return { input: data, width: info.width, height: info.height };
}

/** A rounded white "stage" holding a product photo (contained, never cropped) with a soft shadow. */
async function stage(photo: Buffer, size: number): Promise<{ input: Buffer; size: number; pad: number }> {
    const radius = Math.round(size * 0.12);
    const pad = Math.round(size * 0.08);
    const inner = Math.round(size * 0.8);
    const product = await sharp(photo)
        .resize(inner, inner, { fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 1 } })
        .flatten({ background: "#ffffff" })
        .png()
        .toBuffer();
    const card = await sharp({ create: { width: size, height: size, channels: 4, background: "#ffffff" } })
        .composite([
            { input: product, top: Math.round((size - inner) / 2), left: Math.round((size - inner) / 2) },
            {
                input: Buffer.from(
                    `<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${radius}" fill="#fff"/></svg>`,
                ),
                blend: "dest-in",
            },
        ])
        .png()
        .toBuffer();
    const full = size + pad * 2;
    const shadow = await sharp(
        Buffer.from(
            `<svg width="${full}" height="${full}"><rect x="${pad}" y="${pad + Math.round(pad / 2)}" width="${size}" height="${size}" rx="${radius}" fill="#000" fill-opacity="0.28"/></svg>`,
        ),
    )
        .blur(Math.max(1, pad / 2.2))
        .png()
        .toBuffer();
    const input = await sharp(shadow)
        .composite([{ input: card, top: pad, left: pad }])
        .png()
        .toBuffer();
    return { input, size: full, pad };
}

/** A pill-shaped call-to-action with its label. */
async function pill(label: string, options: { size: number; fill: string; color: string }): Promise<RenderedText> {
    const label_ = await text(label, { size: options.size, color: options.color, width: 600 });
    const h = Math.round(options.size * 2.1);
    const w = label_.width + Math.round(options.size * 2.4);
    const input = await sharp(
        Buffer.from(
            `<svg width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${h / 2}" fill="${options.fill}"/></svg>`,
        ),
    )
        .composite([{ input: label_.input, top: Math.round((h - label_.height) / 2), left: Math.round((w - label_.width) / 2) }])
        .png()
        .toBuffer();
    return { input, width: w, height: h };
}

export interface BannerCopy {
    headline: string;
    subline: string;
    cta: string;
}

export type HeroFormat = "desktop" | "mobile";

const HERO_SIZE: Record<HeroFormat, { width: number; height: number }> = {
    desktop: { width: 1800, height: 500 },
    mobile: { width: 1200, height: 600 },
};

/**
 * A home hero banner: brand-hue gradient with soft light shapes, two or three product photos on
 * white stages along the left, and (unless `copy` is null — the merchant's overlay copy is then
 * drawn by the storefront) a right-aligned Persian headline, subline and CTA pill on the right.
 */
export async function heroArt(photos: Buffer[], theme: ArtTheme, copy: BannerCopy | null, format: HeroFormat): Promise<Buffer> {
    const { width: W, height: H } = HERO_SIZE[format];
    const desktop = format === "desktop";
    const background = Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
<defs>
<linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
<stop offset="0" stop-color="${theme.bright}"/><stop offset="0.45" stop-color="${theme.base}"/><stop offset="1" stop-color="${theme.deep}"/>
</linearGradient>
<radialGradient id="glow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#fff" stop-opacity="0.35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
<pattern id="dots" width="28" height="28" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="2" fill="#fff" fill-opacity="0.12"/></pattern>
</defs>
<rect width="${W}" height="${H}" fill="url(#g)"/>
<circle cx="${desktop ? 470 : 330}" cy="${H * 0.55}" r="${desktop ? 420 : 380}" fill="url(#glow)"/>
<circle cx="${W - (desktop ? 160 : 120)}" cy="${-H * 0.18}" r="${H * 0.55}" fill="#fff" fill-opacity="0.07"/>
<circle cx="${W * 0.62}" cy="${H * 1.1}" r="${H * 0.45}" fill="#fff" fill-opacity="0.06"/>
<rect x="${desktop ? 60 : 40}" y="${desktop ? 40 : 40}" width="${desktop ? 300 : 220}" height="${desktop ? 140 : 140}" fill="url(#dots)"/>
</svg>`);
    const layers: OverlayOptions[] = [];
    const spots = desktop
        ? [
              { size: 250, left: 70, top: 175 },
              { size: 380, left: 280, top: 45 },
              { size: 250, left: 690, top: 175 },
          ]
        : [
              { size: 220, left: 40, top: 70 },
              { size: 360, left: 150, top: 130 },
          ];
    const order = desktop ? [0, 2, 1] : [0, 1];
    for (const index of order) {
        const photo = photos[index % Math.max(1, photos.length)];
        const spot = spots[index];
        if (!photo || !spot) continue;
        const s = await stage(photo, spot.size);
        layers.push({ input: s.input, left: spot.left - s.pad, top: spot.top - s.pad });
    }
    if (copy) {
        const textWidth = desktop ? 760 : 600;
        const right = W - (desktop ? 110 : 60);
        const headline = await text(copy.headline, {
            size: desktop ? 76 : 80,
            color: "#ffffff",
            weight: "heavy",
            width: textWidth,
        });
        const subline = await text(copy.subline, {
            size: desktop ? 34 : 42,
            color: "#ffffffdd",
            weight: "normal",
            width: textWidth,
        });
        const cta = await pill(copy.cta, { size: desktop ? 28 : 36, fill: "#ffffff", color: theme.ink });
        const gap = desktop ? 22 : 20;
        const blockHeight = headline.height + gap + subline.height + gap * 1.6 + cta.height;
        let top = Math.round((desktop ? H : H * 0.9) / 2 - blockHeight / 2);
        layers.push({ input: headline.input, left: right - headline.width, top });
        top += headline.height + gap;
        layers.push({ input: subline.input, left: right - subline.width, top });
        top += subline.height + Math.round(gap * 1.6);
        layers.push({ input: cta.input, left: right - cta.width, top });
    }
    return sharp(background).composite(layers).png().toBuffer();
}

/**
 * A promo tile (900×450): a soft tint of the brand hue, one product photo on a white stage at the
 * left, a dark headline, a subline and a small accent pill on the right.
 */
export async function promoArt(photo: Buffer | undefined, theme: ArtTheme, copy: BannerCopy): Promise<Buffer> {
    const W = 900;
    const H = 450;
    const background = Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
<defs><linearGradient id="g" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${theme.soft}"/><stop offset="1" stop-color="#ffffff"/></linearGradient></defs>
<rect width="${W}" height="${H}" fill="url(#g)"/>
<circle cx="230" cy="250" r="230" fill="${theme.base}" fill-opacity="0.16"/>
<circle cx="${W - 40}" cy="30" r="110" fill="${theme.bright}" fill-opacity="0.18"/>
</svg>`);
    const layers: OverlayOptions[] = [];
    if (photo) {
        const s = await stage(photo, 290);
        layers.push({ input: s.input, left: 48 - s.pad, top: 80 - s.pad });
    }
    const right = W - 56;
    const headline = await text(copy.headline, { size: 76, color: theme.ink, weight: "heavy", width: 500 });
    const subline = await text(copy.subline, { size: 38, color: "#4b5563", weight: "normal", width: 500 });
    const cta = await pill(copy.cta, { size: 32, fill: theme.base, color: "#ffffff" });
    const blockHeight = headline.height + 16 + subline.height + 28 + cta.height;
    let top = Math.round(H / 2 - blockHeight / 2);
    layers.push({ input: headline.input, left: right - headline.width, top });
    top += headline.height + 16;
    layers.push({ input: subline.input, left: right - subline.width, top });
    top += subline.height + 28;
    layers.push({ input: cta.input, left: right - cta.width, top });
    return sharp(background).composite(layers).png().toBuffer();
}
