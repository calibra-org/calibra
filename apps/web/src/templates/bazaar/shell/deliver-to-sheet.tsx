"use client";

import { useTranslations } from "next-intl";
import { useTransition } from "react";

import { chooseDeliverTo } from "#/actions/location";
import { usePathname } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { useActionRunner } from "#/lib/use-action";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { ButtonLink } from "../ui/button";
import { RadioGroup } from "../ui/controls";
import { Sheet } from "../ui/sheet";
import { FOCUS_RING } from "../ui/styles";
import { useToast } from "../ui/toast";

import type { DeliverToData } from "./deliver-to";
import { PlacePicker } from "./place-picker";

/**
 * The deliver-to sheet (loaded ahead of the first open, see `DeliverTo`): signed-in shoppers with
 * saved addresses pick one; everyone else finds their city (`PlacePicker`), and tapping it is the
 * whole job: it is kept in the shared deliver-to cookie and the sheet closes. Full screen on phones,
 * a dialog of one height from `md`, so nothing moves under the pointer whatever the search finds.
 */
export function DeliverToSheet({
    data,
    open,
    onOpenChange,
    onChoose,
}: {
    data: DeliverToData;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Shows the new place in the header while it is being saved (called inside the save's transition). */
    onChoose: (summary: string) => void;
}) {
    const t = useTranslations("delivery");
    const tb = useTranslations("bazaar.shell");
    const run = useActionRunner();
    const toast = useToast();
    const pathname = usePathname();
    const [, startTransition] = useTransition();
    const useBook = data.signedIn && data.addresses.length > 0;

    /** Closes at once with the place already in the header; a failed save puts the old one back and says so. */
    const apply = (input: Parameters<typeof chooseDeliverTo>[0], summary: string) => {
        onOpenChange(false);
        startTransition(async () => {
            onChoose(summary);
            const result = await run(() => chooseDeliverTo(input));
            if (!result.ok) toast({ tone: "error", title: result.error });
        });
    };
    const options = data.addresses.map((address) => ({
        value: String(address.id),
        label: [address.city || data.regions.find((r) => r.id === address.region_id)?.name, address.address_line_1]
            .filter(Boolean)
            .join("، "),
        description: [address.first_name, address.last_name].filter(Boolean).join(" ") || undefined,
    }));

    if (useBook) {
        return (
            <Sheet side="screen" open={open} onOpenChange={onOpenChange} title={t("sheetTitle")}>
                <div className="flex flex-col gap-4">
                    <RadioGroup
                        label={t("sheetTitle")}
                        variant="cards"
                        value={data.selectedId}
                        onValueChange={(id) => apply({ addressId: id }, options.find((o) => o.value === id)?.label ?? "")}
                        options={options}
                    />
                    <ButtonLink
                        href={routes.account.addresses.generate()}
                        variant="outline"
                        block
                        onClick={() => onOpenChange(false)}
                    >
                        {t("manageAddresses")}
                    </ButtonLink>
                </div>
            </Sheet>
        );
    }
    return (
        <Sheet
            open={open}
            onOpenChange={onOpenChange}
            side="screen"
            title={tb("places.title")}
            className="md:h-[min(38rem,80dvh)]"
            bodyClassName="flex flex-col overflow-hidden p-0"
            footer={
                <p className="flex flex-wrap items-center justify-center gap-x-1.5 text-body-sm text-muted-foreground">
                    {tb("places.exact")}
                    <ShopLink
                        href={
                            data.signedIn
                                ? routes.account.addresses.generate()
                                : routes.login.generate(undefined, { next: pathname })
                        }
                        onClick={() => onOpenChange(false)}
                        className={cn("rounded-control py-1 font-bold text-accent-ink hover:underline", FOCUS_RING)}
                    >
                        {data.signedIn ? tb("places.addAddress") : tb("places.signIn")}
                    </ShopLink>
                </p>
            }
        >
            <PlacePicker current={data.guestChoice} onPick={(choice) => apply(choice, choice.cityName)} />
        </Sheet>
    );
}
