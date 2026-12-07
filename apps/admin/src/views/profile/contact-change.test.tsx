import { NextIntlClientProvider } from "next-intl";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import en from "../../../messages/en.json";

import { ContactChange } from "./contact-change";

const hooks = vi.hoisted(() => ({
    request: vi.fn(async () => ({ data: { destination: "0912***2233", expires_in: 900 } })),
    confirm: vi.fn(),
}));

vi.mock("#/lib/queries/profile", () => ({
    useRequestContactChange: () => ({ mutateAsync: hooks.request, isPending: false }),
    useConfirmContactChange: () => ({ mutateAsync: hooks.confirm, isPending: false }),
}));
vi.mock("#/lib/auth-actions", () => ({ refreshSessionIdentityAction: vi.fn() }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    hooks.request.mockClear();
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

function render(current?: string | null) {
    act(() =>
        root.render(
            <NextIntlClientProvider locale="en" messages={en}>
                <ContactChange kind="phone" current={current} />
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

function inputs() {
    const [address, password] = Array.from(container.querySelectorAll("input"));
    return { address, password };
}

/** Verifying an address the account already has (`docs/multi-workspace.md` §5.1): same two steps, current value prefilled. */
describe("ContactChange", () => {
    it("asks for a new address when there is nothing to verify", () => {
        render();
        expect(inputs().address.value).toBe("");
        expect(container.textContent).toContain(en.Profile.contact.phone.new);
        expect(container.textContent).not.toContain(en.Profile.contact.phone.verifyHint);
    });

    it("prefills the current unverified number and sends the code to it", async () => {
        render("09121112233");
        const { address, password } = inputs();
        expect(address.value).toBe("09121112233");
        expect(container.textContent).toContain(en.Profile.contact.phone.label);
        expect(container.textContent).toContain(en.Profile.contact.phone.verifyHint);

        type(password, "Passw0rd1!");
        const send = Array.from(container.querySelectorAll("button")).find(
            (button) => button.textContent === en.Profile.contact.sendCode,
        )!;
        await act(async () => send.click());

        expect(hooks.request).toHaveBeenCalledWith({ kind: "phone", value: "09121112233", current_password: "Passw0rd1!" });
        expect(container.textContent).toContain(en.Profile.contact.codeSentTo);
    });
});
