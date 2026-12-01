/**
 * Logo files imported by the provider registry. Under Next.js (Turbopack / webpack) an image import
 * resolves to a `StaticImageData` object; under Vite / Vitest it resolves to the URL string. The
 * registry normalises both. The `*.logo.*` suffix keeps these declarations from colliding with
 * Next's own `*.svg` / `*.png` ambient modules when both are in one program.
 */
declare module "*.logo.svg" {
    const asset: string | { src: string };
    export default asset;
}

declare module "*.logo.png" {
    const asset: string | { src: string };
    export default asset;
}
