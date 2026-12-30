import { BUILTIN_RULES, type PatternRule } from './rules.ts'
import { hanNumberRuns, hasHanDigit } from './cn-numerals.ts'
import type { NerSpan } from './ner.ts'
import { isExempt, TYPE_LABELS, type BuiltinEntityType, type Confidence, type DictionaryTerm, type Entity, type ExemptableType } from './types.ts'
import { isPlausibleIdCard15, isValidIdCard18, isValidUscc, luhnValid } from './validators.ts'

export interface DetectOptions {
  readonly dictionary?: readonly DictionaryTerm[]
  /** Compiled enterprise rules (see `compileCustomRules`). */
  readonly customRules?: readonly PatternRule[]
  readonly ner?: {
    get(text: string): readonly NerSpan[] | undefined
    readonly threshold: number
    readonly ignoreWords?: ReadonlySet<string>
  }
  /** Categories the user chose to leave unmasked. */
  readonly exempt?: ReadonlySet<ExemptableType> | undefined
}

/** Inputs longer than this are refused (fail-closed) instead of scanned. */
export const MAX_SCAN_CHARS = 2_000_000
/** Wall-clock budget for one `detect` call; exceeding it fails closed. */
export const SCAN_BUDGET_MS = 1_000

const BEFORE_WINDOW = 16
const AFTER_WINDOW = 8

const PHONE_POSITIVE = /手机|电话|联系|致电|来电|号码|微信|mobile|phone|tel/iu
const PHONE_IDENTIFIER_LABELS = '工号|批次号?'
/** A field name or prefix that says the digits are an ID: `uid=`, `"traceId": "`, `req-`. */
const ID_FIELD = String.raw`(?<![A-Za-z])(?:[A-Za-z_]*id|ts|seq|port|version)["']?\s{0,3}[:=]\s{0,3}["']?$|(?<![A-Za-z])(?:req|trace|msg|job|task)[-_]$`
const PHONE_NEGATIVE = new RegExp(`${ID_FIELD}|${PHONE_IDENTIFIER_LABELS}|(?:工单号?|版本|数量)[\\s:=#是为]*$|订单|单号|编号|编码|流水|金额|余额|序列|时间戳|timestamp|order`, 'iu')
const PHONE_IDENTIFIER = new RegExp(String.raw`(?:${PHONE_IDENTIFIER_LABELS})[\s:=是为]*$`, 'u')
const AMOUNT_AFTER = /^\s*(?:元|万|亿|笔|次|%|股|份)/u

const BANK_POSITIVE = /卡号|银行卡|储蓄卡|信用卡|借记卡|账号|帐号|账户|收款|转账|(?:新|旧|该|此|本|原|副|主)卡(?![券包套])|card|account/iu
const BANK_NEGATIVE = new RegExp(`${ID_FIELD}|订单|单号|运单|快递|流水|编号|时间戳|timestamp|imei|iccid|sim|序列号|order|tracking|trace|span`, 'iu')

const ID_POSITIVE = /身份证|证件|公民身份|身份号|id\s*card|id_?no|idcard/iu
const USCC_POSITIVE = /信用代码|社会信用|税号|纳税人识别号|统一代码|营业执照|uscc/iu

const LANDLINE_NEGATIVE = /单号|编号|编码|流水|commit/iu
const LANDLINE_POSITIVE = /电话|座机|固话|联系|传真|总机|tel|phone|fax/iu

const ALNUM = /[0-9A-Za-z]/u

/** Type order breaks ties when two candidates have the same confidence and length. */
const TYPE_PRIORITY: Readonly<Record<Entity['type'], number>> = {
  SECRET: 0,
  CUSTOM: 1,
  DICT: 2,
  ID_CARD: 3,
  USCC: 4,
  BANK_CARD: 5,
  FUND_ACCOUNT: 6,
  PHONE: 7,
  LANDLINE: 8,
  PASSPORT: 9,
  TRAVEL_PERMIT: 10,
  EMAIL: 11,
  NAME: 12,
  CARD_AUTH: 13,
  OTP: 14,
}
const CONFIDENCE_RANK: Readonly<Record<Confidence, number>> = { high: 3, medium: 2, low: 1 }

const HEX = /^[0-9A-Fa-f]{2}$/u

/**
 * Normalize for matching while keeping a way back to original offsets:
 * full-width ASCII becomes half-width, the ideographic space a space,
 * zero-width characters are dropped, and URL percent-escapes of printable
 * ASCII (`%31` → `1`) are decoded. Normalized char `i` came from original
 * `[map[i], mapEnd[i])`.
 */
export function normalize(text: string): { readonly text: string; readonly map: readonly number[]; readonly mapEnd: readonly number[] } {
  let out = ''
  const map: number[] = []
  const mapEnd: number[] = []
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code === 0x200b || code === 0x200c || code === 0x200d || code === 0x2060 || code === 0xfeff) continue
    if (code === 0x25 && HEX.test(text.slice(i + 1, i + 3))) {
      const decoded = Number.parseInt(text.slice(i + 1, i + 3), 16)
      if (decoded >= 0x20 && decoded <= 0x7e && decoded !== 0x25) {
        out += String.fromCharCode(decoded)
        map.push(i)
        mapEnd.push(i + 3)
        i += 2
        continue
      }
    }
    let ch = text[i] as string
    if (code >= 0xff01 && code <= 0xff5e) ch = String.fromCharCode(code - 0xfee0)
    else if (code === 0x3000) ch = ' '
    out += ch
    map.push(i)
    mapEnd.push(i + 1)
  }
  return { text: out, map, mapEnd }
}

interface Candidate {
  readonly type: Entity['type']
  readonly label: string
  readonly start: number
  readonly end: number
  readonly confidence: Confidence
  readonly value: string
  readonly block?: boolean
}

/**
 * A match must not be glued to a letter or digit. The check applies only on a
 * side where the match itself starts or ends with one: `phone+86 138…` and
 * `tel(010)…` begin with `+` / `(`, which already separate them from the label.
 */
function boundaryOk(text: string, start: number, end: number): boolean {
  const glueBefore = ALNUM.test(text[start] ?? '') && start > 0 && ALNUM.test(text[start - 1] ?? '')
  const glueAfter = ALNUM.test(text[end - 1] ?? '') && end < text.length && ALNUM.test(text[end] ?? '')
  return !glueBefore && !glueAfter
}

