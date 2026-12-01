"use client";

import { useState } from "react";

import { Button } from "#/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { toast } from "#/components/ui/toast";
import { useUpdateOrderStatus } from "#/lib/queries/orders";
import type { OrderStatus } from "#/lib/types";

import { legalNextStatuses } from "./status-machine";

interface StatusFlyoutProps {
    orderId: number;
    current: OrderStatus;
    successMessage: string;
    errorMessage: string;
    placeholder: string;
    labelFor: (status: OrderStatus) => string;
}

/**
 * Smart status dropdown — only legal next transitions appear in the menu. The mutation is
 * optimistic; the cache flips immediately and rolls back on error. Used from the detail page header.
 */
export function StatusFlyout({ orderId, current, successMessage, errorMessage, placeholder, labelFor }: StatusFlyoutProps) {
    const mutation = useUpdateOrderStatus();
    const targets = legalNextStatuses(current);
    if (targets.length === 0) {
        return <span className="text-muted-foreground text-xs">{labelFor(current)}</span>;
    }
    return (
        <Select
            value={current}
            onValueChange={(value) => {
                if (typeof value !== "string" || value === current) return;
                mutation.mutate(
                    { id: orderId, to_status: value as OrderStatus },
                    {
                        onSuccess: () => toast.add({ title: successMessage, timeout: 2000, data: { tone: "success" } }),
                        onError: () => toast.add({ title: errorMessage, timeout: 3500, data: { tone: "error" } }),
                    },
                );
            }}
        >
            <SelectTrigger className="h-8 w-44 text-xs">
                <SelectValue placeholder={placeholder}>
                    {(value) => (typeof value === "string" ? labelFor(value as OrderStatus) : placeholder)}
                </SelectValue>
            </SelectTrigger>
            <SelectContent>
                <SelectItem value={current}>{labelFor(current)}</SelectItem>
                {targets.map((status) => (
                    <SelectItem key={status} value={status}>
                        {labelFor(status)}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

interface StatusChangeControlProps {
    orderId: number;
    current: OrderStatus;
    labels: {
        placeholder: string;
        apply: string;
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
export function StatusChangeControl({ orderId, current, labels, labelFor }: StatusChangeControlProps) {
    const mutation = useUpdateOrderStatus();
    const [target, setTarget] = useState<OrderStatus | null>(null);
    const targets = legalNextStatuses(current);
    if (targets.length === 0) {
        return <p className="text-muted-foreground text-xs">{labels.final}</p>;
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
                <SelectTrigger className="h-8 min-w-0 flex-1 text-xs" aria-label={labels.placeholder}>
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
                disabled={pick === null || mutation.isPending}
                isLoading={mutation.isPending}
            >
                {labels.apply}
            </Button>
        </div>
    );
}
