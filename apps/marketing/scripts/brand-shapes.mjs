/**
 * The Raayti identity as shapes: the one source of every file in `public/brand`
 * (`render-brand.mjs` writes them, `brand-shapes.test.ts` keeps them in step). The mark and both
 * names were redrawn over the owner's brand sheet and fitted to its edges (2026-12-22): over 99% overlap. Each is drawn in its own
 * box; {@link SIZES} gives the box each path fills.
 */

/** The brand palette, as on the sheet. */
export const PALETTE = {
    purple: "#7A5CFF",
    violet: "#9B7BFF",
    lavender: "#D7C6FF",
    ink: "#0B0A14",
    slate: "#48465C",
    cloud: "#F5F4FA",
};

const MARK = {
    /** The sheet of light: the apex down to the curved cut. */
    top: "M343.1 85.2 C361.8 54.5 383.4 40.4 413.9 40.4 C439.9 40.4 464.4 56.8 481.1 85.2 L647.4 366.7 C594.9 347.1 571 341.5 543.9 341.5 C478.2 341.5 433.7 356.8 319.6 412.7 C177.6 482.4 99.2 524.7 58.4 551.9 Z",
    /** The «ر»: the foot at the right. */
    leg: "M630.3 363.1 L647.4 366.7 L753 547.2 C761.4 561.6 766.2 577 766.2 590 C766.2 627.2 738.6 656 701.3 656 L583.4 656 C570.5 656 554.3 648.5 544.9 638.1 L391.4 468.3 L543.2 468.3 C593.8 468.3 619.2 440.4 630.3 363.1 Z",
    /** The dark fold behind both; it runs on under them, so no seam shows. The one-colour mark leaves it out. */
    fold: "M583.4 656 L113.5 656 C73.4 656 44.2 628.1 44.2 590 C44.2 579.3 50.2 562.8 58.4 551.9 L90 520 L130 498 L186 464 L320 398 L401 360 L535 328 L618 345 L634 358 L640 385 L640 440 C622 474 594 486 550 486 L425 486 L560 634 Z",
};

const EN = [
    "M92.4 76.4 L235.4 76.4 C327.2 76.4 367.5 115.8 367.5 177.9 C367.5 219.7 343 267.1 295.4 278.6 L373.9 367.7 L283.2 367.7 L161.5 229.7 L235.4 229.7 C269.8 229.7 287.6 210.6 287.6 182.4 C287.6 153.3 266.3 142.3 240.5 142.3 L96.7 142.3 L104.3 102.2 Z",
    "M135.9 148.4 L164.6 234.3 L151.4 367.5 L69.9 367.5 L91.4 213 Z",
    "M407.8 177.7 C432 168 461 162.5 493 162.5 C556.9 162.5 587.6 189.1 587.6 230.5 L587.6 367.6 L526 367.6 L526 347 C515.4 361.8 485.3 372.3 457.3 372.3 C404.3 372.3 382.1 344.9 382.1 310.8 C382.1 263.1 425.4 244 467.2 244 L526 244 C526 217.1 508.5 209.6 479.7 209.6 C459.8 209.6 440.6 212.7 414.9 222.7 Z",
    "M524.5 282.7 L480.6 282.7 C462.5 282.7 445.2 288.7 445.2 307.2 C445.2 321.1 458.6 329.5 480.6 329.5 C499 329.5 524.5 319.5 524.5 303.7 Z",
    "M634 177.7 C658.1 168 687.1 162.5 719.1 162.5 C783 162.5 813.7 189.1 813.7 230.5 L813.7 367.6 L752.2 367.6 L752.2 347 C741.6 361.8 711.4 372.3 683.5 372.3 C630.4 372.3 608.2 344.9 608.2 310.8 C608.2 263.1 651.6 244 693.4 244 L752.2 244 C752.2 217.1 734.6 209.6 705.8 209.6 C685.9 209.6 666.7 212.7 641.1 222.7 Z",
    "M750.7 282.7 L706.7 282.7 C688.6 282.7 671.4 288.7 671.4 307.2 C671.4 321.1 684.7 329.5 706.7 329.5 C725.2 329.5 750.7 319.5 750.7 303.7 Z",
    "M815 164.8 L886.5 164.8 L936.6 291.6 L987.6 164.8 L1053.6 164.8 L963.9 375.5 C936.9 442.2 908.2 454.8 851.9 454.8 C836.7 454.8 827.8 451.3 830.6 446 L838 397.1 C829.9 398.5 844.8 399.2 858 399.2 C882.1 399.2 895 387.8 904.6 363 Z",
    "M1078.4 106.7 L1142.9 106.7 L1142.9 164.6 L1200.9 164.6 L1200.9 212.7 L1142.9 212.7 L1142.9 297.1 C1142.9 307.6 1153 319 1167 319 C1175.6 319 1185.1 318.5 1200.9 315.8 L1200.9 364.4 C1174.6 369.4 1166 370.3 1157 370.3 C1109.1 370.3 1078.4 351.8 1078.4 300.1 L1078.4 212.7 L1060 212.7 L1065.7 164.6 L1078.4 164.6 Z",
    "M1234.2 164.9 L1299.2 164.9 L1299.2 367.9 L1234.2 367.9 Z",
    "M1302.9 121.8 C1302.9 140.9 1287.4 156.3 1268.3 156.3 C1249.2 156.3 1233.8 140.9 1233.8 121.8 C1233.8 102.7 1249.2 87.2 1268.3 87.2 C1287.4 87.2 1302.9 102.7 1302.9 121.8 Z",
].join(" ");

