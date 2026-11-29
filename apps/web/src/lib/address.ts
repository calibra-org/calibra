import { isIranPostcode } from "#/lib/checkout-validation";
import { asciiDigits, normalizeIranMobile } from "#/lib/phone";

/** The address card's label chip; `other` uses the free-text label. */
export type AddressLabelKind = "home" | "work" | "other";

/**
 * An address as the smart form edits it (the shape is shared by the address book, checkout and the
 * guest form). `regionId` is a province, `cityId` one of its cities (or `null` with a typed `city`
 * when the province has no city list). `latitude` / `longitude` are the seam for a future map
 * picker: nothing fills them yet, and they pass through untouched.
 *
 * `recipientIsSelf` is the "I'm the recipient" switch of a signed-in shopper: the recipient is the
 * account owner, so `firstName` / `lastName` / `phone` hold the owner's values (prefilled from the
 * profile, or the name typed once when the profile has none) and the form shows a summary instead of
 * the fields. The API fills the recipient from the profile and stores a once-typed name on it.
 */
export interface AddressDraft {
    labelKind: AddressLabelKind;
    label: string;
    firstName: string;
    lastName: string;
    phone: string;
    regionId: number | null;
    cityId: number | null;
    city: string;
    addressLine1: string;
    plaque: string;
    unit: string;
    postcode: string;
    isDefault: boolean;
    recipientIsSelf: boolean;
    latitude?: number | null;
    longitude?: number | null;
}

/** The signed-in account owner, as the address form prefills the recipient from. */
export interface AddressOwner {
    firstName: string;
    lastName: string;
    /** Local form (`09…`), or `""` when the account has no phone. */
    phone: string;
}

/** Whether the owner's profile already carries a full name (else the form asks for it once). */
export function ownerHasName(owner: AddressOwner | null | undefined): boolean {
    return Boolean(owner && owner.firstName.trim() !== "" && owner.lastName.trim() !== "");
}

export type AddressField = keyof Pick<
    AddressDraft,
    "firstName" | "lastName" | "phone" | "regionId" | "city" | "addressLine1" | "plaque" | "postcode" | "label"
>;

/** Field errors as keys of the `addresses.errors` message namespace. */
export type AddressErrors = Partial<Record<AddressField, string>>;

/** The order the form focuses problems in. */
export const ADDRESS_FIELD_ORDER: AddressField[] = [
    "label",
    "regionId",
    "city",
    "addressLine1",
    "plaque",
    "postcode",
    "firstName",
    "lastName",
    "phone",
];

/**
 * An empty draft. With a signed-in owner the recipient is the owner ("I'm the recipient" ticked),
 * prefilled from the profile; a guest's draft starts with an empty recipient.
 */
export function emptyAddressDraft(owner?: {
    firstName?: string | null;
    lastName?: string | null;
    phone?: string | null;
}): AddressDraft {
    return {
        recipientIsSelf: owner !== undefined,
        labelKind: "home",
        label: "",
        firstName: owner?.firstName ?? "",
        lastName: owner?.lastName ?? "",
        phone: owner?.phone ? localMobile(owner.phone) : "",
        regionId: null,
        cityId: null,
        city: "",
        addressLine1: "",
        plaque: "",
        unit: "",
        postcode: "",
        isDefault: false,
    };
}

/** `+989121234567` → `09121234567` (the form shows the local form; the API stores E.164). */
export function localMobile(phone: string): string {
    return normalizeIranMobile(phone) ?? phone;
}

/** Plaque: a building number — digits, optionally with a slash or dash (e.g. `12`, `۴۵/۱`). */
export function isPlaque(raw: string): boolean {
    const ascii = asciiDigits(raw.replace(/[/-]/g, "0"));
    return ascii.length > 0 && ascii.length <= 10 && raw.replace(/\s/g, "").length <= 12;
}

/** Validate one field; returns an `addresses.errors` key or `null`. */
export function validateAddressField(field: AddressField, draft: AddressDraft): string | null {
    switch (field) {
        case "label":
            return draft.labelKind === "other" && draft.label.trim() === "" ? "labelRequired" : null;
        case "regionId":
            return draft.regionId === null ? "provinceRequired" : null;
        case "city":
            return draft.cityId === null && draft.city.trim() === "" ? "cityRequired" : null;
        case "addressLine1":
            return draft.addressLine1.trim().length < 5 ? "streetRequired" : null;
        case "plaque":
            if (draft.plaque.trim() === "") return null;
            return isPlaque(draft.plaque) ? null : "plaque";
        case "postcode":
            if (draft.postcode.trim() === "") return "postcodeRequired";
            return isIranPostcode(draft.postcode) ? null : "postcode";
        case "firstName":
        case "lastName":
            return draft[field].trim() === "" ? "required" : null;
        case "phone":
            if (draft.phone.trim() === "") return "phoneRequired";
            return normalizeIranMobile(draft.phone) ? null : "phone";
        default:
            return null;
    }
}

/** Validate the whole draft. */
export function validateAddressDraft(draft: AddressDraft): AddressErrors {
    const errors: AddressErrors = {};
    for (const field of ADDRESS_FIELD_ORDER) {
        const error = validateAddressField(field, draft);
        if (error) errors[field] = error;
    }
    return errors;
}

