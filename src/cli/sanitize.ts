export function sanitize(text: string): string {
  return text.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u200b\u2028\u2029\u2060\ufeff\u{e0000}-\u{e007f}\p{Bidi_Control}]/gu, char => {
    const hex = char.codePointAt(0)!.toString(16);
    return hex.length <= 2 ? "\\x" + hex.padStart(2, "0") : "\\u" + hex.padStart(4, "0");
  });
}