const FA = [
    "M1029.1 193.6 L970.9 214.9 C958.1 219.6 940.9 231.7 934.3 265.5 L919.9 338 C912.1 377.4 873.2 392 807.9 402.4 L781.4 489.2 C919 465.4 982.4 438.3 1000 343.8 Z",
    "M917.7 61.6 L831.3 94.6 L778.2 367.2 C851.3 342.8 866.3 328.5 875.6 282.9 Z",
    "M776.2 161.1 L759 261.2 C749.8 313.7 712.6 357.9 645.2 357.9 L593.9 357.9 C569.1 357.9 540 344.6 535.5 325.9 C502.5 352.9 478.8 357.9 431.7 357.9 C432.1 408.2 388.3 483.7 255.6 483.7 L183.5 483.7 C102.9 483.7 68.2 449.9 68.2 401.6 C68.2 374.7 82.5 345.1 94.8 324.5 L132.8 262.3 L184.2 262.3 L154.9 313.5 C149.3 323.3 141.3 347.1 141.3 354.2 C141.3 391.6 157.9 401.6 251.8 401.6 L266.6 401.6 C334.6 401.6 371.9 388.1 371.9 369.2 C371.9 362.5 313.9 354.2 273 354.2 L320.5 274.1 L460.9 274.1 C505.2 274.1 518.6 258.4 531.1 219.4 L597.8 196.1 L584 251.3 C581.7 260.6 591.1 273.7 604.8 273.7 L645.2 273.7 C676.8 273.7 683.3 270.5 686.6 253.4 L696.6 200.4 C699 187.9 712.3 180.1 776.2 161.1 Z",
    "M527.4 106.9 C539.4 106.9 551.1 108.3 560.6 112.1 C565.4 108.5 576.1 107.8 628.3 107.8 C628.3 147.9 615.8 173.2 577.9 173.2 C561 173.2 551.5 171.6 544 167.6 C536 172.2 524 173.2 476.4 173.2 C476.4 123.5 495.2 106.9 527.4 106.9 Z",
    "M586.1 403.4 L697.8 403.4 C711 430.8 689.3 471.6 660 471.6 C632.1 471.6 622.9 470.5 609.9 467 C603 470.8 591.7 471.6 537.5 471.6 C537.5 413.8 564.2 403.4 586.1 403.4 Z",
].join(" ");

/** The box each drawing fills in its own coordinates: x, y, width, height. */
const SIZES = { mark: [44.2, 40.4, 722.0, 615.6], en: [69.9, 76.4, 1233.0, 378.4], fa: [68.2, 61.6, 960.9, 427.6] };

