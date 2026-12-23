import type { SetupGuide, SetupStepKey } from "#/lib/queries/setup-guide";
import { accountRoutes, routes } from "#/lib/routes";

/** Where a step is done. `account` is a page outside the shop. */
export interface StepTarget {
    href: string;
    outsideShop: boolean;
}

const TARGETS: Record<SetupStepKey, StepTarget> = {
    product: { href: routes.products.create.generate(), outsideShop: false },
    design: { href: routes.design.generate(), outsideShop: false },
    shipping: { href: routes.shipping.zones.generate(), outsideShop: false },
    payment: { href: routes.payments.list.generate(), outsideShop: false },
    account: { href: accountRoutes.account.generate(undefined, { add: "email" }), outsideShop: true },
};

export function stepTarget(key: SetupStepKey): StepTarget {
    return TARGETS[key];
}

export interface GuideViewer {
    /** Holds `settings.manage`: may act on the shop's setup, and may hide the card. */
    canManage: boolean;
    /** A console operator working as somebody else. */
    impersonating: boolean;
}

/**
 * What the dashboard shows of the guide:
 *
 * - `hidden`: nothing. It was put away or finished before this visit, the viewer runs neither the shop's
 *   setup (staff, an operator), or the trial ended and the pay banner is the one thing to act on.
 * - `open`: the card with its steps.
 * - `finished`: the last step was done while this dashboard was watching, so say so once.
 */
export type GuideState = "hidden" | "open" | "finished";

export function guideState(guide: SetupGuide | undefined, viewer: GuideViewer, wasOpen: boolean): GuideState {
    if (guide === undefined || !viewer.canManage || viewer.impersonating) return "hidden";
    if (guide.dismissed || guide.steps.length === 0) return "hidden";
    if (guide.storefront.paused_reason === "trial_expired") return "hidden";
    if (guide.complete) return wasOpen ? "finished" : "hidden";
    return "open";
}

/** The one step shown in full: the one the person opened while it is still to do, else the first left. */
export function openStep(steps: SetupGuide["steps"], chosen: SetupStepKey | null): SetupStepKey | null {
    const left = steps.filter((step) => !step.done);
    return (left.find((step) => step.key === chosen) ?? left[0])?.key ?? null;
}

export function doneCount(steps: SetupGuide["steps"]): number {
    return steps.filter((step) => step.done).length;
}

/** The guide already asks for a look: the dashboard's shop-look card would say it twice. */
export function asksForDesign(guide: SetupGuide | undefined, state: GuideState): boolean {
    return state === "open" && guide?.steps.some((step) => step.key === "design" && !step.done) === true;
}
