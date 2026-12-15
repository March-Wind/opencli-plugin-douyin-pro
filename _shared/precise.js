// Serialized into browser fetches as well as used on raw capture bodies.
// Never touch quoted text or decode an integer through an imprecise Number.
export function parseExact(text) {
    const tokens = /"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
    return JSON.parse(text.replace(tokens, token =>
        /^-?[1-9]\d{15,}$/.test(token) ? '"' + token + '"' : token));
}

export function decimal(value) {
    if (typeof value === 'string' && /^\d+$/.test(value)) return value;
    return Number.isSafeInteger(value) && value >= 0 ? String(value) : '';
}

export function nextCursor(value, visited) {
    const cursor = decimal(value);
    if (!cursor || visited.has(cursor)) return null;
    visited.add(cursor);
    return cursor;
}
