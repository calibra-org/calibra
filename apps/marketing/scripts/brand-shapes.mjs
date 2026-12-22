/**
 * The Raayti identity as shapes: the one source of every file in `public/brand`
 * (`render-brand.mjs` writes them, `brand-shapes.test.ts` keeps them in step). The mark and both
 * names were redrawn by hand over the owner's brand sheet (2026-12-22). Each is drawn in its own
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
    top: "M349 76 A72 72 0 0 1 474 76 L651 376 C625 353 585 341 535 341 C480 341 440 356 395 377 L170 489 C122 513 84 530 56 557 Z",
    /** The «ر»: the foot at the right. */
    leg: "M630 363 C641 367 647 371 651 376 L755 553 C782 600 750 655 703 655 L585 655 C567 655 555 648 543 635 L390 467 L550 467 C602 467 624 425 630 363 Z",
    /** The dark fold behind both; the one-colour mark leaves it out. */
    fold: "M56 557 C84 530 122 513 170 489 L395 377 C440 356 480 341 535 341 C572 341 604 348 630 363 C624 425 602 467 550 467 L390 467 L543 635 C555 648 567 655 585 655 L108 655 C54 655 26 604 56 557 Z",
};

const EN = [
    "M93 75 L245 75 C320 75 368 120 368 185 C368 232 340 266 297 278 L371 367 L284 367 L163 232 L245 232 C272 232 290 213 290 187 C290 159 272 142 242 142 L97 142 L105 104 Z",
    "M134 150 L163 235 L152 367 L69 367 L91 212 Z",
    ...[0, 226].map(
        (dx) =>
            `M${410 + dx} 177 C${438 + dx} 166 ${464 + dx} 162 ${492 + dx} 162 C${555 + dx} 162 ${587 + dx} 190 ${587 + dx} 246 L${587 + dx} 367 L${526 + dx} 367 L${526 + dx} 349 C${508 + dx} 364 ${487 + dx} 371 ${460 + dx} 371 C${412 + dx} 371 ${382 + dx} 345 ${382 + dx} 307 C${382 + dx} 268 ${412 + dx} 244 ${462 + dx} 244 L${526 + dx} 244 C${526 + dx} 220 ${510 + dx} 208 ${478 + dx} 208 C${456 + dx} 208 ${437 + dx} 211 ${416 + dx} 220 Z M${526 + dx} 281 L${476 + dx} 281 C${455 + dx} 281 ${443 + dx} 291 ${443 + dx} 306 C${443 + dx} 321 ${456 + dx} 330 ${477 + dx} 330 C${505 + dx} 330 ${526 + dx} 315 ${526 + dx} 293 Z`,
    ),
    "M816 166 L889 166 L937 290 L986 166 L1053 166 L965 372 C940 432 912 456 862 456 C850 456 840 455 830 453 L837 400 C846 402 852 402 860 402 C884 402 897 390 906 364 Z",
    "M1079 105 L1143 105 L1143 165 L1200 165 L1200 212 L1143 212 L1143 292 C1143 312 1152 320 1170 320 C1181 320 1190 319 1200 316 L1200 363 C1185 368 1168 371 1150 371 C1103 371 1079 345 1079 296 L1079 212 L1060 212 L1064 165 L1079 165 Z",
    "M1235 165 H1300 V367 H1235 Z M1304 121 A35 35 0 1 1 1234 121 A35 35 0 1 1 1304 121 Z",
].join(" ");

const FA = [
    "M1028 195 L968 218 C950 226 941 238 938 256 L922 338 C914 378 880 395 808 401 L783 487 C910 468 980 432 997 345 Z",
    "M915 63 L832 96 L779 367 C835 350 868 335 877 295 Z",
    "M774 163 L755 278 C746 330 712 358 655 358 L590 358 C560 358 545 345 533 327 C510 352 480 358 430 358 C428 432 380 483 285 483 L180 483 C105 483 68 450 68 400 C68 375 76 355 88 336 L133 260 L182 260 L152 313 C145 326 142 338 142 352 C142 388 160 401 200 401 L290 401 C340 401 372 388 372 372 C372 358 330 353 275 353 L320 273 L465 273 C505 273 520 255 530 222 L595 198 L583 250 C581 267 588 275 605 275 L655 275 C678 275 684 265 687 248 L697 205 C700 190 712 184 774 163 Z",
    "M518 106 C535 106 548 107 557 113 C567 109 580 109 628 109 C628 150 612 172 580 172 C562 172 550 170 541 165 C533 171 525 172 476 172 C476 130 488 106 518 106 Z",
    "M578 403 L701 403 C703 445 688 470 655 470 C635 470 620 468 611 464 C602 469 595 470 537 470 C537 428 548 403 578 403 Z",
].join(" ");

