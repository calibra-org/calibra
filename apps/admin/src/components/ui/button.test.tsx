import { Anchor, Button, IconButton } from "@raayti/panel-kit/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem } from "@raayti/panel-kit/dropdown-menu";
import { SegmentedControl, SegmentedControlItem } from "@raayti/panel-kit/segmented-control";
import { act, type FormEvent, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** `disabledReason` on the shared button: unavailable, still reachable, and it says why. */
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
});

afterEach(() => {
    act(() => root.unmount());
    host.remove();
});

function render(node: ReactNode): HTMLButtonElement {
    act(() => root.render(node));
    return host.querySelector("button") as HTMLButtonElement;
}

const tooltip = () => document.querySelector("[data-slot=tooltip-content]")?.textContent ?? null;
const describedBy = (button: HTMLElement) =>
    document.getElementById(button.getAttribute("aria-describedby") ?? "")?.textContent ?? null;

describe("Button disabledReason", () => {
    it("blocks the click, keeps it from the row around it, and shows the reason", () => {
        const onClick = vi.fn();
        const onRow = vi.fn();
        const button = render(
            // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- stands in for a clickable table row
            <div onClick={onRow}>
                <Button disabledReason="Enter a name first" onClick={onClick} onMouseDown={onClick}>
                    Create
                </Button>
            </div>,
        );
        expect(tooltip()).toBeNull();
        act(() => {
            button.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
            button.click();
        });
        expect(onClick).not.toHaveBeenCalled();
        expect(onRow).not.toHaveBeenCalled();
        expect(tooltip()).toBe("Enter a name first");
    });

    it("stays focusable and links the reason for screen readers", () => {
        const button = render(<Button disabledReason="Enter a name first">Create</Button>);
        expect(button.disabled).toBe(false);
        expect(button.getAttribute("aria-disabled")).toBe("true");
        expect(describedBy(button)).toBe("Enter a name first");
        act(() => button.focus());
        expect(document.activeElement).toBe(button);
    });

    it("never submits, by its own click or by Enter in a field", () => {
        const onSubmit = vi.fn((event: FormEvent) => event.preventDefault());
        const form = (reason: string | undefined) => (
            <form onSubmit={onSubmit}>
                <input name="title" />
                <Button type="submit" disabledReason={reason}>
                    Save
                </Button>
            </form>
        );
        const button = render(form("Nothing changed"));
        /** Enter in a field submits by clicking the default button, so the click is what must not submit. */
        act(() => {
            (host.querySelector("form") as HTMLFormElement).querySelector<HTMLButtonElement>("[type=submit]")?.click();
        });
        expect(button.type).toBe("submit");
        expect(onSubmit).not.toHaveBeenCalled();
        act(() => root.render(form(undefined)));
        act(() => button.click());
        expect(onSubmit).toHaveBeenCalledTimes(1);
    });

    it("keeps the same element and its focus as the reason comes and goes", () => {
        const button = render(<Button disabledReason="Nothing changed">Save</Button>);
        act(() => button.focus());
        const next = render(<Button disabledReason={null}>Save</Button>);
        expect(next).toBe(button);
        expect(document.activeElement).toBe(button);
        expect(next.hasAttribute("aria-disabled")).toBe(false);
        expect(next.hasAttribute("aria-describedby")).toBe(false);
    });

    it("closes an open reason once the button becomes available", () => {
        const button = render(<Button disabledReason="Nothing changed">Save</Button>);
        act(() => button.click());
        expect(tooltip()).toBe("Nothing changed");
        render(<Button disabledReason={undefined}>Save</Button>);
        act(() => button.click());
        expect(button.hasAttribute("data-popup-open")).toBe(false);
    });

    it.each([undefined, null, "", false])("treats %j as no reason", (reason) => {
        const onClick = vi.fn();
        const button = render(
            <Button disabledReason={reason} onClick={onClick}>
                Save
            </Button>,
        );
        act(() => button.click());
        expect(onClick).toHaveBeenCalledTimes(1);
        expect(button.hasAttribute("aria-disabled")).toBe(false);
    });

    it("shows no reason while loading", () => {
        const button = render(
            <Button isLoading disabledReason="Nothing changed">
                Save
            </Button>,
        );
        expect(button.disabled).toBe(true);
        expect(button.getAttribute("aria-busy")).toBe("true");
        expect(button.hasAttribute("aria-disabled")).toBe(false);
        expect(button.textContent).not.toContain("Nothing changed");
    });

    it("leaves a plain disabled button native", () => {
        const onClick = vi.fn();
        const button = render(
            // oxlint-disable-next-line raayti/disabled-says-why -- this test is about the plain disabled button
            <Button disabled onClick={onClick}>
                Next
            </Button>,
        );
        act(() => button.click());
        expect(button.disabled).toBe(true);
        expect(button.hasAttribute("aria-disabled")).toBe(false);
        expect(onClick).not.toHaveBeenCalled();
    });

    it("has the disabled look and no hover look", () => {
        const button = render(
            <Button variant="primary" className="hover:underline" disabledReason="Nothing changed">
                Save
            </Button>,
        );
        expect(button.className).toContain("aria-disabled:text-disabled");
        expect(button.className).not.toMatch(/hover:|active:|popup-open/);
    });

    it("is a plain button instead of the link it would render", () => {
        const button = render(
            <Button render={<Anchor href="/orders" />} disabledReason="Save the order first">
                Open
            </Button>,
        );
        expect(host.querySelector("a")).toBeNull();
        expect(button.textContent).toContain("Open");
    });
});

