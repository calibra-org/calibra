"use client";

import { Button } from "../ui/button";
import { Sheet } from "../ui/sheet";

/**
 * "Why am I seeing these?" for the personal deals band (`docs/recommendations.md` §8.2, PR-4,
 * PR-10): what the order is based on, that nothing is shared with other shops, and that prices are
 * the same for everyone. Loaded only when a shopper first sees the personal band.
 */
export function PersonalDealsWhy({
    open,
    onOpenChange,
    title,
    body,
    deals,
    close,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    body: string;
    deals: string;
    close: string;
}) {
    return (
        <Sheet
            open={open}
            onOpenChange={onOpenChange}
            title={title}
            footer={
                <Button block onClick={() => onOpenChange(false)}>
                    {close}
                </Button>
            }
        >
            <div className="flex flex-col gap-3 pb-2 text-body leading-7 text-foreground">
                <p>{body}</p>
                <p>{deals}</p>
            </div>
        </Sheet>
    );
}