/** The colour mark's light on a pale ground, fitted to the sheet's own: a three-stop sweep per part (`f`, `t`, `l`) with soft washes over it (`f1`, `t1`, …). */
const DEFS = [
    "<defs>",
    '<linearGradient id="f" gradientUnits="userSpaceOnUse" x1="245" y1="742" x2="488" y2="356"><stop stop-color="#9668FA"/><stop offset="0.22" stop-color="#5836A9"/><stop offset="1" stop-color="#22134D"/></linearGradient>',
    '<radialGradient id="f1" gradientUnits="userSpaceOnUse" cx="314" cy="425" r="221"><stop stop-color="#060026" stop-opacity="0.45"/><stop offset="1" stop-color="#060026" stop-opacity="0"/></radialGradient>',
    '<radialGradient id="f2" gradientUnits="userSpaceOnUse" cx="244" cy="841" r="299"><stop stop-color="#B287FF" stop-opacity="1.00"/><stop offset="1" stop-color="#B287FF" stop-opacity="0"/></radialGradient>',
    '<linearGradient id="t" gradientUnits="userSpaceOnUse" x1="688" y1="59" x2="911" y2="449"><stop stop-color="#AE8AFF"/><stop offset="0.30" stop-color="#E8D2FD"/><stop offset="1" stop-color="#FCFAFF"/></linearGradient>',
    '<radialGradient id="t1" gradientUnits="userSpaceOnUse" cx="629" cy="207" r="171"><stop stop-color="#9D7BF1" stop-opacity="1.00"/><stop offset="1" stop-color="#9D7BF1" stop-opacity="0"/></radialGradient>',
    '<radialGradient id="t2" gradientUnits="userSpaceOnUse" cx="221" cy="93" r="300"><stop stop-color="#4027A3" stop-opacity="1.00"/><stop offset="1" stop-color="#4027A3" stop-opacity="0"/></radialGradient>',
    '<linearGradient id="l" gradientUnits="userSpaceOnUse" x1="459" y1="515" x2="583" y2="412"><stop stop-color="#E4D0FD"/><stop offset="0.44" stop-color="#A886FA"/><stop offset="1" stop-color="#8D70EB"/></linearGradient>',
    '<radialGradient id="l1" gradientUnits="userSpaceOnUse" cx="543" cy="520" r="87"><stop stop-color="#FFF0F3" stop-opacity="0.25"/><stop offset="1" stop-color="#FFF0F3" stop-opacity="0"/></radialGradient>',
    '<radialGradient id="l2" gradientUnits="userSpaceOnUse" cx="772" cy="494" r="186"><stop stop-color="#291083" stop-opacity="0.70"/><stop offset="1" stop-color="#291083" stop-opacity="0"/></radialGradient>',
    "</defs>",
].join("");

/** The same on a dark ground, where the sheet lights the mark more. */
const DARK_DEFS = [
    "<defs>",
    '<linearGradient id="f" gradientUnits="userSpaceOnUse" x1="334" y1="322" x2="88" y2="645"><stop stop-color="#1A0D49"/><stop offset="0.76" stop-color="#5530A0"/><stop offset="1" stop-color="#A069FE"/></linearGradient>',
    '<radialGradient id="f1" gradientUnits="userSpaceOnUse" cx="359" cy="609" r="210"><stop stop-color="#00000C" stop-opacity="1.00"/><stop offset="1" stop-color="#00000C" stop-opacity="0"/></radialGradient>',
    '<radialGradient id="f2" gradientUnits="userSpaceOnUse" cx="306" cy="730" r="211"><stop stop-color="#8A51FF" stop-opacity="0.88"/><stop offset="1" stop-color="#8A51FF" stop-opacity="0"/></radialGradient>',
    '<linearGradient id="t" gradientUnits="userSpaceOnUse" x1="96" y1="-121" x2="275" y2="430"><stop stop-color="#E6C9FB"/><stop offset="0.81" stop-color="#975CFF"/><stop offset="1" stop-color="#FBE9FD"/></linearGradient>',
    '<radialGradient id="t1" gradientUnits="userSpaceOnUse" cx="304" cy="200" r="197"><stop stop-color="#5438AF" stop-opacity="1.00"/><stop offset="1" stop-color="#5438AF" stop-opacity="0"/></radialGradient>',
    '<radialGradient id="t2" gradientUnits="userSpaceOnUse" cx="520" cy="445" r="274"><stop stop-color="#F6D6FF" stop-opacity="1.00"/><stop offset="1" stop-color="#F6D6FF" stop-opacity="0"/></radialGradient>',
    '<radialGradient id="t3" gradientUnits="userSpaceOnUse" cx="649" cy="221" r="259"><stop stop-color="#FAEBFB" stop-opacity="1.00"/><stop offset="1" stop-color="#FAEBFB" stop-opacity="0"/></radialGradient>',
    '<linearGradient id="l" gradientUnits="userSpaceOnUse" x1="762" y1="965" x2="267" y2="718"><stop stop-color="#854FFF"/><stop offset="0.52" stop-color="#A06DFF"/><stop offset="1" stop-color="#E9C6FD"/></linearGradient>',
    '<radialGradient id="l1" gradientUnits="userSpaceOnUse" cx="684" cy="538" r="147"><stop stop-color="#472BAD" stop-opacity="1.00"/><stop offset="1" stop-color="#472BAD" stop-opacity="0"/></radialGradient>',
    '<radialGradient id="l2" gradientUnits="userSpaceOnUse" cx="335" cy="589" r="213"><stop stop-color="#FFFFF2" stop-opacity="1.00"/><stop offset="1" stop-color="#FFFFF2" stop-opacity="0"/></radialGradient>',
    "</defs>",
].join("");