describe("IconButton disabledReason", () => {
    it("shows the reason under its label in one tooltip", () => {
        const button = render(
            <IconButton aria-label="Delete" disabledReason="The default zone can't be deleted">
                <svg />
            </IconButton>,
        );
        act(() => button.click());
        expect(document.querySelectorAll("[data-slot=tooltip-content]")).toHaveLength(1);
        expect(tooltip()).toBe("DeleteThe default zone can't be deleted");
        expect(button.getAttribute("aria-label")).toBe("Delete");
    });

    it("clicks as usual without a reason", () => {
        const onClick = vi.fn();
        const button = render(
            <IconButton aria-label="Delete" onClick={onClick}>
                <svg />
            </IconButton>,
        );
        act(() => button.click());
        expect(onClick).toHaveBeenCalledTimes(1);
    });
});

describe("disabledReason on the other choices", () => {
    it("writes a menu row's reason under its label and refuses the row", () => {
        const onClick = vi.fn();
        act(() =>
            root.render(
                <DropdownMenu open>
                    <DropdownMenuContent>
                        <DropdownMenuItem disabledReason="Already the main image" onClick={onClick}>
                            Make main
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>,
            ),
        );
        const row = document.querySelector<HTMLElement>("[data-slot=dropdown-menu-item]");
        expect(row?.querySelector("[data-slot=dropdown-menu-item-reason]")?.textContent).toBe("Already the main image");
        act(() => row?.click());
        expect(onClick).not.toHaveBeenCalled();
    });

    it("shows a segment's reason on a click and keeps the value", () => {
        /** jsdom has no ResizeObserver, which the control's sliding pill measures with. */
        vi.stubGlobal(
            "ResizeObserver",
            class {
                observe() {}
                disconnect() {}
            },
        );
        const onValueChange = vi.fn();
        act(() =>
            root.render(
                <SegmentedControl aria-label="Unit" value="day" onValueChange={onValueChange}>
                    <SegmentedControlItem value="day">Daily</SegmentedControlItem>
                    <SegmentedControlItem value="month" disabledReason="Needs more than 31 days">
                        Monthly
                    </SegmentedControlItem>
                </SegmentedControl>,
            ),
        );
        const month = host.querySelectorAll<HTMLElement>("[data-slot=segmented-control-item]")[1];
        act(() => month?.click());
        expect(tooltip()).toBe("Needs more than 31 days");
        expect(onValueChange).not.toHaveBeenCalled();
        vi.unstubAllGlobals();
    });
});