/** The box each drawing fills in its own coordinates: x, y, width, height. */
const SIZES = { mark: [44, 40, 722, 615], en: [69, 75, 1235, 381], fa: [68, 63, 960, 424] };

/** The soft light of the colour mark: every sheet is dark where it turns away and near white at the cut. */
const DEFS = [
    "<defs>",
    '<linearGradient id="t" gradientUnits="userSpaceOnUse" x1="235" y1="255" x2="440" y2="400"><stop stop-color="#6B40CE"/><stop offset=".45" stop-color="#9C68FA"/><stop offset="1" stop-color="#D2AEFC"/></linearGradient>',
    '<radialGradient id="ta" gradientUnits="userSpaceOnUse" cx="430" cy="30" r="170"><stop stop-color="#DBB4FB"/><stop offset="1" stop-color="#B583FC" stop-opacity="0"/></radialGradient>',
    /** Centred so that its rings run along the curved cut: the glow hugs the edge all the way across. */
    '<radialGradient id="tb" gradientUnits="userSpaceOnUse" cx="638" cy="1147" r="960"><stop offset=".835" stop-color="#FFFFFF" stop-opacity=".88"/><stop offset=".875" stop-color="#FBF3FF" stop-opacity=".42"/><stop offset=".96" stop-color="#F0DDFF" stop-opacity="0"/></radialGradient>',
    '<linearGradient id="l" gradientUnits="userSpaceOnUse" x1="455" y1="560" x2="668" y2="478"><stop stop-color="#F6EAFE"/><stop offset=".32" stop-color="#CBA2FC"/><stop offset=".66" stop-color="#9A66FA"/><stop offset="1" stop-color="#7443DA"/></linearGradient>',
    '<linearGradient id="la" gradientUnits="userSpaceOnUse" x1="640" y1="362" x2="668" y2="470"><stop stop-color="#D9B6FC"/><stop offset="1" stop-color="#A06CFB" stop-opacity="0"/></linearGradient>',
    '<radialGradient id="f" gradientUnits="userSpaceOnUse" cx="70" cy="670" r="500"><stop stop-color="#8049E6"/><stop offset=".35" stop-color="#5426A8"/><stop offset=".75" stop-color="#2E0D6B"/><stop offset="1" stop-color="#220655"/></radialGradient>',
    "</defs>",
].join("");

const path = (d, fill) => `<path fill="${fill}" d="${d}"/>`;

/** The full-colour mark. */
const COLOUR = [
    path(MARK.fold, "url(#f)"),
    path(MARK.top, "url(#t)"),
    path(MARK.top, "url(#ta)"),
    path(MARK.top, "url(#tb)"),
    path(MARK.leg, "url(#l)"),
    path(MARK.leg, "url(#la)"),
].join("");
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

