import { NextIntlClientProvider } from "next-intl";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TestShop, testCapabilities, testShopValue } from "#/test/shop-fixture";

import en from "../../../../messages/en.json";

import { NewCustomerSheet } from "./new-customer-sheet";

const create = vi.hoisted(() => vi.fn(async () => ({ data: { id: 42 } })));

vi.mock("#/lib/queries/customers", () => ({ useCreateCustomer: () => ({ mutateAsync: create }) }));
vi.mock("#/lib/sheets", () => ({ useCloseSheet: () => vi.fn() }));
vi.mock("#/lib/sheets/guard", () => ({ SheetGuard: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock("#/lib/i18n/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("#/components/ui/sheet", () => ({
    SheetHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    SheetTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
    SheetDescription: ({ children }: { children: ReactNode }) => <p>{children}</p>,
    SheetFooter: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};
Element.prototype.getAnimations ??= () => [];

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    create.mockClear();
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

function render(staff: boolean) {
    const value = staff
        ? testShopValue({ role: "staff", capabilities: testCapabilities(["customers.impersonate"], "admin") })
        : testShopValue();
    act(() =>
        root.render(
            <NextIntlClientProvider locale="en" messages={en}>
                <TestShop value={value}>
                    <NewCustomerSheet />
                </TestShop>
            </NextIntlClientProvider>,
        ),
    );
}

function type(input: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
        setter.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

const field = (id: string) => container.querySelector<HTMLInputElement>(`#${id}`)!;

async function fillAccount(password?: string) {
    await act(async () => container.querySelector<HTMLElement>("#customer-kind-account")!.click());
    type(field("first_name"), "Sara");
    type(field("last_name"), "Rad");
    type(field("email"), "sara@example.com");
    if (password !== undefined) type(field("password"), password);
}

async function submit() {
    await act(async () => {
        container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
}

/** An account customer gets a password (admin+) or a set-password link (`docs/multi-workspace.md` §4.2). */
describe("NewCustomerSheet", () => {
    it("sends a set-password link when the password is left empty", async () => {
        render(false);
        await fillAccount();
        expect(container.textContent).toContain(en.Customers.new.passwordHint);
        await submit();
        expect(create).toHaveBeenCalledWith(
            expect.objectContaining({ email: "sara@example.com", password: undefined, send_password_reset_email: true }),
        );
    });

    it("lets an admin choose the password instead", async () => {
        render(false);
        await fillAccount("Passw0rd1");
        await submit();
        expect(create).toHaveBeenCalledWith(
            expect.objectContaining({ password: "Passw0rd1", send_password_reset_email: undefined }),
        );
    });

    it("keeps the password off for staff, with the reason, and always sends the link", async () => {
        render(true);
        await fillAccount();
        expect(field("password").disabled).toBe(true);
        expect(container.textContent).toContain("Admin or higher only");
        await submit();
        expect(create).toHaveBeenCalledWith(
            expect.objectContaining({ email: "sara@example.com", password: undefined, send_password_reset_email: true }),
        );
    });
});
