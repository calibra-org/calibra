import "server-only";
import { preselectAddress } from "#/lib/address";
import { type CustomerAddress, getAddresses, getMe, getRegions, type Region } from "#/lib/data";
import { deliverTo, sessionToken } from "#/lib/session";

/** Everything a deliver-to control needs, template-agnostic (the header bar, the PDP shipping row). */
export interface DeliverToModel {
    /** The chosen place in words (`city، street` for an address, the city/province for a guest), or `null`. */
    summary: string | null;
    signedIn: boolean;
    addresses: CustomerAddress[];
    /** The preselected saved address id (deliver-to choice → last used → default). */
    selectedId: string | null;
    regions: Region[];
    /** A guest's province + city choice. */
    guestChoice: { regionId: number; cityId: number | null } | null;
}

/**
 * Load the shopper's deliver-to state: a signed-in shopper's address book with the preselected
 * address, or a guest's province/city from the `calibra_deliver_to` cookie. The same rules as the
 * default template's header bar (it is the reference); failures degrade to "no choice yet".
 *
 * `regions: "when-needed"` skips the province list unless the summary needs a province name (a
 * guest choice without a city name, an address without a city): the caller's picker then loads the
 * provinces itself when it opens (`regions` is `[]`). The default loads them with every call.
 */
export async function loadDeliverTo(options: { regions?: "always" | "when-needed" } = {}): Promise<DeliverToModel> {
    const eager = options.regions !== "when-needed";
    /** The address book loads alongside the profile (not after it) whenever there is a session at all. */
    const [me, chosen, eagerRegions, book] = await Promise.all([
        getMe(),
        deliverTo(),
        eager ? getRegions() : Promise.resolve(null),
        sessionToken().then((token): Promise<CustomerAddress[]> =>
            token ? getAddresses().catch(() => []) : Promise.resolve([]),
        ),
    ]);
    const addresses = me ? book : [];
    const address = me ? preselectAddress(addresses, chosen.addressId) : null;
    const needsProvince = address ? !address.city : Boolean(chosen.regionId && !chosen.cityName);
    const regions: Region[] = eagerRegions ?? (needsProvince ? await getRegions() : []);
    const provinceName = (id: number | null | undefined) => regions.find((r) => r.id === id)?.name ?? null;
    let summary: string | null = null;
    if (address) summary = [address.city || provinceName(address.region_id), address.address_line_1].filter(Boolean).join("، ");
    else if (chosen.regionId) summary = chosen.cityName ?? provinceName(chosen.regionId);
    return {
        summary,
        signedIn: me !== null,
        addresses,
        selectedId: address ? String(address.id) : null,
        regions,
        guestChoice: chosen.regionId ? { regionId: chosen.regionId, cityId: chosen.cityId } : null,
    };
}
