/**
 * The fixed numbers of the sales-invoice money model (design: `docs/invoices.md` §3.2, §3.6). The API
 * mirrors the ranges in its validators and table CHECKs, and the admin editor uses them for its field
 * bounds, so one constant change moves every surface together.
 */

/**
 * The rounding step in Rial. Every computed amount is a multiple of it (one Toman), so a Toman-unit
 * PSP can always charge the exact total. A constant, not a setting.
 */
export const INVOICE_STEP = 10;

/** Quantities are stored and computed in milli-units: 2.5 metres is `2500`. */
export const QUANTITY_SCALE = 1000;

/** Rates and percent discounts are basis points: 10 % is `1000`, 100 % is `10000`. */
export const BASIS_POINTS = 10_000;

/** Every bound the money model enforces. Money is in Rial, quantities in milli-units, rates in basis points. */
export const INVOICE_LIMITS = {
    /** Lines on one document. A draft may hold none; sending needs at least `min`. */
    lines: { min: 1, max: 200 },
    /** A line's unit price. */
    unitPrice: { min: 0, max: 1_000_000_000_000 },
    /** A line's quantity: 0.001 to 1,000,000. */
    quantityMilli: { min: 1, max: 1_000_000_000 },
    /** A percent discount, line or document level: 0 % to 100 %. */
    percentBp: { min: 0, max: BASIS_POINTS },
    /** A line's tax rate: 0 % to 100 %. */
    taxRateBp: { min: 0, max: BASIS_POINTS },
    /**
     * Any other amount: a fixed discount, the shipping amount, a line's base, the subtotal and the
     * grand total. Keeps every intermediate value far below `Number.MAX_SAFE_INTEGER`.
     */
    money: { min: 0, max: 100_000_000_000_000 },
    /** A line's name, in characters. */
    name: { min: 1, max: 255 },
    /** A line's note, in characters. */
    note: { max: 500 },
    /** A line's unit label («عدد», «متر»), in characters. */
    unit: { max: 24 },
    /** The note printed for the customer, in characters. */
    notesCustomer: { max: 1000 },
    /** The members-only note, in characters. */
    notesInternal: { max: 2000 },
    /** How long a sent document stays payable, in hours. */
    validityHours: { min: 1, max: 720 },
} as const;
