import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { avatarSources, UserAvatar, type UserAvatarImage } from "./UserAvatar";

/**
 * The operator avatar's contract: the initials disc shows whenever the photo is absent, still
 * loading, or broken, and the photo replaces it only once it has loaded; the rendition picked
 * covers the rendered size at 1x and 2x.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const IMAGE: UserAvatarImage = {
    small: "https://cdn.test/a-thumbnail.webp",
    medium: "https://cdn.test/a-medium.webp",
    large: "https://cdn.test/a-large.webp",
};

/** Stand-in for `window.Image`: Base UI probes the photo with one, and jsdom never loads images. */
class FakeImage {
    static instances: FakeImage[] = [];
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    complete = false;
    naturalWidth = 0;
    src = "";
    srcset = "";
    sizes = "";
    crossOrigin: string | null = null;
    referrerPolicy = "";
    constructor() {
        FakeImage.instances.push(this);
    }
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    FakeImage.instances = [];
    vi.stubGlobal("Image", FakeImage);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

function render(image: UserAvatarImage | null, px = 40) {
    act(() => root.render(<UserAvatar image={image} displayName="Sara Ahmadi" email="sara@shop.test" px={px} />));
}

const photo = () => container.querySelector("img");
const fallbackText = () => container.querySelector("[data-slot=avatar-fallback]")?.textContent ?? null;

describe("UserAvatar", () => {
    it("shows the initials when there is no photo", () => {
        render(null);
        expect(fallbackText()).toBe("SA");
        expect(photo()).toBeNull();
        expect(FakeImage.instances).toHaveLength(0);
    });

    it("keeps the initials while the photo loads, then shows the photo", () => {
        render(IMAGE);
        expect(fallbackText()).toBe("SA");
        expect(photo()).toBeNull();

        const probe = FakeImage.instances.at(-1)!;
        expect(probe.src).toBe(IMAGE.small);
        act(() => probe.onload?.());

        expect(photo()?.getAttribute("src")).toBe(IMAGE.small);
        expect(photo()?.getAttribute("srcset")).toBe(`${IMAGE.small} 1x, ${IMAGE.medium} 2x`);
        expect(fallbackText()).toBeNull();
    });

    it("falls back to the initials when the photo fails to load", () => {
        render(IMAGE);
        act(() => FakeImage.instances.at(-1)!.onerror?.());
        expect(photo()).toBeNull();
        expect(fallbackText()).toBe("SA");
    });

    it("is decorative so the surrounding control names the person", () => {
        render(IMAGE);
        expect(container.querySelector("[data-testid=user-avatar]")?.getAttribute("aria-hidden")).toBe("true");
    });
});

describe("avatarSources", () => {
    it.each([
        [28, IMAGE.small, `${IMAGE.small} 1x`],
        [40, IMAGE.small, `${IMAGE.small} 1x, ${IMAGE.medium} 2x`],
        [72, IMAGE.medium, `${IMAGE.medium} 1x, ${IMAGE.large} 2x`],
        [128, IMAGE.medium, `${IMAGE.medium} 1x, ${IMAGE.large} 2x`],
        [200, IMAGE.large, `${IMAGE.large} 1x`],
        [400, IMAGE.large, `${IMAGE.large} 1x`],
    ])("at %ipx picks %s", (px, src, srcSet) => {
        expect(avatarSources(IMAGE, px)).toEqual({ src, srcSet });
    });
});
