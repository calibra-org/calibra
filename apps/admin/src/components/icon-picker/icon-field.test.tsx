import { NextIntlClientProvider } from "next-intl";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import en from "../../../messages/en.json";

import { IconField } from "./icon-field";

/** The generic field: its default trigger, the clear button, and a host's own trigger. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

function render(node: ReactNode) {
    act(() => {
        root.render(
            <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Tehran">
                {node}
            </NextIntlClientProvider>,
        );
    });
}

describe("IconField", () => {
    it("shows the placeholder with no pick, and no clear button", () => {
        render(<IconField value={null} onChange={() => {}} />);
        expect(container.textContent).toContain("Choose icon");
        expect(container.querySelector('button[aria-label="No icon"]')).toBeNull();
    });

    it("shows the picked name and clears it", () => {
        const onChange = vi.fn();
        render(<IconField value="truck" onChange={onChange} />);
        expect(container.textContent).toContain("truck");
        act(() => container.querySelector<HTMLButtonElement>('button[aria-label="No icon"]')!.click());
        expect(onChange).toHaveBeenCalledWith(null);
    });

    it("hides the clear button without allowClear", () => {
        render(<IconField value="truck" onChange={() => {}} allowClear={false} />);
        expect(container.querySelector('button[aria-label="No icon"]')).toBeNull();
    });

    it("renders a host's own trigger with the field state", () => {
        render(
            <IconField
                value="truck"
                onChange={() => {}}
                aria-describedby="label-id"
                renderTrigger={(props, state) => (
                    <button {...props} data-testid="custom">
                        {state.open ? "open" : "closed"} {state.value}
                    </button>
                )}
            />,
        );
        const trigger = container.querySelector<HTMLButtonElement>('[data-testid="custom"]')!;
        expect(trigger.textContent).toBe("closed truck");
        expect(trigger.getAttribute("aria-describedby")).toBe("label-id");
        expect(trigger.type).toBe("button");
    });
});