/** Map an API validation field (`postcode`, `shipping_address.city_id`, …) onto a form field. */
export function addressFieldFor(apiField: string | null | undefined): AddressField | null {
    if (!apiField) return null;
    const leaf = apiField.replace(/^(billing|shipping)_address\./, "");
    const map: Record<string, AddressField> = {
        first_name: "firstName",
        last_name: "lastName",
        phone: "phone",
        region_id: "regionId",
        city: "city",
        city_id: "city",
        address_line_1: "addressLine1",
        plaque: "plaque",
        postcode: "postcode",
        label: "label",
    };
    return map[leaf] ?? null;
}

/** The address shape the storefront reads from the API (a subset of `CustomerAddress`). */
export interface SavedAddressLike {
    id: string | number;
    label_kind?: string | null;
    label?: string | null;
    first_name?: string | null;
    last_name?: string | null;
    phone?: string | null;
    region_id?: number | null;
    city_id?: number | null;
    city?: string | null;
    address_line_1?: string | null;
    address_line_2?: string | null;
    plaque?: string | null;
    unit?: string | null;
    postcode?: string | null;
    is_default?: boolean;
    last_used_at?: string | null;
    latitude?: number | null;
    longitude?: number | null;
}

/**
 * Turn a saved address into an editable draft. With the signed-in `owner`, an address whose
 * recipient is the owner (same name and phone) opens with "I'm the recipient" ticked.
 */
export function draftFromAddress(address: SavedAddressLike, owner?: AddressOwner | null): AddressDraft {
    const kind = address.label_kind === "work" || address.label_kind === "other" ? address.label_kind : "home";
    const phone = address.phone ? localMobile(address.phone) : "";
    const recipientIsSelf =
        owner !== null &&
        owner !== undefined &&
        ownerHasName(owner) &&
        (address.first_name ?? "").trim() === owner.firstName.trim() &&
        (address.last_name ?? "").trim() === owner.lastName.trim() &&
        phone === owner.phone;
    return {
        recipientIsSelf,
        labelKind: address.label_kind ? kind : address.label ? "other" : "home",
        label: address.label ?? "",
        firstName: address.first_name ?? "",
        lastName: address.last_name ?? "",
        phone,
        regionId: address.region_id ?? null,
        cityId: address.city_id ?? null,
        city: address.city ?? "",
        addressLine1: address.address_line_1 ?? "",
        plaque: address.plaque ?? "",
        unit: address.unit ?? "",
        postcode: address.postcode ?? "",
        isDefault: address.is_default ?? false,
        latitude: address.latitude ?? null,
        longitude: address.longitude ?? null,
    };
}

/**
 * The address checkout opens with, so a returning shopper types nothing: the one picked in the
 * header's deliver-to bar (or last time at checkout), else the most recently used, else the default,
 * else the first.
 */
export function preselectAddress<T extends SavedAddressLike>(addresses: T[], preferredId?: string | number | null): T | null {
    if (addresses.length === 0) return null;
    if (preferredId !== null && preferredId !== undefined) {
        const preferred = addresses.find((a) => String(a.id) === String(preferredId));
        if (preferred) return preferred;
    }
    const used = addresses
        .filter((a) => a.last_used_at)
        .sort((a, b) => String(b.last_used_at).localeCompare(String(a.last_used_at)));
    if (used[0]) return used[0];
    return addresses.find((a) => a.is_default) ?? addresses[0]!;
}

/**
 * One-line postal address for a card: province، city، street، پلاک ۱۲، واحد ۳ (Persian joiners in
 * fa, commas in en). `labels` supplies the localized "plaque" / "unit" words.
 */
export function formatAddressLine(
    address: SavedAddressLike,
    provinceName: string | null | undefined,
    labels: { plaque: string; unit: string },
    locale: string,
): string {
    const digits = (value: string) => (locale === "fa" ? value.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!) : value);
    const parts = [
        provinceName ?? null,
        address.city && address.city !== provinceName ? address.city : null,
        address.address_line_1 ?? null,
        address.address_line_2 ?? null,
        address.plaque ? `${labels.plaque} ${digits(address.plaque)}` : null,
        address.unit ? `${labels.unit} ${digits(address.unit)}` : null,
    ].filter((part): part is string => Boolean(part && part.trim()));
    return parts.join(locale === "fa" ? "، " : ", ");
}

/**
 * The API payload for an address-book save (the server re-validates everything). With
 * `recipientIsSelf` the API takes the recipient from the profile; the name / phone sent along only
 * matter when the profile lacks them (a once-typed name is stored on it).
 */
export function addressPayload(draft: AddressDraft) {
    const blank = (value: string) => {
        const trimmed = value.trim();
        return trimmed === "" ? null : trimmed;
    };
    return {
        label_kind: draft.labelKind,
        label: draft.labelKind === "other" ? blank(draft.label) : null,
        recipient_is_self: draft.recipientIsSelf,
        first_name: draft.firstName.trim(),
        last_name: draft.lastName.trim(),
        phone: normalizeIranMobile(draft.phone) ?? blank(draft.phone),
        region_id: draft.regionId,
        city_id: draft.cityId,
        city: blank(draft.city),
        address_line_1: draft.addressLine1.trim(),
        plaque: blank(asciiDigitsKeepSlash(draft.plaque)),
        unit: blank(asciiDigitsKeepSlash(draft.unit)),
        postcode: blank(asciiDigits(draft.postcode)),
        country: "IR",
        is_default: draft.isDefault,
        latitude: draft.latitude ?? null,
        longitude: draft.longitude ?? null,
    };
}

/** Persian / Arabic digits → ASCII, other characters (slash, letters) kept. */
function asciiDigitsKeepSlash(raw: string): string {
    return raw
        .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
}
