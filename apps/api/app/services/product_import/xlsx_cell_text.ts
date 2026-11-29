/**
 * Render an ExcelJS cell value as the text a spreadsheet app displays — the importer works on
 * strings only, exactly like the CSV path. Mirrors what the previous SheetJS reader produced with
 * `raw: false` (its SSF number-format engine), for the formats that show up in product sheets:
 *
 *  - strings (shared, inline, rich text runs, formula string results) → their text, with OOXML
 *    `_xHHHH_` escapes decoded; Persian/Arabic text and digits pass through untouched,
 *  - booleans → `TRUE` / `FALSE`, errors → their code (`#N/A`),
 *  - numbers → formatted with the cell's number format: `General` (SSF's 11-character rule),
 *    fixed decimals, thousands separators, percent, scientific, literal prefixes/suffixes,
 *    multi-section (`pos;neg;zero`) formats,
 *  - dates → the cell's date format (`m/d/yy` for Excel's built-in short date, like SheetJS).
 *
 * Anything this subset can't express (fractions, conditional sections, elapsed `[h]` times, …)
 * falls back to `General`, which still yields the full numeric value.
 */

/**
 * Built-in format strings as ExcelJS names them → the strings SheetJS used for the same numFmtId.
 * Only the ids whose spelling differs are listed.
 */
const BUILTIN_REMAP: Record<string, string> = {
    "mm-dd-yy": "m/d/yy",
    'm/d/yy "h":mm': "m/d/yy h:mm",
};

const MONTHS = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MS_PER_DAY = 86_400_000;
const UNIX_EPOCH_SERIAL = 25_569;

/** Loose shape of `cell.value` as the ExcelJS streaming reader produces it. */
export type XlsxCellValue =
    | null
    | undefined
    | string
    | number
    | boolean
    | Date
    | { richText: Array<{ text?: string | null }> }
    | { formula?: string; sharedFormula?: string; result?: unknown }
    | { error: string }
    | { text?: unknown; hyperlink?: string }
    | Record<string, unknown>;

/** Display text for one cell. `numFmt` is the cell's resolved number-format string, if any. */
export function cellText(value: XlsxCellValue, numFmt: string | undefined): string {
    if (value === null || value === undefined) return "";
    if (typeof value === "string") return decodeEscapes(value);
    if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
    if (typeof value === "number") return formatNumber(value, numFmt);
    if (value instanceof Date) return formatNumber(dateToSerial(value), numFmt ?? "m/d/yy");
    if ("richText" in value && Array.isArray(value.richText)) {
        return decodeEscapes(value.richText.map((run) => run.text ?? "").join(""));
    }
    if ("error" in value && typeof value.error === "string") return value.error;
    if ("formula" in value || "sharedFormula" in value || "result" in value) {
        return cellText((value as { result?: unknown }).result as XlsxCellValue, numFmt);
    }
    if ("text" in value) return cellText(value.text as XlsxCellValue, numFmt);
    return "";
}

/** ExcelJS converts date-formatted serials to UTC `Date`s; turn them back into 1900-system serials. */
function dateToSerial(date: Date): number {
    return UNIX_EPOCH_SERIAL + date.getTime() / MS_PER_DAY;
}

