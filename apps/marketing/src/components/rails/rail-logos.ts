/**
 * The integrations strip's logos (PLAN §3.1 row 2, README "Logo colour" / "Heavy PNG logos"): live
 * providers only (analysis 08 §0.2), grouped پرداخت / ارسال / پیامک, each an SVG from the shared
 * registry (`@raayti/shared/provider-logos`). Iran Post, Mahex and Amadast wait for vector files;
 * the registry's three stub gateways are refused at payment time and never appear (analysis 08 §0.2).
 *
 * `ratio` is the SVG's viewBox width ÷ height, so the `<img>` reserves its exact box before the
 * lazy file arrives (`rail-logos.test.ts` reads each file and keeps it true). Every logo carries its
 * Persian name beside it (PLAN §3.1: Iranian brand names in Persian), Tipax's and Snapp Box's Latin
 * wordmarks included: neither brand has a Persian-script logo, and a Latin-only pair read as foreign
 * next to «چاپار» and «الوپیک». `scale` evens out optical weight: Tipax's long, heavy wordmark at the
 * marks' height would shout over its name, and Snapp Box's stacked two lines need less height still.
 */
export type RailGroupKey = "payment" | "shipping" | "sms";

export type RailLogoCode = "zarinpal" | "zibal" | "tipax" | "chapar" | "snappbox" | "alopeyk" | "kavenegar" | "smsir";

export interface RailLogo {
    code: RailLogoCode;
    ratio: number;
    scale?: number;
}

export const RAIL_GROUPS: readonly { key: RailGroupKey; logos: readonly RailLogo[] }[] = [
    {
        key: "payment",
        logos: [
            { code: "zarinpal", ratio: 23.2 / 31.9 },
            { code: "zibal", ratio: 158 / 124, scale: 0.86 },
        ],
    },
    {
        key: "shipping",
        logos: [
            { code: "tipax", ratio: 333.8 / 56, scale: 0.5 },
            { code: "chapar", ratio: 43.2 / 52.2 },
            { code: "snappbox", ratio: 80 / 41.2, scale: 0.92 },
            { code: "alopeyk", ratio: 34.5 / 34.5 },
        ],
    },
    {
        key: "sms",
        logos: [
            { code: "kavenegar", ratio: 430 / 430 },
            { code: "smsir", ratio: 214 / 176, scale: 0.9 },
        ],
    },
];
