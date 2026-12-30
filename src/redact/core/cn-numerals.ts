const DIGIT_VALUES: Readonly<Record<string, string>> = {
  〇: '0', 零: '0', 一: '1', 二: '2', 三: '3', 四: '4', 五: '5', 六: '6', 七: '7', 八: '8', 九: '9',
  幺: '1', 两: '2', 壹: '1', 贰: '2', 叁: '3', 肆: '4', 伍: '5', 陆: '6', 柒: '7', 捌: '8', 玖: '9',
}
const HAN_DIGITS = Object.keys(DIGIT_VALUES).join('')
const HAS_HAN_DIGIT = new RegExp(`[${HAN_DIGITS}]`, 'u')
const HAN_DIGIT = new RegExp(`[${HAN_DIGITS}]`, 'gu')
const DIGIT = `[0-9${HAN_DIGITS}]`
const SEPARATOR = String.raw`[\p{Zs}\t-]`
const SEPARATORS = new RegExp(SEPARATOR, 'gu')
/** One Han digit apart from the digits after it is a word: "统一 403 0704004". */
const LONE_HAN_DIGIT = new RegExp(`^[${HAN_DIGITS}]${SEPARATOR}+[0-9]`, 'u')
const NUMBER_RUN = new RegExp(`(${DIGIT}(?:${SEPARATOR}*${DIGIT}){3,})(?:${SEPARATOR}*[Xx])?`, 'gu')

export function hasHanDigit(text: string): boolean {
  return HAS_HAN_DIGIT.test(text)
}

/** Spans are in the detector's input, before any Han digits or separators are changed. */
export function* hanNumberRuns(text: string): Generator<{
  start: number; end: number; formatted: string; compact: string
}> {
  for (const { 0: run, 1: digits, index: start } of text.matchAll(NUMBER_RUN)) {
    if (!hasHanDigit(run) || LONE_HAN_DIGIT.test(run)) continue
    const ungrouped = digits!.replace(SEPARATORS, '')
    // The longest supported number is a 19-digit bank card.
    if (ungrouped.length > 19) continue
    // X belongs to the number only as the final position of an 18-digit ID.
    const raw = ungrouped.length === 17 ? run : digits!
    const formatted = raw.replace(HAN_DIGIT, (ch) => DIGIT_VALUES[ch]!)
    const compact = formatted.replace(SEPARATORS, '')
    yield { start, end: start + raw.length, formatted, compact }
  }
}