const path = (d, fill) => `<path fill="${fill}" d="${d}"/>`;

/** The foot, run on under the sheet of light so their join shows no seam. */
const FOOT = MARK.leg.replace(/^(M\S+ \S+) L/, "$1 L632.9 345 L634.2 345 L");

/** The full-colour mark, lit by `defs`: every gradient there, painted over its part in order. */
const colour = (defs) =>
    [
        ["f", MARK.fold],
        ["l", FOOT],
        ["t", MARK.top],
    ]
        .flatMap(([part, d]) => [...defs.matchAll(new RegExp(`id="(${part}\\d?)"`, "g"))].map(([, id]) => path(d, `url(#${id})`)))
        .join("");
/** The mark in one colour. */
const solid = (fill) => path(MARK.top, fill) + path(MARK.leg, fill);
/** Places a drawing so its box starts at `x`, `y` and is `height` tall; returns the markup and its width. */
function place(kind, body, x, y, height) {
    const [bx, by, bw, bh] = SIZES[kind];
    const scale = height / bh;
    const n = (value) => Number(value.toFixed(4));
    return {
        width: bw * scale,
        svg: `<g transform="translate(${n(x - bx * scale)} ${n(y - by * scale)}) scale(${n(scale)})">${body}</g>`,
    };
}

const doc = (width, height, body, title) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.round(width)} ${Math.round(height)}" width="${Math.round(width)}" height="${Math.round(height)}" role="img"><title>${title}</title>${body}</svg>\n`;

function single(kind, body, title, defs = "") {
    const [, , width, height] = SIZES[kind];
    return doc(width, height, defs + place(kind, body, 0, 0, height).svg, title);
}

/**
 * The logo: the mark on the right and the Persian name to its left, the order Persian reads in. The two
 * languages never share one logo (owner, 2026-12-22); English contexts take {@link logoEn}.
 */
function logo(markBody, ink, defs = "") {
    const fa = place("fa", path(FA, ink), 0, 34, 146);
    const mark = place("mark", markBody, fa.width + 38, 0, 200);
    return doc(fa.width + 38 + mark.width, 200, defs + fa.svg + mark.svg, "رایتی");
}

/** The English logo: the mark on the left, the English name to its right. */
function logoEn(markBody, ink, defs = "") {
    const mark = place("mark", markBody, 0, 0, 200);
    const en = place("en", path(EN, ink), mark.width + 34, 56, 136);
    return doc(mark.width + 34 + en.width, 200, defs + mark.svg + en.svg, "Raayti");
}

/** The app icon: the colour mark on the ink tile, 512 × 512. `radius` 0 is full bleed; `lift` centres the mark by eye. */
function icon(body, defs, background, radius, share, lift = -12) {
    const height = 512 * share * (SIZES.mark[3] / SIZES.mark[2]);
    const mark = place("mark", body, (512 - 512 * share) / 2, (512 - height) / 2 + lift, height);
    return doc(
        512,
        512,
        `${defs}${background}<rect width="512" height="512" rx="${radius}" fill="url(#bg)"/>${mark.svg}`,
        "Raayti",
    );
}

/**
 * The browser icon: the white mark on a purple tile, readable at 16px on a light or a dark tab.
 * `radius` 0 is full bleed, for the systems that round the corners themselves.
 */
