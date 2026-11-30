/**
 * Carrier logo files imported by `lib/carriers.ts`. Under Next.js an image import resolves to a
 * `StaticImageData` object; the `*.logo.*` suffix keeps these declarations from colliding with
 * Next's own `*.svg` / `*.png` ambient modules.
 */
declare module "*.logo.svg" {
    const asset: { src: string; width: number; height: number };
    export default asset;
}

declare module "*.logo.png" {
    const asset: { src: string; width: number; height: number };
    export default asset;
}
