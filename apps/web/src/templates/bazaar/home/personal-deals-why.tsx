"use client";

import { useRecsControls } from "#/lib/client/use-personal-recs";
import { setPersonalOn } from "#/lib/recs/device";

import { Button } from "../ui/button";
import { Switch } from "../ui/controls";
import { Sheet } from "../ui/sheet";

/** The shopper controls' copy (`docs/recommendations.md` §8.2), translated on the server. */
export interface RecsControlsCopy {
    why: string;
    whyBody: string;
    /** The deals line ("prices are the same for everyone"), on the deals surfaces only. */
    whyDeals?: string;
    close: string;
    switchLabel: string;
    switchHint: string;
    notInterested: string;
    hidden: string;
}

/**
 * "Why am I seeing these?" for every personal section (`docs/recommendations.md` §8.2, PR-4, PR-5,
 * PR-10): what the list is based on, that nothing is shared with other shops, that prices are the
 * same for everyone (deals), and the device's personalization switch (D8: stored in this browser).
 * Off, the page keeps the public sections only, and no personal request is sent. Loaded only when a
 * shopper first opens it.
 */
export function PersonalDealsWhy({
    open,
    onOpenChange,
    copy,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    copy: RecsControlsCopy;
}) {
    const { on } = useRecsControls();
    return (
        <Sheet
            open={open}
            onOpenChange={onOpenChange}
            title={copy.why}
            footer={
                <Button block onClick={() => onOpenChange(false)}>
                    {copy.close}
                </Button>
            }
        >
            <div className="flex flex-col gap-3 pb-2 text-body leading-7 text-foreground">
                <p>{copy.whyBody}</p>
                {copy.whyDeals ? <p>{copy.whyDeals}</p> : null}
                <Switch checked={on} onCheckedChange={setPersonalOn} label={copy.switchLabel} description={copy.switchHint} />
            </div>
        </Sheet>
    );
}
