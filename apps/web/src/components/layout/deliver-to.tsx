import { getTranslations } from "next-intl/server";

import { DeliverToButton } from "#/components/layout/deliver-to-button";
import { localMobile, preselectAddress } from "#/lib/address";
import { type CustomerAddress, getAddresses, getMe, getRegions } from "#/lib/data";
import { deliverTo } from "#/lib/session";

/**
 * The header's "ارسال به …" control. A signed-in shopper with saved addresses sees the chosen one
 * (deliver-to choice → last used → default) and can switch in a sheet; everyone else sees their
 * chosen province / city, or "choose your address", and picks a province + city that is kept in a
 * cookie. Checkout preselects from the same choice and the product page prices shipping with it.
 */
export async function DeliverTo({ className }: { className?: string }) {
    const [t, me, chosen, regions] = await Promise.all([getTranslations("delivery"), getMe(), deliverTo(), getRegions()]);
    let addresses: CustomerAddress[] = [];
    if (me) {
        try {
            addresses = await getAddresses();
        } catch {
            addresses = [];
        }
    }
    const address = me ? preselectAddress(addresses, chosen.addressId) : null;
    const provinceName = (id: number | null | undefined) => regions.find((r) => r.id === id)?.name ?? null;

    let summary: string | null = null;
    if (address) summary = [address.city || provinceName(address.region_id), address.address_line_1].filter(Boolean).join("، ");
    else if (chosen.regionId) summary = chosen.cityName ?? provinceName(chosen.regionId);

    const phone = me?.customer?.phone ?? "";
    return (
        <DeliverToButton
            className={className}
            label={summary ? t("deliverTo", { place: summary }) : t("chooseAddress")}
            hasChoice={summary !== null}
            signedIn={me !== null}
            addresses={addresses}
            selectedId={address ? String(address.id) : null}
            regions={regions}
            guestChoice={chosen.regionId ? { regionId: chosen.regionId, cityId: chosen.cityId } : null}
            owner={
                me
                    ? {
                          firstName: me.customer?.first_name ?? "",
                          lastName: me.customer?.last_name ?? "",
                          phone: phone ? localMobile(phone) : "",
                      }
                    : null
            }
        />
    );
}