/** Digits of a decimal: `110.13812345678`, `13812345678.5`. After `1.` a phone at the start of a line, or a number right after its label, is a list item. */
function isDecimal(text: string, start: number, end: number): boolean {
  // `.13274206221104`, with the leading zero left out.
  if (/(?:^|[\s,;:([{<>=*+/?-])\.$/u.test(text.slice(Math.max(0, start - 2), start))) return true
  if (/^\.\d+(?!\d)/u.test(text.slice(end, end + 24))) return true
  const whole = /(?<![\d.])(\d+)\.$/u.exec(text.slice(Math.max(0, start - 20), start))?.[1]
  if (whole === undefined) return false
  if (!/^[1-9]\d?$/u.test(whole)) return true
  const lead = text.slice(Math.max(0, start - 300), start - whole.length - 1)
  if (/(?:电话|手机号?码?|卡号|(?<![a-z])(?:phone|mobile|tel))\s{0,3}[:=：]?\s{0,3}(?:\n[ \t]*\d{1,2}\.[^\n]*)*\s{0,3}$/iu.test(lead)) return false
  // No decimal has spaces or dashes inside.
  return !(/(?:^|\n)[ \t]*$/u.test(lead) && (end - start < 13 || /[ -]/u.test(text.slice(start, end))))
}

/** Names of amounts and sizes, in text, table headers and JSON keys. An 11-digit amount looks like a phone number. */
const AMOUNT_NAME = /营收|收入|利润|资产|负债|市值|总额|总计|合计|规模|成本|费用|现金|权益|净值|估值|份额|股本|股数|成交|交易[额量]|销售额|余额|金额|额度|本金|存款|贷款|借款|放款|回款|货款|账款|款项|应收|应付|资本|资金|授信|敞口|头寸|保证金|融资|预算|税额|字节|大小|revenue|income|profit|asset|liabilit|equity|amount|cost|price|volume|turnover|principal|capital|deposit|budget|exposure|valuation|(?:market|mkt|net|book|fair)[_ ]?val(?:ue)?|balance|cash|bytes|size|total|market_?cap|(?<![a-z])(?:(?:total|circ|float)?_?(?:mv|cap|aum|gdp|loan)|rss|vsz|vms|mem(?:ory)?|heap(?:_?(?:used|total))?|length)(?![a-z])/giu
/** What may stand between an amount's name and the number: the rest of the name, a unit, a year, earlier numbers. */
const AMOUNT_JOINT = /^[a-z_]{0,12}(?:[\s\d.:=()[\]|"'`*~≈%、+/-]|人民币|美元|港元|[元万亿股额量净为是约达到了共计值数本期末年月日季度上下半和及之]|分别|(?<![a-z])(?:rmb|cny|usd|hkd|yuan|is|was|of|in|sum)(?![a-z]))*$/iu
const AMOUNT_WINDOW = 48

const STOCK_CODE = /(?<![A-Za-z\d.])(?:\d{6}\.(?:SH|SZ|BJ|SS)|\d{4,5}\.HK|(?:sh|sz|bj)\d{6})(?![A-Za-z\d])/iu
/** The columns of `ls -l` before the size. */
const FILE_LISTING = /(?:^|\s)[-bcdlps][-rwxsStT]{9}[@+.]?\s+\d+\s+\S+\s+\S+\s+$/u
const ROW_WINDOW = 160

/** Whether a number stands where a row without a header has a size: after the prices of a quote, or in `ls -l`. */
function sizeInRow(text: string, start: number): boolean {
  const near = text.slice(Math.max(0, start - ROW_WINDOW), start)
  const line = near.slice(near.lastIndexOf('\n') + 1)
  if (FILE_LISTING.test(line)) return true
  if (!/[\s,|]["']?$/u.test(line) || PHONE_POSITIVE.test(line)) return false
  const cells = line.split(/[\s,|"']+/u).filter((cell) => cell !== '')
  let at = cells.length
  while (at > cells.length - 2 && at > 0 && /^[-+]?\d{1,15}$/u.test(cells[at - 1]!)) at--
  let prices = 0
  for (; at > 0 && /^[-+]?\d+\.\d+%?$/u.test(cells[at - 1]!); at--) prices++
  // Open, high, low and close come together; a single price needs a stock code.
  return prices >= 3 || prices > 0 && STOCK_CODE.test(line)
}

/** Whether the text just before a number names an amount: `营业收入为`, `"revenue": `, `| 总资产（元） | `. */
function amountBefore(text: string): boolean {
  const near = text.slice(-AMOUNT_WINDOW)
  const line = near.slice(near.lastIndexOf('\n') + 1)
  const end = lastMatchEnd(AMOUNT_NAME, line)
  if (end < 0) return false
  const rest = line.slice(end)
  return AMOUNT_JOINT.test(rest) && !PHONE_POSITIVE.test(rest)
}

const PHONE_NAME = /phone|mobile|(?<![a-z])(?:tel|cell)(?![a-z])|contact|手机|电话|联系/iu

/** Whether a JSON field or column name names an amount: `totalMv`, `hotel_cost`, but not `asset_phone`. */
export function isAmountKey(key: string): boolean {
  const name = key.replace(/([a-z])(?=[A-Z])|-/gu, '$1_').toLowerCase()
  return !PHONE_NAME.test(name) && name.slice(0, 64).search(AMOUNT_NAME) >= 0
}

/** What a column holds according to its name. */
type ColumnKind = 'amount' | 'phone' | undefined

const SEPARATORS = ['|', '\t', ',', '  '] as const
type Separator = (typeof SEPARATORS)[number]
/** The number and tab that file tools put in front of a line. */
const LINE_NUMBER = /^\s{0,8}\d{1,7}\t/u
const MAX_HEADER = 4_000

/**
 * Tells what the header above a table cell says about it. Cells are asked for in text order, and every
 * line and header is read once, so large tables stay fast.
 */
function tableColumns(text: string): (start: number, end: number) => ColumnKind {
  let read = 0
  let lineStart = 0
  /** Where the line starts after its line number. */
  let contentStart = 0
  let quoted = false
  /** For the current line: how many of each separator were read. */
  let seen = new Map<Separator, number>()
  const tops = new Map<Separator, Map<number, number>>()
  const headers = new Map<string, { readonly numbered: boolean; readonly kinds: ReadonlyMap<number, ColumnKind> }>()

  /** The header of the current line: the first line of the block that contains `separator`, or the nearest one naming a phone column. */
  function topOf(separator: Separator): number {
    let known = tops.get(separator)
    if (known === undefined) tops.set(separator, known = new Map())
    const walked: number[] = []
    let top = lineStart
    while (top > 0) {
      const found = known.get(top)
      if (found !== undefined) {
        top = found
        break
      }
      walked.push(top)
      const previous = text.lastIndexOf('\n', top - 2) + 1
      const line = text.slice(previous, top)
      if (!line.includes(separator)) break
      top = previous
      const names = line.slice(0, MAX_HEADER).replace(LINE_NUMBER, '')
      if (names.includes(separator) && PHONE_NAME.test(names) && !/\d{3}/u.test(names)) break
    }
    for (const at of walked) known.set(at, top)
    return top
  }

  /** Columns by number, or by where they end when printed columns are aligned on the right. */
  function headerOf(top: number, separator: Separator): { readonly numbered: boolean; readonly kinds: ReadonlyMap<number, ColumnKind> } {
    const key = `${separator}${top}`
    let header = headers.get(key)
    if (header === undefined) {
      const line = text.slice(top, text.indexOf('\n', top))
      const names = line.replace(LINE_NUMBER, '')
      const cells: [number, string][] = separator === '  '
        ? [...names.matchAll(/\S+/gu)].map((match) => [match.index + match[0].length, match[0]])
        : (separator === ',' ? names.replace(/"[^"]*"/gu, (cell) => cell.replaceAll(',', ' ')) : names).split(separator).map((name, column) => [column, name])
      header = {
        numbered: names !== line,
        kinds: new Map(cells.map(([column, name]) => [column, PHONE_NAME.test(name) ? 'phone' : amountBefore(name) ? 'amount' : undefined])),
      }
      headers.set(key, header)
    }
    return header
  }

  return (start, end) => {
    for (; read < start; read++) {
      const char = text[read]
      if (char === '\n') {
        lineStart = contentStart = read + 1
        quoted = false
        if (seen.size > 0) seen = new Map()
      } else if (char === '"' && (quoted || read === contentStart || text[read - 1] === ',')) quoted = !quoted
      else if (char === '\t' && contentStart === lineStart && read - lineStart < 16 && LINE_NUMBER.test(text.slice(lineStart, read + 1))) contentStart = read + 1
      else {
        // Two spaces separate the columns of printed data frames.
        const separator = char === '|' || char === '\t' || char === ',' && !quoted ? char : char === ' ' && text[read + 1] === ' ' ? '  ' : undefined
        if (separator !== undefined) seen.set(separator, (seen.get(separator) ?? 0) + 1)
      }
    }
    const numbered = contentStart > lineStart
    // In the first column the separator is still to come; a number and a tab may also be the first column itself.
    const separator = SEPARATORS.find((mark) => seen.has(mark)) ?? SEPARATORS.find((mark) => text.startsWith(mark, end)) ?? (numbered ? '\t' : undefined)
    if (separator === undefined) return undefined
    const top = topOf(separator)
    if (top === lineStart) return undefined
    const header = headerOf(top, separator)
    if (separator === '  ') return header.kinds.get(end - contentStart)
    const column = seen.get(separator) ?? 0
    if (separator !== '\t' || !numbered) return header.kinds.get(column)
    return header.numbered ? (seen.has('\t') || text[end] === '\t' ? header.kinds.get(column) : undefined) : header.kinds.get(column + 1)
  }
}

const COLUMN_LIST = /^(?:fields|columns)$/u
const NAME_LIST = /\[[^"[\]{}]*(?:"[^"\n]*"[^"[\]{}]*)*\]/uy
/** Keys that hold the rows of a table whose column names are listed apart: `{ fields: [...], items: [[...], ...] }`. */
export const TABLE_ROWS = /^(?:items|rows|data|values|records|list|entries|results?)$/u

interface JsonFrame {
  readonly object: boolean
  /** Object: the key being read. Array: the key it is held under. */
  key: string
  /** Object: what its columns hold, once their list was read. Row: the same, for its cells. */
  kinds?: readonly ColumnKind[] | undefined
  cell: number
}

/**
 * The same for JSON that cannot be parsed, because a tool put line numbers or other text around it.
 * The column list has to come before the rows. Reads the text once.
 */
function jsonColumns(text: string): (start: number) => ColumnKind {
  if (!/"(?:fields|columns)"\s*:\s*\[/u.test(text)) return () => undefined
  const frames: JsonFrame[] = []
  let read = 0
  let quote = -1
  let word = ''
  return (start) => {
    for (; read < start; read++) {
      const char = text[read]
      if (quote >= 0) {
        if (char === '\\') read++
        else if (char === '"' || char === '\n') {
          word = text.slice(quote + 1, Math.min(read, quote + 65))
          quote = -1
        }
        continue
      }
      const parent = frames.at(-1)
      if (char === '"') quote = read
      else if (char === ':' && parent?.object) parent.key = word
      else if (char === ',' && parent !== undefined) parent.cell++
      else if (char === '}' || char === ']') frames.pop()
      else if (char === '{') frames.push({ object: true, key: '', cell: 0 })
      else if (char === '[') {
        if (parent?.object && COLUMN_LIST.test(parent.key)) {
          NAME_LIST.lastIndex = read
          const names = NAME_LIST.exec(text)?.[0] ?? ''
          parent.kinds = [...names.matchAll(/"([^"\n]*)"/gu)].map(([, name = '']) => PHONE_NAME.test(name) ? 'phone' : isAmountKey(name) ? 'amount' : undefined)
        }
        const row = parent?.object === false && TABLE_ROWS.test(parent.key)
        frames.push({ object: false, key: parent?.object ? parent.key : '', cell: 0, kinds: row ? frames.at(-2)?.kinds : undefined })
      }
    }
    const row = frames.at(-1)
    return row?.object === false ? row.kinds?.[row.cell] : undefined
  }
}

/** End offset of the last match of `pattern` in `text`, or -1. */
function lastMatchEnd(pattern: RegExp, text: string): number {
  let end = -1
  for (const m of text.matchAll(new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`))) end = m.index + m[0].length
  return end
}

/** Which context word sits closest before the match: 'positive', 'negative' or undefined. */
function nearestContext(context: string, positive: RegExp, negative: RegExp): 'positive' | 'negative' | undefined {
  const pos = lastMatchEnd(positive, context)
  const neg = lastMatchEnd(negative, context)
  if (pos < 0 && neg < 0) return undefined
  return pos >= neg ? 'positive' : 'negative'
}

function before(text: string, start: number): string {
  return text.slice(Math.max(0, start - BEFORE_WINDOW), start)
}

function after(text: string, end: number): string {
  return text.slice(end, end + AFTER_WINDOW)
}

const digitsOnly = (value: string): string => value.replace(/[^\dXx]/gu, '').toUpperCase()

function builtin(type: BuiltinEntityType, start: number, end: number, confidence: Confidence, value: string): Candidate {
  return { type, label: TYPE_LABELS[type], start, end, confidence, value }
}

function detectIdCards(text: string, out: Candidate[]): void {
  for (const m of text.matchAll(/(?<!\d)\d{6}[ -]?\d{8}[ -]?\d{3}[\dXx]/gu)) {
    const start = m.index
    const end = start + m[0].length
    if (!boundaryOk(text, start, end)) continue
    const value = digitsOnly(m[0])
    if (isValidIdCard18(value)) out.push(builtin('ID_CARD', start, end, 'high', value))
  }
  for (const m of text.matchAll(/\d{15}/gu)) {
    const start = m.index
    const end = start + 15
    if (!boundaryOk(text, start, end)) continue
    if (isPlausibleIdCard15(m[0]) && ID_POSITIVE.test(before(text, start))) {
      out.push(builtin('ID_CARD', start, end, 'medium', m[0]))
    }
  }
}

/** 13-digit millisecond timestamps between 2000 and 2100; about one in ten passes Luhn by chance. */
const isMillisTimestamp = (value: string): boolean => value.length === 13 && Number(value) >= 946_684_800_000 && Number(value) < 4_102_444_800_000

function bankConfidence(text: string, start: number, end: number, value: string): Confidence | undefined {
  const nearest = nearestContext(before(text, start), BANK_POSITIVE, BANK_NEGATIVE)
  if (nearest === 'negative') return undefined
  if (nearest === 'positive') return 'high'
  if (isMillisTimestamp(value)) return undefined
  // Only separators and list connectors may precede a trailing card label.
  const suffix = text.slice(end, end + 10)
  const positive = suffix.search(BANK_POSITIVE)
  if (positive >= 0 && /^(?:[ \t(),|、和]|手机号)*$/u.test(suffix.slice(0, positive))) return 'high'
  // Without a card label, other lengths and prefixes are usually generated IDs or timestamps.
  if (value.startsWith('62') && (value.length === 16 || value.length === 19)) return 'medium'
  if (value.length === 16 && /^(?:4|5[1-5]|2[2-7])/u.test(value)) return 'medium'
  return 'low'
}

/** Groups of four in a character table or hex dump: `52BB 5352 5354 5353 5351 5366`. */
function inHexTable(text: string, start: number, end: number): boolean {
  if (nearestContext(before(text, start), BANK_POSITIVE, BANK_NEGATIVE) === 'positive') return false
  const left = text.slice(Math.max(0, start - 40), start)
  const right = text.slice(end, end + 40)
  const inRow = /(?<![\dA-Z])[\dA-F]{4} $/iu.test(left) || /^ [\dA-F]{4}(?![\dA-Z])/iu.test(right)
  return inRow && /(?<![\dA-Z])(?=[A-F]*\d)(?=\d*[A-F])[\dA-F]{4}(?![\dA-Z])/iu.test(`${left}#${right}`)
}

function detectBankCards(text: string, out: Candidate[]): void {
  const consider = (start: number, end: number, raw: string): void => {
    if (!boundaryOk(text, start, end) || isDecimal(text, start, end)) return
    const value = digitsOnly(raw)
    if (value.length < 13 || value.length > 19) return
    if (value.startsWith('8986')) return // ICCID (SIM card)
    if (!luhnValid(value)) return
    const confidence = bankConfidence(text, start, end, value)
    if (confidence !== undefined) out.push(builtin('BANK_CARD', start, end, confidence, value))
  }
  for (const m of text.matchAll(/\d{13,19}/gu)) consider(m.index, m.index + m[0].length, m[0])
  for (const m of text.matchAll(/(?<!\d)\d{4}([ -])\d{4}(?:\1\d{4}){1,2}(?:\1\d{1,3}(?!\d))?/gu)) {
    const end = m.index + m[0].length
    if (!inHexTable(text, m.index, end)) consider(m.index, end, m[0])
  }
}

/** Trailing ASCII letters that end the token, as in chat "电话15014294019hhh"; codes such as "13812345678ab3f" keep going. */
const TRAILING_WORD = /^[A-Za-z]{1,8}(?![A-Za-z0-9_])/u

/** A phone may be followed by a short letter-only word (chat filler); the start and a following digit stay strict. */
function phoneBoundaryOk(text: string, start: number, end: number): boolean {
  if (boundaryOk(text, start, end)) return true
  const glueBefore = ALNUM.test(text[start] ?? '') && start > 0 && ALNUM.test(text[start - 1] ?? '')
  return !glueBefore && TRAILING_WORD.test(text.slice(end))
}

/** The last part of a UUID may be eleven digits and a letter. */
const UUID_START = /[\da-f]{8}-(?:[\da-f]{4}-){3}$/iu

function detectPhones(text: string, out: Candidate[]): void {
  const tableColumn = tableColumns(text)
  const jsonColumn = jsonColumns(text)
  for (const m of text.matchAll(/(?:\(?(?:\+|00)86\)?[ -]?)?1[3-9]\d(?:[ -]?\d{4}){2}/gu)) {
    const start = m.index
    const end = start + m[0].length
    if (!phoneBoundaryOk(text, start, end) || isDecimal(text, start, end)) continue
    if (UUID_START.test(text.slice(Math.max(0, start - 24), start))) continue
    const value = digitsOnly(m[0]).slice(-11)
    const context = before(text, start)
    const nearest = nearestContext(context, PHONE_POSITIVE, PHONE_NEGATIVE)
    if (nearest === 'negative' && PHONE_IDENTIFIER.test(context)) continue
    if (/^\d+$/u.test(m[0])) {
      const column = jsonColumn(start) ?? tableColumn(start, end)
      if (column === 'amount' && !PHONE_POSITIVE.test(context)) continue
      if (column !== 'phone' && (amountBefore(text.slice(Math.max(0, start - AMOUNT_WINDOW), start)) || sizeInRow(text, start))) continue
    }
    let confidence: Confidence = 'medium'
    if (nearest === 'positive') confidence = 'high'
    else if (nearest === 'negative' || AMOUNT_AFTER.test(after(text, end))) confidence = 'low'
    out.push(builtin('PHONE', start, end, confidence, value))
  }
}

function detectLandlines(text: string, out: Candidate[]): void {
  for (const m of text.matchAll(/(?:\(0(?:10|2\d|[3-9]\d{2})\)|0(?:10|2\d|[3-9]\d{2}))([ -]?)[2-9]\d{6,7}(?:-\d{1,4})?/gu)) {
    const start = m.index
    const end = start + m[0].length
    if (!boundaryOk(text, start, end) || isDecimal(text, start, end)) continue
    const separated = m[1] !== '' || m[0].startsWith('(')
    let confidence: Confidence | undefined
    if (LANDLINE_POSITIVE.test(before(text, start))) confidence = 'high'
    else if (separated && !LANDLINE_NEGATIVE.test(before(text, start))) confidence = 'medium'
    // A bare 0-prefixed digit run without context is too often an order or serial number.
    if (confidence !== undefined) out.push(builtin('LANDLINE', start, end, confidence, digitsOnly(m[0])))
  }
}

function detectPatternRules(text: string, rules: readonly PatternRule[], out: Candidate[]): void {
  for (const rule of rules) {
    for (const m of text.matchAll(rule.pattern)) {
      if (m[0].length === 0) continue
      const start = m.index
      const end = start + m[0].length
      if (rule.boundary && !boundaryOk(text, start, end)) continue
      if (rule.keywords !== undefined && !rule.keywords.test(before(text, start))) continue
      const value = m[0].replace(/[\s-]/gu, '').toUpperCase()
      out.push({ type: rule.type, label: rule.label, start, end, confidence: rule.confidence, value, ...(rule.block === true ? { block: true } : {}) })
    }
  }
}

function detectUscc(text: string, out: Candidate[]): void {
  for (const m of text.matchAll(/[0-9A-HJ-NPQRTUWXY]{2}\d{6}[0-9A-HJ-NPQRTUWXY]{10}/giu)) {
    const start = m.index
    const end = start + 18
    const code = m[0].toUpperCase()
    if (!boundaryOk(text, start, end) || !isValidUscc(code)) continue
    if (/^\d+(?:E\d*|F)$/u.test(code) && /\d\.$/u.test(text.slice(Math.max(0, start - 2), start))) continue // `1.2345678901234567E-05`, `0.17437602599651067f`
    // An all-digit code is easily confused with long order numbers; require context.
    const confidence: Confidence = /^\d+$/u.test(code) && !USCC_POSITIVE.test(before(text, start)) ? 'low' : 'high'
    out.push(builtin('USCC', start, end, confidence, code))
  }
}

function detectEmails(text: string, out: Candidate[]): void {
  for (const m of text.matchAll(/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){0,8}\.[A-Za-z]{2,24}/gu)) {
    const start = m.index
    const end = start + m[0].length
    if (/@(?:openssh\.com|libssh\.org)$/iu.test(m[0])) continue // An SSH algorithm: `ssh-ed25519-cert-v01@openssh.com`.
    const prev = start > 0 ? text[start - 1] : undefined
    if (prev !== undefined && /[A-Za-z0-9._%+-]/u.test(prev)) continue
    // scp-style remotes such as `git@host:org/repo` or `user@host:/path` are addresses, not mailboxes.
    if (/^:[\w./~-]/u.test(text.slice(end, end + 2))) continue
    // File names such as `icon@2x.png`, Git remotes, and the account part of a URL (`https://user:pass@host`).
    if (/\.(?:png|jpe?g|gif|svg|webp|ico|patch|tgz|js|tsx?|json|ya?ml)$/iu.test(m[0]) || m[0].startsWith('git@')) continue
    if (/:\/\/[^\s/@?#]*$/u.test(text.slice(Math.max(0, start - 100), start))) continue
    out.push(builtin('EMAIL', start, end, 'high', m[0].toLowerCase()))
  }
}

const PLACEHOLDER_VALUE = /^(?:\*+|x+|\.{3,}|<[^>]*>|\$\{[^}]*\}?|\{\{.*(?:\}\})?|%[A-Z_]+%|your[_-].*|changeme|null|undefined|none|true|false|\[MASK_.*)$/iu

/** Whether a secret-shaped value is an obvious template placeholder rather than a credential. */
export function isPlaceholderValue(value: string): boolean {
  return PLACEHOLDER_VALUE.test(value)
}

/** Words with no digit, in any joining: `Secret`, `team-a/runtime-secrets`, `string|null`, `Café`, `Don't share it, please!`, `##ing`. */
const PLAIN_WORDS = /^(?:##|[-_*`("'“‘]{1,3})?\p{L}\p{M}*(?:[\p{L}\p{M}]|[-_./:|& ,;!?()"'’“”‘…*`]+(?=\p{L}))*[-_.,;:!?)"'’”…*` ]{0,5}$/u
/** A variable, and the start of a call, index or template: `config.getSecret(`, `args[0`, `name={`. */
const CODE = /^([A-Za-z_$][\w$]*(?:(?:\?\.|\.|::?|->)[A-Za-z_$][\w$]*)*)(!|>+|(?:\?\.|[=:])?[([{<].*)?$/su
/** Code that does not begin with a name: `(Type) x`, `{value}`, `$(cmd)`, `/(regex)/`, `!item.secret`, `@Value(`; and `••••1234`. */
const CODE_START = /^(?:[([{<:=•]|\/[(\\]|\$[({]|this\.|@[A-Za-z]+\(|[*+!.][A-Za-z.]+$)/u
const CONSTANT = /^[A-Z][A-Z0-9]*(?:_[A-Z][A-Z0-9]*)+$/u
/** A package version: `0.2.2-rc.5`, `^1.2.3`, and `1.2.3(react@19.0.0)` in a lock file. */
const VERSION = /^[\^~]?v?\d+\.\d+\.\d+(?:-(?:alpha|beta|canary|dev|next|pre|preview|rc|snapshot)\d*(?:[.-]\d+)*)?(?:\([@a-z].*)?$/isu
/** Algorithm and type names, versions, dates, length ranges and sizes: `AES256`, `Uint8Array`, `v1.2.3`, `8-16`, `256bit`, `3.5k`. */
const DESCRIPTION = /^(?:(?:(?:3?des|aes|sha|md|rsa|sm|hs|rs|es|bcrypt|pbkdf|ed|base|oauth|utf)[-_]?\d{1,4}(?:[-_][a-z\d]{1,6}){0,2}|hmac[-_]?sha[-_]?\d{1,3}|argon2(?:id?|d)?)(?:\(.*)?|(?:big)?(?:u?int|float)\d{1,3}(?:clamped)?(?:array)?|v?\d+(?:\.\d+){1,3}|\d{4}([-/])\d{1,2}\1\d{1,2}|\d{1,3}-\d{1,3}|\d{1,4}(?:\.\d{1,2})?(?:bit|k|ms|[smhd]))$/isu
/** Resource names with a small number: `my-secret-v2`, `k8s-secret-1`. */
const NUMBERED_NAME = /^(?:k8s|[a-z]+)(?:[-_][a-z]+)*[-_]v?\d{1,2}$/u
/** `args.password1`, `rc4_decrypt(key`, and a header parameter such as `resource_metadata=`. */
const NUMBERED_CODE = /^(?:(?:args|cfg|config|ctx|data|env|opts|options|params|props|req|request|self|settings|state|this)(?:\.[A-Za-z_]\w*)+|[a-z][a-z\d]*(?:_[a-z][a-z\d]*)+\(.*|[a-z]+(?:_[a-z]+)+=)$/su
const ALGORITHMS = /^(?:HMAC|SM\d|SHA-?\d*|AES\d*|RSA\d*|MD5|3?DES|ECC|ECDSA)(?:\/(?:HMAC|SM\d|SHA-?\d*|AES\d*|RSA\d*|MD5|3?DES|ECC|ECDSA))+$/iu
/** What follows `token:` or `apiKey:` in source code, themes and minified bundles. */
const CODE_FRAGMENTS: readonly RegExp[] = [
  // Annotations, CSS variables, editor scopes, colors and constants: `@rematch`, `--brand-primary`, `keyword.$0`, `#dcdccc`, `0x0002000`.
  /^@[A-Za-z_]+(?:[.$-]+[A-Za-z_]+)*$/u,
  /^--[a-z][a-z\d]*(?:-[a-z\d]+)+$/u,
  /^[a-z]+(?:\.(?:[a-z]+|\$S?\d))+$/u,
  /^(?:#(?:[\da-f]{3}|(?=(?:\d*[a-f]){3})[\da-f]{6})|0x[\da-f]{1,8})$/iu,
  // Expressions: `e.apiKey??void 0`, `n.token&&n.id`, `t=readEnv(`, `$self->{`, `++ref.current`, `+T(a.b)`, `~Swift::Copyable`.
  /^[A-Za-z_$][A-Za-z_$.?]*(?:(?:\?\?|&&|\|\||===)[A-Za-z_$(![{]|\?void$)/u,
  /^[A-Za-z_$]+=[A-Za-z_$][\w$.]*\(/u,
  /^\\?[$@]+(?:[A-Za-z_][\w:]*->|[A-Za-z_:]+=[A-Za-z$])/u,
  /^\+{1,2}[A-Za-z_$][A-Za-z_$.]*(?:[()]|$)/u,
  /^(?:[~&]|\\&)[A-Za-z_]\w*::/u,
  /^(?:!![a-z]+$|\.[a-z]+\(|#\{|\/\^)/u,
  // `Token (optional)`.
  /^[A-Za-z]+(?: \(?[A-Za-z]+\)?)+$/u,
]
const LOCATIONS: readonly RegExp[] = [
  /^(?:https?:)?\/\//u,
  // A slash command: `/weekly`.
  /^\/[a-z]{2,20}$/u,
  /^(?:\.{1,2}|~|[A-Za-z]:)[\\/]/u,
  // From the root only a well-known folder: a Base64 key may also start with `/`.
  /^\/(?:app|bin|data|dev|etc|home|mnt|opt|proc|root|run|srv|tmp|usr|var|Users|Volumes)\//u,
  // A host name followed by words: `csi.storage.k8s.io/provisioner-secret-name`.
  /^(?:[a-z0-9-]+\.)+[a-z]{2,}\/[A-Za-z_./-]+$/u,
]

function isCode(value: string): boolean {
  if (CODE_START.test(value)) return true
  const [, name, rest] = CODE.exec(value) ?? []
  if (name === undefined) return false
  const dotted = /[.:>]/u.test(name)
  if (rest !== undefined && rest !== '!') return dotted || !/\d/u.test(name)
  // Passwords mix letters and digits and may end in `!`, so a name with digits must be a constant such as `S3_SECRET`.
  return (rest === undefined || dotted) && name.split(/[^\w$]+/u).every((part) => !/\d/u.test(part) || CONSTANT.test(part))
}

/** A long run of letters with capitals all over is a generated token; names have a capital only where a word starts: `XMLHTTPRequestURL`. */
const isRandomLetters = (value: string): boolean =>
  /^[A-Za-z]{16,}$/u.test(value) && /[a-z]/u.test(value) && value.replace(/[a-z]/gu, '').length * 3 > value.length
  && (value.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+/gu)?.length ?? 0) * 3 > value.length

/** Whether the text after a credential label is wording, a description, code or an address. Credentials never contain Chinese. */
export function isOrdinaryText(raw: string): boolean {
  const value = raw.trim()
  if (isRandomLetters(value)) return false
  return CJK.test(value) || PLAIN_WORDS.test(value) || DESCRIPTION.test(value) || VERSION.test(value) || NUMBERED_NAME.test(value) || NUMBERED_CODE.test(value) || isCode(value) || ALGORITHMS.test(value) || LOCATIONS.some((pattern) => pattern.test(value)) || CODE_FRAGMENTS.some((pattern) => pattern.test(value))
}

/** Credential words that may carry prefixes such as `db_`, `root-` or `PROD_DB_`. */
const SECRET_WORDS = String.raw`(?:[A-Za-z0-9]{1,20}[_-]){0,4}(?:password|passwd|pwd|passcode|secret|api[_-]?key|access[_-]?key|secret[_-]?key|private[_-]?key|client[_-]?secret)`
/** `token` only bare or with a credential prefix, so `max_token=4096` or `next_token` stay out. */
const TOKEN_WORDS = String.raw`(?:(?:access|refresh|auth|id|bearer|api|session)[_-]?)?token`

const AUTH_SEPARATOR = String.raw`[\s:=是为等]{0,${BEFORE_WINDOW}}`
const ENGLISH_LABEL_START = '(?<![A-Za-z0-9])'
const CARD_MONTH = '(?:0[1-9]|1[0-2])'
const CARD_EXPIRY = String.raw`${CARD_MONTH}/(?:\d{4}|\d{2})|${CARD_MONTH}-\d{2}|\d{4}[/-]${CARD_MONTH}|\d{2}(?:\d{2})?年${CARD_MONTH}月`
const CARD_EXPIRY_CONTEXT = /卡|银联|\b(?:card|visa|mastercard)\b/iu
const CVV_EXPIRY_CONTEXT = new RegExp(
  String.raw`(?:${ENGLISH_LABEL_START}CVV2?|安全码)(?:[ \t:=是为等]{0,${BEFORE_WINDOW}}\d{3})?[ \t:,，、]{0,${BEFORE_WINDOW}}$`,
  'iu',
)
// Keep enough text for the label, its separator and code, and the separator before the expiry label.
const CVV_EXPIRY_WINDOW = 2 * BEFORE_WINDOW + 8
const AUTH_RULES = [
  ['CARD_AUTH', String.raw`(?:${ENGLISH_LABEL_START}(?:CVV2?|CVC2?)|安全码|卡背后三位|背面三位)${AUTH_SEPARATOR}(\d{3})`],
  ['CARD_AUTH', String.raw`${ENGLISH_LABEL_START}CID${AUTH_SEPARATOR}(\d{4})`, true],
  ['CARD_AUTH', String.raw`(?:有效期|到期日|过期日|${ENGLISH_LABEL_START}(?:expiry|exp))${AUTH_SEPARATOR}(${CARD_EXPIRY})(?![/-]\d)`, true],
  ['OTP', String.raw`(?:验证码|动态码|短信码|校验码|动态口令|一次性密码|${ENGLISH_LABEL_START}(?:OTP|verification\s{1,3}code))${AUTH_SEPARATOR}(\d{4,8})(?!\s{0,3}(?:条|次(?![日数周月])|个|位|元|(?:年|秒|分钟|天)(?!内|后|之内)))`],
] as const
const AUTH_PATTERNS = AUTH_RULES.map(([type, source, requiresCardContext]) =>
  [type, new RegExp(`${source}(?![A-Za-z0-9])`, 'dgiu'), requiresCardContext] as const)

function detectAuthCodes(text: string, out: Candidate[], otpOnly = false): void {
  for (const [type, pattern, requiresCardContext] of AUTH_PATTERNS) {
    if (otpOnly && type !== 'OTP') continue
    for (const match of text.matchAll(pattern)) {
      const span = match.indices?.[1]
      if (span === undefined) continue
      const [start, end] = span
      if (requiresCardContext && !CARD_EXPIRY_CONTEXT.test(before(text, match.index))) {
        const context = text.slice(Math.max(0, match.index - CVV_EXPIRY_WINDOW), match.index)
        if (!CVV_EXPIRY_CONTEXT.test(context) || /[\r\n\u2028\u2029]/u.test(text.slice(match.index, start))) continue
      }
      if (boundaryOk(text, start, end)) out.push(builtin(type, start, end, 'high', text.slice(start, end)))
    }
  }
}

function detectHanNumbers(text: string, out: Candidate[]): void {
  if (!hasHanDigit(text)) return
  for (const { start, end, formatted, compact } of hanNumberRuns(text)) {
    // Include the longest OTP label and its allowed separator, plus the normal
    // context and boundary windows used by the other detectors.
    const windowStart = Math.max(0, start - (BEFORE_WINDOW + 24))
    const prefix = text.slice(windowStart, start)
    const suffix = text.slice(end, end + AFTER_WINDOW + 1)
    const results: Candidate[] = []
    for (const number of formatted === compact ? [compact] : [formatted, compact]) {
      const input = prefix + number + suffix
      if (compact.length <= 8) detectAuthCodes(input, results, true)
      if (compact.length === 15 || compact.length === 18) detectIdCards(input, results)
      if (compact.length >= 13) detectBankCards(input, results)
      if (compact.length >= 11) detectPhones(input, results)
      if (compact.length >= 7) detectLandlines(input, results)
      const numberEnd = prefix.length + number.length
      let matched = false
      for (const candidate of results) {
        // Require the whole run. A shorter match could be an OTP prefix or
        // one group of a longer number. Formats may also span a prefix like +86.
        if (candidate.start > prefix.length || candidate.end < numberEnd) continue
        out.push({
          ...candidate,
          start: windowStart + candidate.start,
          end: end + candidate.end - numberEnd,
        })
        matched = true
      }
      // Recognize existing grouping before trying the compact spelling, so a
      // formatted landline retains its extension and confidence.
      if (matched) break
      results.length = 0
    }
  }
}

function detectSecrets(text: string, out: Candidate[]): void {
  const otpEnds = new Map(out.filter((candidate) => candidate.type === 'OTP').map(({ start, end }) => [start, end]))
  const push = (start: number, end: number, confidence: Confidence = 'high'): void => {
    if (end > start) out.push(builtin('SECRET', start, end, confidence, text.slice(start, end)))
  }
  for (const m of text.matchAll(/-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----[\s\S]{1,20000}?-----END [A-Z ]{0,30}PRIVATE KEY-----/gu)) {
    push(m.index, m.index + m[0].length)
  }
  const tokenPattern = /(?:sk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,200}|AKIA[0-9A-Z]{16}|LTAI[A-Za-z0-9]{12,30}|gh[pousr]_[A-Za-z0-9]{30,255}|github_pat_[A-Za-z0-9_]{22,255}|xox[abprs]-[A-Za-z0-9-]{10,200}|AIza[0-9A-Za-z_-]{35})/gu
  for (const m of text.matchAll(tokenPattern)) {
    const prev = m.index > 0 ? text[m.index - 1] : undefined
    if (prev !== undefined && /[A-Za-z0-9_-]/u.test(prev)) continue
    // An SSH algorithm or a CSS class: `sk-ssh-ed25519-cert-v01`, `sk-settings-loading-line`.
    if (/^sk-(?:(?:ssh|ecdsa)-|[a-z]+[-_][a-z_-]+$)/u.test(m[0])) continue
    push(m.index, m.index + m[0].length)
  }
  // `Authorization: Bearer <opaque token>` and similar schemes.
  for (const m of text.matchAll(/(?<![A-Za-z0-9])(?:Bearer|Basic|Token)[ \t]+([A-Za-z0-9._~+/=-]{16,4096})/dgiu)) {
    const span = m.indices?.[1]
    const value = (m[1] ?? '').replace(/(?<!\.)\.+$/u, '')
    if (span !== undefined && /[A-Za-z0-9]/u.test(value) && !isPlaceholderValue(value) && !isOrdinaryText(value)) push(span[0], span[0] + value.length)
  }
  // key = value; a quoted value is taken whole, since it may contain spaces.
  const keyValue = new RegExp(
    String.raw`(?<![A-Za-z0-9_])(?:${SECRET_WORDS}|${TOKEN_WORDS})["']?\s{0,3}[:=]\s{0,3}`,
    'dgiu',
  )
  for (const m of text.matchAll(keyValue)) {
    const value = credentialValue(text, m.index + m[0].length)
    if (value === undefined || value.text.length < 4 || !/[A-Za-z0-9]/u.test(value.text)) continue
    if (isPlaceholderValue(value.text) || isOrdinaryText(value.text)) continue
    // `token: 4096` is a count; `access_token` is not.
    if (/^\d+$/u.test(value.text) && /^token\b/iu.test(m[0])) continue
    push(value.start, value.end)
  }
  // Chinese labels: "密码是 X", "密码：X", "初始密码已重置为 X", "支付密码 258369".
  for (const m of text.matchAll(CHINESE_CREDENTIAL_LABEL)) {
    const label = m[1] ?? ''
    const separator = m[2] ?? ''
    const value = credentialValue(text, m.index + m[0].length)
    if (value === undefined) continue
    // The generic 密码/口令 rule also sees numeric 一次性密码/动态口令 values.
    const otpEnd = otpEnds.get(value.start)
    if (otpEnd !== undefined && /^[!?]*$/u.test(text.slice(otpEnd, value.end))) continue
    const v = value.text
    // A credential value contains letters or digits; "密码：已重置" or "密码：详见附件" is a description.
    if (!/[A-Za-z0-9]/u.test(v) || isPlaceholderValue(v) || isOrdinaryText(v)) continue
    if (/^(?:id|name)\s?[:=]/iu.test(v)) continue // `密钥 ID：AKID-prod-1` names the key.
    if (separator === '') {
      // A bare label can introduce an algorithm name or ordinary prose.
      if (v.length < 8 || !/[a-z]/u.test(v) || !/\d/u.test(v) || !/[A-Z\p{P}\p{S}]/u.test(v)) continue
      if (/^(?:aes|des|sha|md5|rsa|sm2|sm3|sm4|hmac|bcrypt|pbkdf2|argon2)/iu.test(v)) continue
    } else if (/^\s+$/u.test(separator)) {
      // Separated only by a space: letters and digits, or a 6-digit PIN after a PIN label.
      const pin = PIN_LABEL.test(label) && /^\d{6}$/u.test(v)
      if (!pin && !(/[A-Za-z]/u.test(v) && /\d/u.test(v) && v.length >= 6)) continue
    } else if (v.length < 4) {
      continue
    }
    push(value.start, value.end)
  }
}

const CHINESE_CREDENTIAL_LABEL = /(支付密码|交易密码|取款密码|查询密码|银行卡密码|登录密码|密码|口令|密钥|私钥)(\s{0,3}(?:已经?|被)?(?:是|为|设为|改为|设置为|重置为|修改为|更新为|变更为)\s{0,3}|\s{0,3}[:=：]\s{0,3}|\s{1,3})?/gu
const PIN_LABEL = /支付密码|交易密码|取款密码|查询密码|银行卡密码/u
const OPEN_QUOTE = /["'“‘]/u
const CJK = /\p{Script=Han}/u

/** `password:` at the end of a numbered line: the value on the next line comes after the next number. */
function skipLineNumber(text: string, pos: number): number {
  const [prefix = '', next] = /^(\d{1,7})(?:\t|→|[:|] )[ \t]{0,3}/u.exec(text.slice(pos, pos + 12)) ?? []
  if (next === undefined) return pos
  const lineEnd = text.lastIndexOf('\n', pos)
  const line = text.slice(Math.max(text.lastIndexOf('\n', lineEnd - 1) + 1, lineEnd - 300), lineEnd)
  return Number(/^\s*(\d{1,7})(?:\t|→|[:|] )/u.exec(line)?.[1]) + 1 === Number(next) ? pos + prefix.length : pos
}

/**
 * The credential value starting at `from`: a quoted string taken whole, or a token up to whitespace
 * or punctuation. Chinese text after it is the rest of the sentence ("Ab12后登录…" → "Ab12").
 */
function credentialValue(text: string, from: number): { start: number; end: number; text: string } | undefined {
  const pos = skipLineNumber(text, from)
  // `secret:` over a nested key: `oauth2Client: x`.
  if (/\n[ \t]*(?:\d+(?:\t|→|[:|] )\s*)?$/u.test(text.slice(Math.max(0, pos - 60), pos)) && /^[A-Za-z_][\w.-]{0,80}:(?:\s|$)/u.test(text.slice(pos, pos + 84))) return undefined
  const open = text[pos] ?? ''
  if (OPEN_QUOTE.test(open)) {
    const rest = text.slice(pos + 1, pos + 258)
    const close = rest.search(open === '"' || open === '“' ? /["”\n]/u : /['’\n]/u)
    const value = rest.slice(0, Math.max(0, close))
    // `"共享密钥" and …`, `"password=" + x`: this quote closes the label, so what follows is the rest of the sentence.
    if (value === '' || /^(?:["'”’]|[;,.?!)]\s)/u.test(value) || /^\s(?![A-Za-z\d]\S*$)/u.test(value)) return undefined
    return { start: pos + 1, end: pos + 1 + close, text: value }
  }
  const raw = text.slice(pos, pos + 256).match(/^[^\s，。；;,、"'“”‘’`)}\]　-〿！-／：-＠]{1,256}/u)?.[0]
  if (raw === undefined) return undefined
  const firstCjk = raw.search(CJK)
  let token = firstCjk > 0 ? raw.slice(0, firstCjk) : raw
  // Trailing sentence punctuation is not part of the value; ASCII ! and ? often are ("P_n*g3oEngh!").
  // Neither is a line break written as `\n` in escaped text.
  token = token.replace(/(?:\\[nrt])+$/u, '').replace(/[.,;:)\]}]+$/u, '')
  if (token.length === 0) return undefined
  return { start: pos, end: pos + token.length, text: token }
}

/** Lower-case ASCII only: full Unicode lower-casing can change string length and shift offsets. */
const asciiLower = (value: string): string => value.replace(/[A-Z]/gu, (c) => c.toLowerCase())

function detectDictionary(text: string, dictionary: readonly DictionaryTerm[], out: Candidate[]): void {
  const lower = asciiLower(text)
  for (const { term, label } of dictionary) {
    const needle = asciiLower(normalize(term).text)
    if (needle.length < 2) continue
    const ascii = /^[\x20-\x7e]+$/u.test(term)
    let from = 0
    for (;;) {
      const start = lower.indexOf(needle, from)
      if (start < 0) break
      const end = start + needle.length
      from = end
      if (ascii && !boundaryOk(text, start, end)) continue
      out.push({ type: 'DICT', label, start, end, confidence: 'high', value: needle })
    }
  }
}

/** Never-send entities (custom rules marked block, credentials unless switched off) win any overlap. */
const neverSend = (c: Candidate, exempt: DetectOptions['exempt']): boolean => c.block === true || (c.type === 'SECRET' && exempt?.has('SECRET') !== true)

/** Resolve overlaps: never-send first, then higher confidence, longer span, type priority, earlier start. */
function resolveOverlaps(candidates: Candidate[], exempt?: DetectOptions['exempt']): Candidate[] {
  const ranked = [...candidates].sort((a, b) =>
    Number(neverSend(b, exempt)) - Number(neverSend(a, exempt))
    || CONFIDENCE_RANK[b.confidence] - CONFIDENCE_RANK[a.confidence]
    || (b.end - b.start) - (a.end - a.start)
    || TYPE_PRIORITY[a.type] - TYPE_PRIORITY[b.type]
    || a.start - b.start)
  // Accepted spans never overlap, so kept sorted by start they are also sorted by end:
  // only the neighbours of the insertion point can collide.
  const accepted: Candidate[] = []
  for (const candidate of ranked) {
    let lo = 0
    let hi = accepted.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if ((accepted[mid] as Candidate).start < candidate.start) lo = mid + 1
      else hi = mid
    }
    const prev = accepted[lo - 1]
    const next = accepted[lo]
    if (prev !== undefined && prev.end > candidate.start) continue
    if (next !== undefined && next.start < candidate.end) continue
    accepted.splice(lo, 0, candidate)
  }
  return accepted
}

const EXISTING_PLACEHOLDER = /\[MASK_[^\]\s]{1,40}_\d{1,9}\]/gu

/** Drop candidates lying inside placeholders already in the text, so masking is idempotent. */
function outsidePlaceholders(text: string, candidates: Candidate[]): Candidate[] {
  if (!text.includes('[MASK_')) return candidates
  const spans = [...text.matchAll(EXISTING_PLACEHOLDER)].map((m) => [m.index, m.index + m[0].length] as const)
  if (spans.length === 0) return candidates
  return candidates.filter((c) => !spans.some(([s, e]) => s <= c.start && c.end <= e))
}

/** The protected spans are sorted and do not overlap. */
function overlapsSorted(span: Pick<Entity, 'start' | 'end'>, others: readonly Pick<Entity, 'start' | 'end'>[]): boolean {
  let lo = 0
  let hi = others.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (others[mid]!.end <= span.start) lo = mid + 1
    else hi = mid
  }
  return lo < others.length && others[lo]!.start < span.end
}

const NER_NAME = /^\p{Script=Han}(?:[·•‧・]?\p{Script=Han})+$/u

// Common words misclassified as names by the model in the December 14 tests.
export const DEFAULT_NER_IGNORE_WORDS: ReadonlySet<string> = new Set([
  '钟点', '毛利', '宝宝', '宝贝', '万一', '柯基', '台胞', '侨胞', '同胞', '红冲', '装维',
])

function mergeNames(text: string, rules: Entity[], ner: DetectOptions['ner']): Entity[] {
  const spans = ner?.get(text)
  if (ner === undefined || spans === undefined || spans.length === 0) return rules
  const placeholders = [...text.matchAll(EXISTING_PLACEHOLDER)].map((match) => ({ start: match.index, end: match.index + match[0].length }))
  const names = resolveOverlaps(spans.flatMap((span) => {
    const { start, end, score } = span
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > text.length || start >= end || !Number.isFinite(score)) return []
    if (overlapsSorted(span, rules) || overlapsSorted(span, placeholders)) return []
    const value = text.slice(start, end)
    if ((ner.ignoreWords ?? DEFAULT_NER_IGNORE_WORDS).has(value)) return []
    if (!NER_NAME.test(value) || [...value].length > 20) return []
    return [builtin('NAME', start, end, score >= ner.threshold ? 'high' : 'low', value)]
  }))
  return [...rules, ...names].sort((a, b) => a.start - b.start)
}

/**
 * Detect sensitive entities in `text`.
 * @returns non-overlapping entities with offsets into the ORIGINAL text, sorted by start.
 * @throws RangeError when the input is too large to scan within budget.
 */
export function detect(text: string, options: DetectOptions = {}): Entity[] {
  if (text.length > MAX_SCAN_CHARS) throw new RangeError('pii-guard: input exceeds scan limit')
  const started = performance.now()
  const { text: normalized, map, mapEnd } = normalize(text)
  const candidates: Candidate[] = []
  const steps: ((t: string, out: Candidate[]) => void)[] = [
    detectAuthCodes,
    detectHanNumbers,
    detectSecrets,
    detectIdCards,
    detectUscc,
    detectBankCards,
    detectPhones,
    detectLandlines,
    detectEmails,
    (t, out) => detectPatternRules(t, BUILTIN_RULES, out),
  ]
  if (options.customRules !== undefined && options.customRules.length > 0) {
    const rules = options.customRules
    steps.push((t, out) => detectPatternRules(t, rules, out))
  }
  if (options.dictionary !== undefined && options.dictionary.length > 0) {
    const dictionary = options.dictionary
    steps.push((t, out) => detectDictionary(t, dictionary, out))
  }
  for (const step of steps) {
    step(normalized, candidates)
    if (performance.now() - started > SCAN_BUDGET_MS) throw new RangeError('pii-guard: scan exceeded time budget')
  }
  const resolved = resolveOverlaps(outsidePlaceholders(normalized, candidates.filter((c) => c.end > c.start)), options.exempt)
  if (performance.now() - started > SCAN_BUDGET_MS) throw new RangeError('pii-guard: scan exceeded time budget')
  // Dropped only after overlaps are settled, so an exempt ID number does not come back as a bank card.
  const entities = resolved.filter((c) => !isExempt(c, options.exempt)).map((c) => ({
    ...c,
    start: map[c.start] ?? c.start,
    end: mapEnd[c.end - 1] ?? c.end,
  }))
  return mergeNames(text, entities, options.ner)
}
