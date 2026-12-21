"use client";

import { CreditCard, FlaskConical } from "lucide-react";
import { useTranslations } from "next-intl";
import Image from "next/image";

import type { PaymentMethod } from "#/lib/data";
import { gatewayLogoSrc } from "#/lib/payment-logos";

import { Badge } from "../ui/badge";
import { RadioGroup } from "../ui/controls";

/** The gateway's official logo on a tile; a card glyph for one without a logo, a flask for the test gateway. */
function GatewayMark({ method }: { method: PaymentMethod }) {
    const src = gatewayLogoSrc(method.code);
    const Icon = method.test_mode ? FlaskConical : CreditCard;
    return (
        <span
            aria-hidden="true"
            className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-card border border-divider bg-surface"
        >
            {src ? (
                <Image src={src} alt="" width={40} height={40} unoptimized className="size-[78%] object-contain" />
            ) : (
                <Icon className="size-5 text-accent-ink" strokeWidth={1.8} />
            )}
        </span>
    );
}

/** The online gateways to choose from; a single one is already chosen and shown as a line. */
export function Gateways({
    methods,
    value,
    onChange,
}: {
    methods: PaymentMethod[];
    value: number | null;
    onChange: (id: number) => void;
}) {
    const t = useTranslations("salesInvoice");
    const only = methods.length === 1 ? methods[0]! : null;
    if (only) {
        return (
            <div className="flex items-center gap-3">
                <GatewayMark method={only} />
                <div className="min-w-0 flex-1">
                    <p className="text-body font-bold text-foreground">{only.name}</p>
                    <p className="text-body-sm text-muted-foreground">{t("gatewayHint")}</p>
                </div>
                {only.test_mode ? <Badge tone="warning">{t("testMode")}</Badge> : null}
            </div>
        );
    }
    return (
        <RadioGroup
            variant="cards"
            label={t("payment")}
            name="invoice-gateway"
            value={value === null ? null : String(value)}
            onValueChange={(next) => onChange(Number(next))}
            options={methods.map((method) => ({
                value: String(method.id),
                leading: <GatewayMark method={method} />,
                label: <span className="font-bold">{method.name}</span>,
                description: t("gatewayHint"),
                end: method.test_mode ? <Badge tone="warning">{t("testMode")}</Badge> : undefined,
            }))}
        />
    );
}
