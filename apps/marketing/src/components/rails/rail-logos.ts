/**
 * The integrations strip's logos (PLAN §3.1 row 2, README "Logo colour" / "Heavy PNG logos"): live
 * providers only (analysis 08 §0.2), grouped پرداخت / ارسال / پیامک, each an SVG from the shared
 * registry (`@raayti/shared/provider-logos`). Iran Post, Mahex and Amadast wait for vector files;
 * the registry's three stub gateways are refused at payment time and never appear (analysis 08 §0.2).
 *
 * `ratio` is the SVG's viewBox width ÷ height, so the `<img>` reserves its exact box before the
 * lazy file arrives (`rail-logos.test.ts` reads each file and keeps it true). A `mark` is an emblem
 * that needs its Persian name beside it to be recognised; a `wordmark` already spells the brand, so
 * it stands alone. `scale` evens out optical weight: Tipax's long, heavy wordmark at the marks'
 * height would shout over the rest.
 */
export type RailGroupKey = "payment" | "shipping" | "sms";

export type RailLogoCode = "zarinpal" | "zibal" | "tipax" | "chapar" | "snappbox" | "alopeyk" | "kavenegar" | "smsir";

export interface RailLogo {
    code: RailLogoCode;
    ratio: number;
    kind: "mark" | "wordmark";
    scale?: number;
}

export const RAIL_GROUPS: readonly { key: RailGroupKey; logos: readonly RailLogo[] }[] = [
    {
        key: "payment",
        logos: [
            { code: "zarinpal", ratio: 23.2 / 31.9, kind: "mark" },
            { code: "zibal", ratio: 158 / 124, kind: "mark", scale: 0.86 },
        ],
    },
    {
        key: "shipping",
        logos: [
            { code: "tipax", ratio: 333.8 / 56, kind: "wordmark", scale: 0.62 },
            { code: "chapar", ratio: 43.2 / 52.2, kind: "mark" },
            { code: "snappbox", ratio: 80 / 41.2, kind: "wordmark", scale: 1.1 },
            { code: "alopeyk", ratio: 34.5 / 34.5, kind: "mark" },
        ],
    },
    {
        key: "sms",
        logos: [
            { code: "kavenegar", ratio: 430 / 430, kind: "mark" },
            { code: "smsir", ratio: 214 / 176, kind: "mark", scale: 0.9 },
        ],
    },
];
