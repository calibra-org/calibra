import { encode } from "uqr";

/**
 * The invoice link's QR code for the printed document (design §8.4). Its own subpath,
 * `@raayti/invoicing/qr`, so the admin's money math never bundles the encoder. Uses `uqr` (MIT, no
 * dependencies) for the encoding; the SVG is drawn here so it stays compact (one run per row of
 * dark modules) and crisp in Chromium's PDF output.
 */

/** Error correction level M: about 15 % of the code can be damaged (a stamp over it, a fold). */
const ECC = "M";

/** The quiet zone the QR specification asks for, in modules. */
export const QR_QUIET_ZONE = 4;

export interface QrCode {
    /** QR version (1–40); a typical invoice link is 3 or 4. */
    version: number;
    /** Modules per side, the quiet zone included. */
    size: number;
    /** `true` = dark, row by row, the quiet zone included. */
    modules: boolean[][];
}

/** Encodes `text` (UTF-8, byte mode) at level M with the standard quiet zone. */
export function encodeQr(text: string): QrCode {
    const result = encode(text, { ecc: ECC, border: QR_QUIET_ZONE });
    return { version: result.version, size: result.size, modules: result.data };
}

/**
 * A standalone SVG of the QR code for `text`: a white square with one path of dark runs, sized in
 * module units (`viewBox="0 0 size size"`) so the page scales it with CSS. Escaped colours are not
 * needed: both are fixed here.
 */
export function qrSvg(text: string): string {
    const { size, modules } = encodeQr(text);
    let path = "";
    modules.forEach((row, y) => {
        let x = 0;
        while (x < size) {
            if (!row[x]) {
                x += 1;
                continue;
            }
            const start = x;
            while (x < size && row[x]) x += 1;
            path += `M${start} ${y}h${x - start}v1h${start - x}z`;
        }
    });
    return (
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">` +
        `<rect width="${size}" height="${size}" fill="#fff"/><path fill="#000" d="${path}"/></svg>`
    );
}