export function favicon(radius = 116, share = 0.78) {
    const tile = `<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#8E69FF"/><stop offset="1" stop-color="#5932DA"/></linearGradient></defs>`;
    return icon(solid("#FFFFFF"), "", tile, radius, share, -4);
}

const NIGHT = [
    "<defs>",
    '<linearGradient id="bg" gradientUnits="userSpaceOnUse" x1="119" y1="475" x2="-80" y2="103"><stop stop-color="#08061B"/><stop offset="0.66" stop-color="#26165D"/><stop offset="1" stop-color="#6A41BC"/></linearGradient>',
    '<radialGradient id="bg1" gradientUnits="userSpaceOnUse" cx="20" cy="-91" r="700"><stop stop-color="#9E3BFF" stop-opacity="0.16"/><stop offset="1" stop-color="#9E3BFF" stop-opacity="0"/></radialGradient>',
    "</defs>",
].join("");

/** The board's three ingredients, in the sheet's grey-violet: the triangle, the ray and the «ر». */
const INGREDIENTS = {
    triangle: "M39 6 A10 10 0 0 1 56 6 L88 58 C93 66 88 74 79 74 L16 74 C7 74 2 66 7 58 Z",
    ray: "M4 72 C24 40 54 14 92 4 C88 28 80 52 69 74 C48 58 24 62 4 72 Z",
    re: "M92 20 L74 14 C71 34 60 42 40 42 C27 42 16 40 7 41 L2 68 C46 72 84 62 92 20 Z",
};

function ingredient(name) {
    return doc(
        96,
        80,
        `<defs><linearGradient id="g" x1="0" y1="1" x2="1" y2="0"><stop stop-color="#D6D2E4"/><stop offset="1" stop-color="#9A94B4"/></linearGradient></defs>${path(INGREDIENTS[name], "url(#g)")}`,
        name,
    );
}

/** A band of light across a stage: a wide haze, a soft glow and a bright thread, brightest at `at` of the width. */
function wave(id, d, at, strength = 1) {
    const stop = (offset, colour, opacity) =>
        `<stop offset="${Math.min(1, Math.max(0, offset)).toFixed(2)}" stop-color="${colour}" stop-opacity="${opacity}"/>`;
    return `<defs><linearGradient id="${id}">${stop(0, "#6B3BE0", 0.15)}${stop(at - 0.25, "#8A5CF5", 0.6)}${stop(at, "#F3E8FF", 1)}${stop(at + 0.25, "#9B6BFF", 0.75)}${stop(1, "#7A5CFF", 0.35)}</linearGradient><filter id="${id}a" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="26"/></filter><filter id="${id}b" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="5"/></filter></defs><g fill="none" stroke="url(#${id})" opacity="${strength}"><path d="${d}" stroke-width="54" opacity=".55" filter="url(#${id}a)"/><path d="${d}" stroke-width="9" opacity=".7" filter="url(#${id}b)"/><path d="${d}" stroke-width="1.6"/></g>`;
}

/** A stage's drawing: cropped to fill, so it carries no size of its own. */
const stage = (width, height, body) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMax slice">${body}</svg>\n`;

const NIGHT_FILL = (id) =>
    `<defs><linearGradient id="${id}" x1="0" y1="0" x2=".35" y2="1"><stop stop-color="${PALETTE.ink}"/><stop offset=".55" stop-color="#120A2E"/><stop offset="1" stop-color="#2B1562"/></linearGradient></defs>`;

/** The tall panel behind the full logo. */
const nightStage = () =>
    stage(
        560,
        780,
        `${NIGHT_FILL("n")}<rect width="560" height="780" fill="url(#n)"/><defs><radialGradient id="h" cx=".52" cy=".37" r=".42"><stop stop-color="#7A46F0" stop-opacity=".5"/><stop offset="1" stop-color="#7A46F0" stop-opacity="0"/></radialGradient></defs><rect width="560" height="780" fill="url(#h)"/>${wave("w", "M-20 790 C140 780 250 740 350 675 C430 622 500 606 590 598", 0.66)}${wave("v", "M-20 500 C60 430 110 400 190 385", 0.3, 0.3)}${wave("u", "M300 130 C400 80 480 40 580 20", 0.6, 0.25)}`,
    );

