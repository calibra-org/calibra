/**
 * Browser-only: shrink a photo before it is uploaded through a server action (whose request body is
 * capped around 1 MB). Draws it onto a canvas at most `maxEdge` px on its long side and re-encodes as
 * JPEG, lowering the quality until it fits `maxBytes`. The API re-encodes to WebP anyway, so nothing
 * is lost by sending a smaller JPEG.
 */
export async function downscaleImage(file: File, maxEdge = 1600, maxBytes = 900_000): Promise<Blob> {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas unavailable");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    for (const quality of [0.85, 0.75, 0.65, 0.5]) {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
        if (blob && blob.size <= maxBytes) return blob;
    }
    throw new Error("image too large");
}
