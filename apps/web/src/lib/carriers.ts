// oxlint-disable-next-line typescript/triple-slash-reference -- ambient `*.logo.*` declarations for the bundled carrier logos
/// <reference path="./carrier-logos/logo-assets.d.ts" />
import alopeyk from "./carrier-logos/alopeyk.logo.svg";
import amadast from "./carrier-logos/amadast.logo.png";
import chapar from "./carrier-logos/chapar.logo.svg";
import iranpost from "./carrier-logos/iranpost.logo.png";
import mahex from "./carrier-logos/mahex.logo.png";
import miare from "./carrier-logos/miare.logo.svg";
import snappbox from "./carrier-logos/snappbox.logo.svg";
import tipax from "./carrier-logos/tipax.logo.svg";

/**
 * Official carrier logos keyed by the API's `carrier.code` (see `carrier-logos/SOURCES.md`). Iran
 * Post's Pishtaz and Sefareshi services share the national post's mark. Codes without a logo (the
 * shop's own courier, pickup, `other`) render the template's icon instead.
 */
const CARRIER_LOGOS: Readonly<Record<string, string>> = {
    tipax: tipax.src,
    post_pishtaz: iranpost.src,
    post_sefareshi: iranpost.src,
    chapar: chapar.src,
    amadast: amadast.src,
    mahex: mahex.src,
    alopeyk: alopeyk.src,
    snappbox: snappbox.src,
    miare: miare.src,
};

/** The bundled logo URL of a carrier, or `null` when the carrier has none. */
export function carrierLogoSrc(code: string | null | undefined): string | null {
    return code ? (CARRIER_LOGOS[code] ?? null) : null;
}
