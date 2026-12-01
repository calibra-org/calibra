import {
    logoUrl,
    monogramLetter,
    type ProviderBrand,
    providerBrands,
    type ProviderKind,
    type ProviderName,
    providerName,
} from "@calibra/shared/provider-logos";
import type { LucideIcon } from "lucide-react";

import { FileText, FlaskConical, HandCoins, Landmark, Mail, Server, Store, Truck } from "../icons";

export { monogramLetter, type ProviderKind, type ProviderName, providerName };

/** A third-party provider: its official logo, bundled as a local asset (`@calibra/shared/provider-logos`). */
export interface ProviderLogoImage {
    kind: ProviderKind;
    name: ProviderName;
    src: string;
}

/** One of Calibra's own options, which has no brand logo and shows an icon from the registry instead. */
export interface ProviderLogoIcon {
    kind: ProviderKind;
    name: ProviderName;
    icon: LucideIcon;
}

export type ProviderLogoEntry = ProviderLogoImage | ProviderLogoIcon;

/** The icons of Calibra's own options (they have no brand logo). */
const INTERNAL_ICONS: Record<string, LucideIcon> = {
    own_courier: Truck,
    pickup: Store,
    cod: HandCoins,
    bank_transfer: Landmark,
    mock: FlaskConical,
    platform: Server,
    log: FileText,
    smtp: Mail,
};

function entryOf(code: string, brand: ProviderBrand): ProviderLogoEntry | null {
    if (brand.logo) return { kind: brand.kind, name: brand.name, src: logoUrl(brand.logo) };
    return Object.hasOwn(INTERNAL_ICONS, code) ? { kind: brand.kind, name: brand.name, icon: INTERNAL_ICONS[code]! } : null;
}

/**
 * Every provider a panel can name, keyed by the machine code the API uses. The brands and their
 * logos live in the shared registry (`@calibra/shared/provider-logos`, also read by the
 * storefront); this adds the panels' icons for Calibra's own options.
 */
export const providerLogos: Readonly<Record<string, ProviderLogoEntry>> = Object.fromEntries(
    Object.entries(providerBrands).flatMap(([code, brand]) => {
        const entry = entryOf(code, brand);
        return entry ? [[code, entry] as const] : [];
    }),
);

/** What `<ProviderLogo>` paints for a code: the brand logo, an internal icon, or a monogram tile. */
export type ResolvedProviderLogo =
    | { type: "image"; src: string; name: ProviderName }
    | { type: "icon"; icon: LucideIcon; name: ProviderName }
    | { type: "monogram"; letter: string };

/**
 * Resolves a provider code to what its tile shows. Unknown codes fall back to a monogram of
 * `fallbackName` (the label the screen already shows) or the code itself.
 */
export function resolveProviderLogo(code: string | null | undefined, fallbackName?: string): ResolvedProviderLogo {
    const key = code?.toLowerCase();
    const entry = key && Object.hasOwn(providerLogos, key) ? providerLogos[key] : undefined;
    if (entry === undefined) return { type: "monogram", letter: monogramLetter(fallbackName || code) };
    if ("src" in entry) return { type: "image", src: entry.src, name: entry.name };
    return { type: "icon", icon: entry.icon, name: entry.name };
}