/** Mark, English name, a hairline, Persian name. The names share a baseline and sit at one optical size. */
function lockup(markBody, ink, defs = "") {
    const mark = place("mark", markBody, 0, 0, 200);
    const en = place("en", path(EN, ink), mark.width + 44, 62, 134);
    const ruleX = mark.width + 44 + en.width + 48;
    const fa = place("fa", path(FA, ink), ruleX + 48, 42, 146);
    const rule = `<rect x="${ruleX.toFixed(1)}" y="38" width="3" height="152" fill="${ink}" opacity=".35"/>`;
    return doc(ruleX + 48 + fa.width, 200, defs + mark.svg + en.svg + rule + fa.svg, "Raayti | رایتی");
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

const NIGHT = `<defs><radialGradient id="bg" cx=".3" cy="0" r="1.1"><stop stop-color="#4A2BA8"/><stop offset=".55" stop-color="#1A0F42"/><stop offset="1" stop-color="${PALETTE.ink}"/></radialGradient></defs>`;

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

/** The mark as a lit sign on a dark wall. Drawn, so it stays sharp and carries the real shape. */
function signStage() {
    const face = "matrix(.168 .01 -.01 .168 186 24)";
    const halo = `${path(MARK.top, "#9B6BFF")}${path(MARK.leg, "#8A5CF5")}${path(MARK.fold, "#6B3BE0")}`;
    const depth = [6, 5, 4, 3, 2, 1]
        .map(
            (step) =>
                `<g transform="translate(${step * 0.8} ${step * 0.55}) ${face}">${path(MARK.top, "#5B2FC0")}${path(MARK.leg, "#3F1E93")}${path(MARK.fold, "#1B0A45")}</g>`,
        )
        .join("");
    const lamps = [
        [22, 128, 7],
        [48, 140, 5],
        [66, 126, 4],
        [84, 142, 6],
    ]
        .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#FFC27A" opacity=".75" filter="url(#s)"/>`)
        .join("");
    return stage(
        400,
        170,
        `${DEFS}<defs><linearGradient id="w" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#35324A"/><stop offset="1" stop-color="#14121F"/></linearGradient><linearGradient id="y" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#1D2036"/><stop offset="1" stop-color="#3A2A2C"/></linearGradient><filter id="s"><feGaussianBlur stdDeviation="2.2"/></filter><filter id="o" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="70"/></filter></defs><rect width="400" height="170" fill="url(#w)"/><rect width="104" height="170" fill="url(#y)"/><path d="M0 96 L104 74 V80 L0 102 Z" fill="#0E0D17"/><path d="M34 0 V170 M72 0 V170" stroke="#0E0D17" stroke-width="2"/>${lamps}<path d="M104 0 V170" stroke="#08070D" stroke-width="4"/><path d="M104 40 L400 4 M104 142 L400 132 M338 0 V170" stroke="#0D0B16" stroke-width="1.5" fill="none"/><path d="M104 41.5 L400 5.5 M104 143.5 L400 133.5" stroke="#4B4763" stroke-width=".5" fill="none"/><g transform="${face}" filter="url(#o)" opacity=".85">${halo}</g>${depth}<g transform="${face}">${COLOUR}</g>`,
    );
}

/** Every SVG in `public/brand`, by file name. The `board-*` drawings serve the brand page only. */
export function brandSvgs() {
    const { ink } = PALETTE;
    return {
        "raayti-mark.svg": single("mark", COLOUR, "Raayti", DEFS),
        "raayti-mark-black.svg": single("mark", solid(ink), "Raayti"),
        "raayti-mark-white.svg": single("mark", solid("#FFFFFF"), "Raayti"),
        "raayti-wordmark-en.svg": single("en", path(EN, ink), "Raayti"),
        "raayti-wordmark-en-white.svg": single("en", path(EN, "#FFFFFF"), "Raayti"),
        "raayti-wordmark-fa.svg": single("fa", path(FA, ink), "رایتی"),
        "raayti-wordmark-fa-white.svg": single("fa", path(FA, "#FFFFFF"), "رایتی"),
        "raayti-logo.svg": lockup(COLOUR, ink, DEFS),
        "raayti-logo-on-dark.svg": lockup(COLOUR, "#FFFFFF", DEFS),
        "raayti-logo-black.svg": lockup(solid(ink), ink),
        "raayti-logo-white.svg": lockup(solid("#FFFFFF"), "#FFFFFF"),
        "raayti-favicon.svg": favicon(),
        "raayti-app-icon.svg": icon(COLOUR, DEFS, NIGHT, 116, 0.66),
        "board-triangle.svg": ingredient("triangle"),
        "board-ray.svg": ingredient("ray"),
        "board-re.svg": ingredient("re"),
        "board-night.svg": nightStage(),
        "board-dark.svg": darkStage(),
        "board-light.svg": lightStage(),
        "board-sign.svg": signStage(),
    };
}
