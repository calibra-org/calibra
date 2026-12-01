import type { DesignDocument, SectionInstance } from "@calibra/composer";

import { type FooterContact, footerContact, type FooterSocial, footerSocial } from "./footer";

/**
 * The bazaar content page's pure rules. `contact_details` keeps one source of truth: phones, email,
 * hours and social profiles are the site footer's own blocks (`footer_contact`, `footer_social`), the
 * address and postcode the shop's General settings (`business_address` on the page payload).
 */

/** The first section of `type` in the design's site-wide footer zone. */
function footerBlock(design: DesignDocument, type: string): SectionInstance | null {
    return design.site?.zones.footer?.find((section) => section.type === type) ?? null;
}

/** What a contact section can show, from the footer's blocks (hidden-everywhere blocks still count). */
export interface SiteContact {
    contact: FooterContact | null;
    social: FooterSocial[];
}

export function siteContact(design: DesignDocument, locale: string): SiteContact {
    const contact = footerBlock(design, "bazaar.footer_contact");
    const social = footerBlock(design, "bazaar.footer_social");
    return {
        contact: contact ? footerContact(contact.settings, locale) : null,
        social: social ? footerSocial(social.settings.links) : [],
    };
}

/** The General settings address as the API gives it. */
export interface BusinessAddressValue {
    address_1: string | null;
    address_2: string | null;
    city: string | null;
    state: string | null;
    postcode: string | null;
}

/**
 * The address as display lines: the street lines, then "city، state" (Persian comma in fa), with the
 * postcode on its own (labelled by the caller). `null` when General settings hold no address.
 */
export function addressLines(
    address: BusinessAddressValue | null,
    locale: string,
    /** The province's name for its stored code (`IR-23` → «تهران»); unknown codes are left out. */
    regionName: (code: string) => string | null = () => null,
): { lines: string[]; postcode: string | null } | null {
    if (!address) return null;
    const clean = (value: string | null) => (value?.trim() ? value.trim() : null);
    const street = [clean(address.address_1), clean(address.address_2)].filter((line): line is string => line !== null);
    const state = clean(address.state);
    const province = state && /^[A-Z]{2}-\d+$/.test(state) ? regionName(state) : state;
    const city = clean(address.city);
    const place = [city, province !== city ? province : null].filter(
        (part): part is string => part !== null && part !== undefined,
    );
    const lines = [...street, ...(place.length > 0 ? [place.join(locale === "fa" ? "، " : ", ")] : [])];
    const postcode = clean(address.postcode);
    if (lines.length === 0 && !postcode) return null;
    return { lines, postcode };
}