function decodeEscapes(text: string): string {
    if (!text.includes("_x")) return text;
    return text.replace(/_x([0-9A-Fa-f]{4})_/g, (_match, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
}

/**
 * Format a number with an Excel number-format string. NaN (e.g. a cached `#N/A` formula result
 * that ExcelJS parsed as a float) renders empty.
 */
export function formatNumber(value: number, numFmt: string | undefined): string {
    if (!Number.isFinite(value)) return "";
    const fmt = BUILTIN_REMAP[numFmt ?? ""] ?? numFmt ?? "General";
    if (/^general$/i.test(fmt.trim())) return general(value);

    const sections = splitSections(fmt);
    if (sections.some((s) => /\[[<>=]/.test(s))) return general(value);
    let section = sections[0]!;
    let sign = "";
    let magnitude = value;
    if (value < 0) {
        magnitude = -value;
        if (sections.length >= 2 && sections[1]!.trim() !== "") section = sections[1]!;
        else sign = "-";
    } else if (value === 0 && sections.length >= 3) {
        section = sections[2]!;
    }

    const tokens = tokenize(section);
    if (tokens === null) return general(value);
    if (tokens.some((t) => t.kind === "date")) return sign + formatDate(magnitude, tokens);
    if (!tokens.some((t) => t.kind === "digit")) {
        if (tokens.some((t) => t.kind === "text")) return general(value);
        if (/^general$/i.test(section.trim())) return general(value);
        return tokens.map((t) => t.text).join("");
    }
    const numeric = formatNumeric(magnitude, tokens);
    return numeric === null ? general(value) : sign + numeric;
}

/** Split `pos;neg;zero;text` while respecting quotes, escapes and brackets. */
function splitSections(fmt: string): string[] {
    const out: string[] = [];
    let current = "";
    let inQuote = false;
    let inBracket = false;
    for (let i = 0; i < fmt.length; i++) {
        const ch = fmt[i]!;
        if (ch === "\\" && !inQuote && i + 1 < fmt.length) {
            current += ch + fmt[++i];
            continue;
        }
        if (ch === '"' && !inBracket) inQuote = !inQuote;
        else if (ch === "[" && !inQuote) inBracket = true;
        else if (ch === "]" && !inQuote) inBracket = false;
        if (ch === ";" && !inQuote && !inBracket) {
            out.push(current);
            current = "";
            continue;
        }
        current += ch;
    }
    out.push(current);
    return out;
}

type Token =
    | { kind: "literal"; text: string }
    | { kind: "digit"; text: string }
    | { kind: "date"; text: string }
    | { kind: "ampm"; text: string }
    | { kind: "text"; text: string };

/**
 * Tokenize one section. Returns `null` for constructs outside the supported subset so the caller
 * falls back to `General`.
 */
function tokenize(section: string): Token[] | null {
    const tokens: Token[] = [];
    let i = 0;
    while (i < section.length) {
        const ch = section[i]!;
        const rest = section.slice(i);
        if (ch === '"') {
            const end = section.indexOf('"', i + 1);
            const close = end === -1 ? section.length : end;
            tokens.push({ kind: "literal", text: section.slice(i + 1, close) });
            i = close + 1;
            continue;
        }
        if (ch === "\\") {
            tokens.push({ kind: "literal", text: section[i + 1] ?? "" });
            i += 2;
            continue;
        }
        if (ch === "_") {
            tokens.push({ kind: "literal", text: " " });
            i += 2;
            continue;
        }
        if (ch === "*") {
            i += 2;
            continue;
        }
        if (ch === "[") {
            const end = section.indexOf("]", i);
            if (end === -1) return null;
            const inner = section.slice(i + 1, end);
            if (inner.startsWith("$")) {
                const symbol = inner.slice(1).split("-")[0] ?? "";
                if (symbol !== "") tokens.push({ kind: "literal", text: symbol });
            } else if (/^(h+|m+|s+)$/i.test(inner)) {
                return null;
            }
            i = end + 1;
            continue;
        }
        const ampm = /^(AM\/PM|A\/P)/i.exec(rest);
        if (ampm) {
            tokens.push({ kind: "ampm", text: ampm[1]! });
            i += ampm[1]!.length;
            continue;
        }
        const dateRun = /^(y+|m+|d+|h+|s+)/i.exec(rest);
        if (dateRun) {
            tokens.push({ kind: "date", text: dateRun[1]!.toLowerCase() });
            i += dateRun[1]!.length;
            continue;
        }
        if (ch === "0" || ch === "#" || ch === "?" || ch === "." || ch === "," || ch === "%") {
            tokens.push({ kind: "digit", text: ch });
            i++;
            continue;
        }
        if ((ch === "E" || ch === "e") && (section[i + 1] === "+" || section[i + 1] === "-")) {
            tokens.push({ kind: "digit", text: `E${section[i + 1]}` });
            i += 2;
            continue;
        }
        if (ch === "@") {
            tokens.push({ kind: "text", text: "@" });
            i++;
            continue;
        }
        if (ch === "/") {
            const prev = tokens[tokens.length - 1];
            if (prev?.kind === "digit" && /[0#?]/.test(prev.text)) return null;
        }
        tokens.push({ kind: "literal", text: ch });
        i++;
    }
    return tokens;
}

/**
 * Numeric sections: literals before the first and after the last placeholder are kept verbatim;
 * the placeholder run itself must be contiguous (`#,##0.00`, `0%`, `0.00E+00`).
 */
function formatNumeric(magnitude: number, tokens: Token[]): string | null {
    const first = tokens.findIndex((t) => t.kind === "digit");
    let last = -1;
    for (let k = tokens.length - 1; k >= 0; k--) {
        if (tokens[k]!.kind === "digit") {
            last = k;
            break;
        }
    }
    const core = tokens.slice(first, last + 1);
    if (core.some((t) => t.kind !== "digit")) return null;
    const prefix = tokens
        .slice(0, first)
        .map((t) => t.text)
        .join("");
    const suffix = tokens
        .slice(last + 1)
        .map((t) => t.text)
        .join("");
    let pattern = core.map((t) => t.text).join("");

    let value = magnitude;
    const percents = (pattern.match(/%/g) ?? []).length;
    value *= 10 ** (2 * percents);
    pattern = pattern.replace(/%/g, "");
    const percentText = "%".repeat(percents);

    const expIndex = pattern.search(/E[+-]/);
    if (expIndex !== -1) {
        const mantissa = pattern.slice(0, expIndex);
        const expDigits = Math.max(2, pattern.slice(expIndex + 2).replace(/[^0]/g, "").length);
        const decimals = (mantissa.split(".")[1] ?? "").replace(/[^0#?]/g, "").length;
        const [m, e] = value.toExponential(decimals).toUpperCase().split("E");
        const exp = Number(e);
        const expText = String(Math.abs(exp)).padStart(expDigits, "0");
        const expSign = exp < 0 ? "-" : pattern[expIndex + 1] === "+" ? "+" : "";
        return `${prefix}${m}E${expSign}${expText}${percentText}${suffix}`;
    }

    const scaleMatch = /,+$/.exec(pattern);
    if (scaleMatch) {
        value /= 1000 ** scaleMatch[0].length;
        pattern = pattern.slice(0, -scaleMatch[0].length);
    }

    const [intPattern = "", decPattern = ""] = pattern.split(".");
    const hasDot = pattern.includes(".");
    const grouping = intPattern.includes(",");
    const minInt = intPattern.replace(/[^0]/g, "").length;
    const decPlaces = decPattern.replace(/[^0#?]/g, "").length;
    const minDec = decPattern.replace(/[^0]/g, "").length;

    const rounded = roundHalfUp(value, decPlaces);
    let [intText = "0", decText = ""] = rounded.toFixed(decPlaces).split(".");
    if (decText.length > minDec) {
        let trimmed = decText;
        while (trimmed.length > minDec && trimmed.endsWith("0")) trimmed = trimmed.slice(0, -1);
        decText = trimmed;
    }
    if (intText === "0" && minInt === 0) intText = "";
    intText = intText.padStart(minInt, "0");
    if (grouping) intText = intText.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    const body = hasDot ? `${intText}.${decText}` : intText;
    return `${prefix}${body}${percentText}${suffix}`;
}

/** Decimal-safe half-up rounding (`toFixed` alone rounds 1.005 down to 1.00). */
function roundHalfUp(value: number, places: number): number {
    if (places === 0) return Math.round(value);
    return Number(`${Math.round(Number(`${value}e${places}`))}e-${places}`);
}

/** Date/time sections: y/m/d/h/s runs, AM/PM, literals. `m` after `h` or before `s` is minutes. */
function formatDate(serial: number, tokens: Token[]): string {
    const parts = serialToParts(serial);
    const twelveHour = tokens.some((t) => t.kind === "ampm");
    const out: string[] = [];
    for (let k = 0; k < tokens.length; k++) {
        const token = tokens[k]!;
        if (token.kind === "ampm") {
            const pm = parts.hours >= 12;
            out.push(token.text.length > 3 ? (pm ? "PM" : "AM") : pm ? "P" : "A");
            continue;
        }
        if (token.kind === "digit") {
            /** Fractional seconds (`ss.00`) are dropped along with their decimal point. */
            const next = tokens[k + 1];
            const isFractionPoint = token.text === "." && next?.kind === "digit" && next.text === "0";
            if (!isFractionPoint && !/[0#?]/.test(token.text)) out.push(token.text);
            continue;
        }
        if (token.kind !== "date") {
            out.push(token.text);
            continue;
        }
        const run = token.text;
        const kind = run[0];
        if (kind === "y") {
            out.push(run.length <= 2 ? String(parts.year % 100).padStart(2, "0") : String(parts.year));
        } else if (kind === "d") {
            if (run.length === 1) out.push(String(parts.day));
            else if (run.length === 2) out.push(String(parts.day).padStart(2, "0"));
            else if (run.length === 3) out.push(DAYS[parts.weekday]!.slice(0, 3));
            else out.push(DAYS[parts.weekday]!);
        } else if (kind === "h") {
            let h = parts.hours;
            if (twelveHour) h = h % 12 === 0 ? 12 : h % 12;
            out.push(run.length === 1 ? String(h) : String(h).padStart(2, "0"));
        } else if (kind === "s") {
            out.push(run.length === 1 ? String(parts.seconds) : String(parts.seconds).padStart(2, "0"));
        } else if (isMinuteContext(tokens, k)) {
            out.push(run.length === 1 ? String(parts.minutes) : String(parts.minutes).padStart(2, "0"));
        } else if (run.length === 1) {
            out.push(String(parts.month));
        } else if (run.length === 2) {
            out.push(String(parts.month).padStart(2, "0"));
        } else if (run.length === 3) {
            out.push(MONTHS[parts.month - 1]!.slice(0, 3));
        } else if (run.length === 5) {
            out.push(MONTHS[parts.month - 1]!.slice(0, 1));
        } else {
            out.push(MONTHS[parts.month - 1]!);
        }
    }
    return out.join("");
}

function isMinuteContext(tokens: Token[], index: number): boolean {
    if (tokens[index]!.text.length > 2) return false;
    for (let k = index - 1; k >= 0; k--) {
        const t = tokens[k]!;
        if (t.kind === "date") {
            if (t.text[0] === "h") return true;
            break;
        }
    }
    for (let k = index + 1; k < tokens.length; k++) {
        const t = tokens[k]!;
        if (t.kind === "date") return t.text[0] === "s";
    }
    return false;
}

interface DateParts {
    year: number;
    month: number;
    day: number;
    weekday: number;
    hours: number;
    minutes: number;
    seconds: number;
}

/**
 * Split a 1900-system serial into calendar parts the way SSF does: whole seconds (rounded up when
 * within 0.0001s of the next), and Excel's phantom 1900-02-29 at serial 60.
 */
function serialToParts(serial: number): DateParts {
    let days = Math.floor(serial);
    const fraction = serial - days;
    let seconds = Math.floor(86_400 * fraction);
    if (86_400 * fraction - seconds > 0.9999) seconds++;
    if (seconds >= 86_400) {
        seconds = 0;
        days++;
    }
    let year: number;
    let month: number;
    let day: number;
    let weekday: number;
    if (days === 60) {
        year = 1900;
        month = 2;
        day = 29;
        weekday = 3;
    } else {
        const offset = days < 60 ? days + 1 : days;
        const date = new Date(Date.UTC(1899, 11, 30) + offset * MS_PER_DAY);
        year = date.getUTCFullYear();
        month = date.getUTCMonth() + 1;
        day = date.getUTCDate();
        weekday = date.getUTCDay();
    }
    return {
        year,
        month,
        day,
        weekday,
        hours: Math.floor(seconds / 3600),
        minutes: Math.floor((seconds % 3600) / 60),
        seconds: seconds % 60,
    };
}

/** SSF's `General`: integers verbatim, everything else squeezed into ~11 characters. */
function general(value: number): string {
    if ((value | 0) === value) return value.toString(10);
    const exponent = Math.floor(Math.log(Math.abs(value)) * Math.LOG10E);
    let out: string;
    if (exponent >= -4 && exponent <= -1) out = value.toPrecision(10 + exponent);
    else if (Math.abs(exponent) <= 9) out = smallExponent(value);
    else if (exponent === 10) out = value.toFixed(10).slice(0, 12);
    else out = largeExponent(value);
    return stripDecimal(normalizeExponent(out.toUpperCase()));
}

function stripDecimal(text: string): string {
    return text.includes(".") ? text.replace(/(?:\.0*|(\.\d*[1-9])0+)$/, "$1") : text;
}

function normalizeExponent(text: string): string {
    if (!text.includes("E")) return text;
    return text.replace(/(?:\.0*|(\.\d*[1-9])0+)[Ee]/, "$1E").replace(/(E[+-])(\d)$/, "$10$2");
}

function smallExponent(value: number): string {
    const width = value < 0 ? 12 : 11;
    let out = stripDecimal(value.toFixed(12));
    if (out.length <= width) return out;
    out = value.toPrecision(10);
    if (out.length <= width) return out;
    return value.toExponential(5);
}

function largeExponent(value: number): string {
    const out = stripDecimal(value.toFixed(11));
    return out.length > (value < 0 ? 12 : 11) || out === "0" || out === "-0" ? value.toPrecision(6) : out;
}
