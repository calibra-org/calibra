"use client";

import { useState } from "react";

import { Button } from "#/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { toast } from "#/components/ui/toast";
import type { OrderPaymentStatus } from "#/lib/payment-status";
import { useUpdateOrderStatus } from "#/lib/queries/orders";
import type { OrderStatus } from "#/lib/types";

import { adminStatusTargets } from "./status-machine";

interface StatusChangeControlProps {
    orderId: number;
    current: OrderStatus;
    /**
     * The order's money state. The status endpoint refuses the edges the named actions own
     * (`docs/detail-pages.md` §3.6 (2)): an unpaid order reaches processing only through mark-paid,
     * refunded only through a refund, and a paid order is refunded before it is cancelled.
     */
    paymentStatus: OrderPaymentStatus;
    labels: {
        placeholder: string;
        apply: string;
        /** Why Apply is off until a status is picked. */
        pickFirst: string;
        final: string;
        success: string;
        error: string;
    };
    labelFor: (status: OrderStatus) => string;
}

/**
 * Status change as a discrete decision: pick a legal next status, then press Apply. Picking alone
 * writes nothing, so a mis-click in the menu is free; the write happens once, on Apply, and the
 * picker resets when it lands. A final status (cancelled, refunded) shows a plain note instead of a
 * control that can do nothing.
 */
export function StatusChangeControl({ orderId, current, paymentStatus, labels, labelFor }: StatusChangeControlProps) {
    const mutation = useUpdateOrderStatus();
    const [target, setTarget] = useState<OrderStatus | null>(null);
    const targets = adminStatusTargets(current, paymentStatus);
    if (targets.length === 0) {
        return <p className="text-muted-foreground text-meta">{labels.final}</p>;
    }
    const pick = target !== null && targets.includes(target) ? target : null;
    const apply = () => {
        if (pick === null) return;
        mutation.mutate(
            { id: orderId, to_status: pick },
            {
                onSuccess: () => {
                    setTarget(null);
                    toast.add({ title: labels.success, timeout: 2000, data: { tone: "success" } });
                },
                onError: () => toast.add({ title: labels.error, timeout: 3500, data: { tone: "error" } }),
            },
        );
    };
    return (
        <div className="flex min-w-0 flex-1 items-center gap-2">
            <Select value={pick} onValueChange={(value) => setTarget(typeof value === "string" ? (value as OrderStatus) : null)}>
                <SelectTrigger className="h-8 min-w-0 flex-1 text-meta" aria-label={labels.placeholder}>
                    <SelectValue placeholder={labels.placeholder}>
                        {(value) => (typeof value === "string" ? labelFor(value as OrderStatus) : labels.placeholder)}
                    </SelectValue>
                </SelectTrigger>
                <SelectContent>
                    {targets.map((status) => (
                        <SelectItem key={status} value={status}>
                            {labelFor(status)}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            <Button
                variant="primary"
                size="sm"
                onClick={apply}
                disabledReason={pick === null ? labels.pickFirst : undefined}
                isLoading={mutation.isPending}
            >
                {labels.apply}
            </Button>
        </div>
    );
}
