import { NextIntlClientProvider } from "next-intl";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useForm } from "react-hook-form";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { reasonOf } from "#/test/button-reason";

import fa from "../../../messages/fa.json";

import { Disclosure } from "./disclosure";
import { countDirtyFields, errorPaths, findFieldElement, orderPaths, RecordSaveButton, useRecordForm } from "./record-form";
import { RecordPage } from "./record-page";

const toasts = vi.hoisted(() => ({ add: vi.fn() }));

vi.mock("#/components/ui/toast", () => ({ toast: toasts }));

vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({ children, href, ...props }: { children: ReactNode; href: string }) => (
        <a href={href} {...props}>
            {children}
        </a>
    ),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};

describe("countDirtyFields", () => {
    it("counts leaves, and an array once however many items changed", () => {
        expect(countDirtyFields({})).toBe(0);
        expect(countDirtyFields({ code: true, status: false })).toBe(1);
        expect(countDirtyFields({ emails: [true, undefined, true] })).toBe(1);
        expect(countDirtyFields({ emails: [false] })).toBe(0);
        expect(countDirtyFields({ scope: { include: [true], exclude: [] }, code: true })).toBe(2);
    });
});

describe("errorPaths / orderPaths / findFieldElement", () => {
    it("lists every error path in tree order", () => {
        expect(
            errorPaths({ code: { message: "x", type: "required" }, scope: { include: { message: "y", type: "server" } } }),
        ).toEqual(["code", "scope.include"]);
    });

    it("orders by the reading order, unknown paths last", () => {
        expect(orderPaths(["expiresAt", "zzz", "code", "scope.include"], ["code", "scope", "expiresAt"])).toEqual([
            "code",
            "scope.include",
            "expiresAt",
            "zzz",
        ]);
    });

    it("finds a control by name, then id, then a data-field wrapper", () => {
        const root = document.createElement("div");
        root.innerHTML = `<input name="code"><input id="amount"><div data-field="emails"><span></span><input id="draft"></div>`;
        expect(findFieldElement(root, "code")?.getAttribute("name")).toBe("code");
        expect(findFieldElement(root, "amount")?.id).toBe("amount");
        expect(findFieldElement(root, "emails")?.id).toBe("draft");
        expect(findFieldElement(root, "missing")).toBeNull();
    });
});

interface Values {
    title: string;
    note: string;
}

let container: HTMLDivElement;
let root: Root;
const onSubmit = vi.fn<(values: Values) => Promise<void>>();

function Page({ initial = { title: "Hello", note: "" } }: { initial?: Values }) {
    const form = useForm<Values>({ defaultValues: initial });
    const record = useRecordForm({
        form,
        fieldOrder: ["title", "note"],
        onSubmit: async (values) => {
            await onSubmit(values);
            form.reset(values);
        },
    });
    return (
        <RecordPage
            archetype="split"
            form={record}
            header={{ title: "Record", back: { href: "/list", label: "Back" }, primaryAction: <RecordSaveButton /> }}
            lead={<div data-testid="lead">lead</div>}
            main={
                <div data-testid="main">
                    <input aria-label="title" {...form.register("title")} />
                    <Disclosure label="More" summary="hidden">
                        <input aria-label="note" {...form.register("note", { required: "needed" })} />
                    </Disclosure>
                </div>
            }
            aside={<div data-testid="aside">aside</div>}
            activity={<div data-testid="activity">activity</div>}
        />
    );
}

function render(node: ReactNode) {
    act(() =>
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa}>
                {node}
            </NextIntlClientProvider>,
        ),
    );
}

function type(input: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    act(() => {
        setter?.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

const input = (label: string) => container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
const saveButton = () => container.querySelector<HTMLButtonElement>('button[type="submit"]')!;

async function flush() {
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

function pressSave() {
    const event = new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true });
    act(() => {
        window.dispatchEvent(event);
    });
    return event;
}

beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    onSubmit.mockReset();
    onSubmit.mockResolvedValue(undefined);
    toasts.add.mockReset();
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

describe("useRecordForm on a RecordPage", () => {
    it("keeps Save disabled while pristine and shows the dirty count and Discard once edited", async () => {
        render(<Page initial={{ title: "Hello", note: "x" }} />);
        expect(reasonOf(saveButton())).toBe(fa.Common.reasons.nothingChanged);
        expect(container.textContent).not.toContain("تغییر ذخیره‌نشده");

        type(input("title"), "Hello there");
        await flush();
        expect(reasonOf(saveButton())).toBeNull();
        expect(container.textContent).toContain("۱ تغییر ذخیره‌نشده");

        const discard = [...container.querySelectorAll("button")].find((button) => button.textContent === "انصراف")!;
        act(() => discard.click());
        await flush();
        expect(input("title").value).toBe("Hello");
        expect(reasonOf(saveButton())).toBe(fa.Common.reasons.nothingChanged);
    });

    it("saves with ⌘S / Ctrl+S only when dirty, and never lets the browser's save dialog open", async () => {
        render(<Page initial={{ title: "Hello", note: "x" }} />);
        const pristine = pressSave();
        await flush();
        expect(pristine.defaultPrevented).toBe(true);
        expect(onSubmit).not.toHaveBeenCalled();

        type(input("title"), "Changed");
        await flush();
        const dirty = pressSave();
        await flush();
        expect(dirty.defaultPrevented).toBe(true);
        expect(onSubmit).toHaveBeenCalledWith({ title: "Changed", note: "x" });
        await flush();
        expect(reasonOf(saveButton())).toBe(fa.Common.reasons.nothingChanged);
    });

    it("opens the Disclosure holding the first invalid field, focuses it and toasts the count", async () => {
        render(<Page initial={{ title: "Hello", note: "" }} />);
        type(input("title"), "Changed");
        await flush();
        expect(input("note").closest("[data-slot=disclosure]")?.querySelector("[hidden]")).not.toBeNull();

        pressSave();
        await flush();
        await flush();
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 60));
        });
        expect(onSubmit).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(input("note"));
        expect(input("note").closest("[hidden]")).toBeNull();
        expect(toasts.add).toHaveBeenCalledWith(expect.objectContaining({ title: "۱ مورد نیاز به اصلاح دارد" }));
    });
});

describe("RecordPage layout", () => {
    it("puts the lead first and activity last on phones, and collapses both columns into the grid", () => {
        render(<Page />);
        const lead = container.querySelector('[data-testid="lead"]')!.parentElement!;
        const activity = container.querySelector('[data-testid="activity"]')!.parentElement!;
        const aside = container.querySelector('[data-slot="record-aside"]')!;
        const main = container.querySelector('[data-slot="record-main"]')!;
        expect(lead.className).toContain("order-first");
        expect(lead.className).toContain("xl:order-none");
        expect(activity.className).toContain("order-last");
        expect(aside.className.split(" ")).toContain("contents");
        expect(aside.className).toContain("xl:flex");
        expect(main.className.split(" ")).toContain("contents");
        expect(container.querySelector("form[data-slot=record-page]")?.className).toContain("max-w-[80rem]");
    });
});
