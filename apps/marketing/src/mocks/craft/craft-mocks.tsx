import { type LogoAsset, logoUrl, providerBrands } from "@raayti/shared/provider-logos";

import { StatusBadge } from "#/hero/admin-ui";
import { HeroIcon } from "#/hero/hero-icon";
import { adminString } from "#/mocks/admin-strings";
import { num } from "#/mocks/dashboard-format";
import { restock, smartDate } from "#/mocks/demo-shop";
import { IsolatedText } from "#/mocks/isolated-text";

/**
 * The craft band's three small mocks (PLAN §3.1 row 9, §4 P4.7), admin pieces at the admin's size,
 * each the state root's only child in its card. Their states live in `craft.css`, read from the
 * card's `data-seen`; with no step (no JS) each shows its calm first state, under reduced motion or
 * Save-Data its last. A value that swaps (the save line, the stock figure) is one element whose two
 * renderings are its pseudo-elements (`data-*`), so the band stays inside the page's DOM budget.
 */

/**
 * «روشن و خاموش، بی‌دکمهٔ ذخیره»: a row of the notifications settings (`views/settings/notifications`), the
 * shipping SMS with its switch, and the save line under it: «به‌زودی ذخیره می‌شود…» while the
 * switch is being flipped, then «ذخیره شد» once it settles (`use-settle-mutation.ts`).
 */
export function AutosaveMock() {
    return (
        <div data-admin-mock="" className="craft-autosave">
            <div className="flex items-start justify-between gap-4">
                <span
                    className="craft-two font-medium text-foreground text-ui"
                    data-sub={adminString("Settings.notificationsPage.sms.order_shipped")}
                >
                    {adminString("Settings.notificationsPage.events.order_shipped")}
                </span>
                <span className="craft-switch" />
            </div>
            <span
                className="craft-save text-meta"
                data-pending={adminString("Settings.notificationsPage.pendingSave")}
                data-saved={adminString("RecordPage.saved")}
            />
        </div>
    );
}

/**
 * «تاریخ را فارسی بنویسید»: the admin's smart date field (`components/ui/date-picker/smart`) with
 * «هفتهٔ پیش» typed word by word (never letter by letter: Persian letters join), then the range it
 * resolves to on the Jalali calendar, the week before the demo's «today».
 */
export function SmartDateMock() {
    const [first, second] = smartDate.typed;
    return (
        <div data-admin-mock="" className="craft-date">
            <span className="craft-field">
                <span>{first}</span> <span>{second}</span>
            </span>
            <span className="craft-chip">
                <HeroIcon name="calendar" className="size-3.5" />
                {smartDate.range}
            </span>
        </div>
    );
}

/**
 * «تا موجود شد، خبرش می‌رسد»: the product's waitlist (`Products.record.waitlist`) for the handmade
 * smartwatch, its stock going ۰ → ۱۲, then the back-in-stock SMS in the messages log, queued and delivered.
 */
export function RestockMock() {
    const kavenegar = providerBrands.kavenegar?.logo as LogoAsset;
    return (
        <div data-admin-mock="" className="craft-restock">
            <div className="flex items-center justify-between gap-3">
                <span
                    className="craft-two font-medium text-foreground text-ui"
                    data-sub={`${adminString("Products.record.waitlist.stock")}: ${num(restock.waiting)}`}
                >
                    <IsolatedText text={restock.product.name} />
                </span>
                <span className="craft-stock" data-before={num(0)} data-after={num(restock.added)} />
            </div>
            <div className="craft-sms">
                {/* oxlint-disable-next-line nextjs/no-img-element -- a bundled 16px brand logo inside an inert mock, as panel-kit draws it; next/image adds a loader for no gain */}
                <img src={logoUrl(kavenegar)} alt="" width={16} height={16} decoding="async" className="craft-logo" />
                <span className="min-w-0 flex-1 truncate text-foreground">
                    {adminString("Messages.type.product_back_in_stock")}
                </span>
                <span className="craft-pill grid justify-items-end">
                    <StatusBadge tone="warning">{adminString("Messages.status.queued")}</StatusBadge>
                    <StatusBadge tone="success">{adminString("Messages.status.delivered")}</StatusBadge>
                </span>
            </div>
        </div>
    );
}
