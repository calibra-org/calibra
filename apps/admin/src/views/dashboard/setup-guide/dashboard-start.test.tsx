import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SetupGuide } from "#/lib/queries/setup-guide";
import type { WelcomeFacts } from "#/lib/signup-handoff";
import { TestShop, testCapabilities, testShopValue } from "#/test/shop-fixture";

import fa from "../../../../messages/fa.json";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};

const api = vi.hoisted(() => ({ get: vi.fn(), mutate: vi.fn() }));
vi.mock("#/lib/queries/api-client", async (original) => ({
    ...(await original<typeof import("#/lib/queries/api-client")>()),
    apiGet: api.get,
    apiMutate: api.mutate,
}));
vi.mock("#/components/ui/toast", () => ({ toast: { add: vi.fn() } }));
vi.mock("#/components/composer/design-card", () => ({ DesignCard: () => <div data-testid="design-card" /> }));
vi.mock("#/lib/auth-actions", () => ({ logoutAction: vi.fn() }));
vi.mock("#/lib/i18n/navigation", () => {
    const Anchor = ({ children, href, ...props }: { children?: ReactNode; href: string }) => (
        <a {...props} href={String(href)}>
            {children}
        </a>
    );
    return { Link: Anchor, AccountLink: Anchor, useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/" };
});

const { DashboardDesignCard, DashboardStart, useDashboardStart } = await import("./dashboard-start");

const GUIDE = {
    dismissed: false,
    complete: false,
    steps: [
        { key: "product", done: true },
        { key: "design", done: false },
        { key: "shipping", done: false },
        { key: "payment", done: false },
        { key: "account", done: false },
    ],
    samples: { state: "ready", products: 8, orders: 7 },
    storefront: { paused_reason: null },
    trial_ends_at: null,
} as unknown as SetupGuide;

function Top({ guide, welcome }: { guide: SetupGuide; welcome: WelcomeFacts | null }) {
    const start = useDashboardStart({ guide });
    return (
        <>
            <DashboardStart welcome={welcome} {...start} />
            <DashboardDesignCard {...start} />
        </>
    );
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    api.get.mockReset();
    api.mutate.mockReset();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});
afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

function render(guide: SetupGuide, options: { welcome?: WelcomeFacts; shop?: Parameters<typeof TestShop>[0]["value"] } = {}) {
    api.get.mockResolvedValue({ data: guide });
    act(() =>
        root.render(
            <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
                <NextIntlClientProvider locale="fa" messages={fa}>
                    <TestShop value={options.shop}>
                        <Top guide={guide} welcome={options.welcome ?? null} />
                    </TestShop>
                </NextIntlClientProvider>
            </QueryClientProvider>,
        ),
    );
}

const card = () => container.querySelector("[data-testid=setup-guide]");
const action = (step: string) => container.querySelector(`[data-testid=setup-step-${step}]`);

describe("the top of a new shop's dashboard", () => {
    it("opens the first step left alone, and another one when it is chosen", async () => {
        render(GUIDE);
        expect(action("design")).not.toBeNull();
        expect(action("shipping")).toBeNull();
        await act(async () => container.querySelector<HTMLButtonElement>("[data-step=payment] button")!.click());
        expect(action("payment")).not.toBeNull();
        expect(container.querySelector("[data-testid=design-card]")).toBeNull();
    });

    it("names the masked number of a sign-up, with the way out", () => {
        render(GUIDE, { welcome: { phone: "0912***4567", isNew: true } as WelcomeFacts });
        expect(card()?.querySelector("[data-testid=signup-welcome]")?.textContent).toContain("۰۹۱۲***۴۵۶۷");
        expect(card()?.textContent).toContain(fa.SetupGuide.welcome.signOut);
    });

    it("says a held shop is being looked at, and does not send its owner to a closed shop", () => {
        const held = { ...GUIDE, storefront: { paused_reason: "signup_review" } } as SetupGuide;
        render(held);
        expect(card()?.textContent).toContain(fa.SetupGuide.review);
        expect(container.querySelector("[data-testid=setup-guide-view-shop]")).toBeNull();
    });

    it("keeps only the samples line once it is put away", () => {
        render({ ...GUIDE, dismissed: true });
        expect(card()).toBeNull();
        expect(container.textContent).toContain(fa.SetupGuide.samples.figures);
        expect(container.querySelector("[data-testid=design-card]")).not.toBeNull();
    });

    it("never asks the API for it on behalf of staff", () => {
        render(GUIDE, { shop: testShopValue({ role: "staff", capabilities: testCapabilities(["settings.manage"]) }) });
        expect(card()).toBeNull();
        expect(api.get).not.toHaveBeenCalled();
    });
});