const darkStage = () =>
    stage(
        500,
        180,
        `${NIGHT_FILL("n")}<rect width="500" height="180" fill="url(#n)"/>${wave("w", "M200 200 C320 165 410 135 520 122", 0.6, 0.8)}${wave("v", "M400 -10 C440 14 470 30 510 52", 0.5, 0.4)}`,
    );

const lightStage = () =>
    stage(
        460,
        180,
        `<defs><linearGradient id="n" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#F8F6FE"/><stop offset="1" stop-color="#DDD0FC"/></linearGradient><linearGradient id="m" x1="0" y1="1" x2="1" y2="0"><stop stop-color="#FFFFFF" stop-opacity="0"/><stop offset=".6" stop-color="#FFFFFF" stop-opacity=".85"/><stop offset="1" stop-color="#FFFFFF" stop-opacity=".2"/></linearGradient></defs><rect width="460" height="180" fill="url(#n)"/><path fill="url(#m)" d="M170 184 C290 170 350 130 470 122 L470 150 C390 150 330 176 280 184 Z"/><path fill="url(#m)" d="M300 184 C360 158 410 150 470 158 L470 184 Z"/>`,
    );

/** Every SVG in `public/brand`, by file name. The `board-*` drawings serve the brand page only. */
export function brandSvgs() {
    const { ink } = PALETTE;
    return {
        "raayti-mark.svg": single("mark", colour(DEFS), "Raayti", DEFS),
        "raayti-mark-on-dark.svg": single("mark", colour(DARK_DEFS), "Raayti", DARK_DEFS),
        "raayti-mark-black.svg": single("mark", solid(ink), "Raayti"),
        "raayti-mark-white.svg": single("mark", solid("#FFFFFF"), "Raayti"),
        "raayti-wordmark-en.svg": single("en", path(EN, ink), "Raayti"),
        "raayti-wordmark-en-white.svg": single("en", path(EN, "#FFFFFF"), "Raayti"),
        "raayti-wordmark-fa.svg": single("fa", path(FA, ink), "رایتی"),
        "raayti-wordmark-fa-white.svg": single("fa", path(FA, "#FFFFFF"), "رایتی"),
        "raayti-logo.svg": logo(colour(DEFS), ink, DEFS),
        "raayti-logo-on-dark.svg": logo(colour(DARK_DEFS), "#FFFFFF", DARK_DEFS),
        "raayti-logo-black.svg": logo(solid(ink), ink),
        "raayti-logo-white.svg": logo(solid("#FFFFFF"), "#FFFFFF"),
        "raayti-logo-en.svg": logoEn(colour(DEFS), ink, DEFS),
        "raayti-logo-en-on-dark.svg": logoEn(colour(DARK_DEFS), "#FFFFFF", DARK_DEFS),
        "raayti-favicon.svg": favicon(),
        "raayti-app-icon.svg": icon(colour(DARK_DEFS), DARK_DEFS, NIGHT, 116, 0.693, -8),
        "board-triangle.svg": ingredient("triangle"),
        "board-ray.svg": ingredient("ray"),
        "board-re.svg": ingredient("re"),
        "board-night.svg": nightStage(),
        "board-dark.svg": darkStage(),
        "board-light.svg": lightStage(),
    };
}

/**
 * The copies the other apps keep, by path under `apps/`: the tab icon, the full logo on a light and a
 * dark ground, (admin) the round mark that stands for Raayti beside people's photos, and the tile that
 * the panels' tab indicators draw on.
 */
export function appFiles() {
    const svgs = brandSvgs();
    const files = {};
    for (const app of ["admin", "platform", "web"]) {
        files[`${app}/src/brand/icon.svg`] = favicon();
        files[`${app}/src/brand/logo.svg`] = svgs["raayti-logo.svg"];
        if (app !== "web") files[`${app}/src/brand/logo-on-dark.svg`] = svgs["raayti-logo-on-dark.svg"];
    }
    files["admin/src/brand/avatar.svg"] = favicon(256, 0.64);
    files["../packages/shared/src/tab/tile.ts"] =
        `/** Raayti's tab icon without its frame. Written by \`apps/marketing/scripts/render-brand.mjs\`; do not edit. */
export const TAB_TILE =
    '${favicon()
        .replace(/^<svg[^>]*><title>[^<]*<\/title>/, "")
        .replace("</svg>", "")
        .trim()}';
`;
    return files;
}
