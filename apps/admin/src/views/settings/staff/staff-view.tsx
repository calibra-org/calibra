"use client";

import { useTranslations } from "next-intl";
import { useId } from "react";

import { useAdminAccess } from "#/components/composer/access";
import { Badge } from "#/components/ui/badge";
import { Card } from "#/components/ui/card";
import { Spinner } from "#/components/ui/spinner";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { ShieldCheck } from "#/icons";
import { type StaffMember, type StaffPermission, useStaff, useUpdateStaffPermissions } from "#/lib/queries/composer";
import { useSettleMutation } from "#/lib/queries/use-settle-mutation";

const DESIGN: StaffPermission = "design_storefront";

/**
 * Store config → Staff: the shop's admins with an owner badge and the "Design storefront"
 * permission per person. Everyone with admin access sees the list; only the owner can change it,
 * and the owner's own row is fixed (they always hold everything). The switch is
 * settle-then-persist: flipping it back and forth inside the quiet window writes nothing, and the
 * API treats the same permission set as a no-op.
 */
export function StaffView({ currentUserId }: { currentUserId: number }) {
    const t = useTranslations("Composer.staff");
    const { isShopOwner } = useAdminAccess();
    const staff = useStaff();

    return (
        <Card
            title={t("title")}
            description={isShopOwner ? t("revokeNote") : t("onlyOwner")}
            isLoading={staff.isPending}
            data-testid="staff-card"
        >
            {staff.isError ? <p className="text-danger text-sm">{t("loadFailed")}</p> : null}
            {staff.data && staff.data.length === 0 ? <p className="text-muted-foreground text-sm">{t("empty")}</p> : null}
            <ul className="divide-y divide-border">
                {(staff.data ?? []).map((member) => (
                    <StaffRow key={member.id} member={member} editable={isShopOwner} isMe={member.id === currentUserId} />
                ))}
            </ul>
        </Card>
    );
}

function StaffRow({ member, editable, isMe }: { member: StaffMember; editable: boolean; isMe: boolean }) {
    const t = useTranslations("Composer.staff");
    const id = useId();
    const update = useUpdateStaffPermissions();
    const granted = member.is_shop_owner || member.permissions.includes(DESIGN);
    const { pending, setPending, isSaving } = useSettleMutation<boolean, unknown>({
        committedValue: granted,
        mutate: async (next) => {
            const permissions = next
                ? [...new Set<StaffPermission>([...member.permissions, DESIGN])]
                : member.permissions.filter((permission) => permission !== DESIGN);
            try {
                await update.mutateAsync({ id: member.id, permissions });
                toast.add({ title: t("saved", { name: member.name }), timeout: 2000, data: { tone: "success" } });
            } catch (error) {
                toast.add({ title: t("saveFailed", { name: member.name }), timeout: 4000, data: { tone: "error" } });
                throw error;
            }
        },
    });
    const locked = member.is_shop_owner || !editable;

    return (
        <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3" data-testid="staff-row" data-staff-id={member.id}>
            <div className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-center gap-2 font-medium text-sm">
                    <span className="truncate">{member.name}</span>
                    {member.is_shop_owner ? (
                        <Badge variant="secondary" tone="info" className="gap-1">
                            <ShieldCheck className="size-3" aria-hidden="true" />
                            {t("owner")}
                        </Badge>
                    ) : null}
                    {isMe ? <Badge variant="outline">{t("you")}</Badge> : null}
                </span>
                {member.email ? (
                    <span className="truncate text-muted-foreground text-xs" dir="ltr">
                        {member.email}
                    </span>
                ) : null}
            </div>
            <label htmlFor={id} className="flex items-center gap-3">
                <span className="flex flex-col text-end">
                    <span className="text-sm">{t("permission")}</span>
                    <span className="text-muted-foreground text-xs">
                        {member.is_shop_owner ? t("ownerAlways") : t("permissionHint")}
                    </span>
                </span>
                {isSaving ? <Spinner size="sm" /> : null}
                <Switch
                    id={id}
                    checked={pending}
                    disabled={locked}
                    onCheckedChange={(next) => setPending(next)}
                    aria-label={`${t("permission")} · ${member.name}`}
                    data-testid="staff-design-switch"
                />
            </label>
        </li>
    );
}
