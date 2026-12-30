import { TYPE_LABELS, type Confidence, type CustomRuleConfig, type Entity } from './types.ts'

/**
 * A regex rule expressed as data: pattern, optional required context words,
 * confidence and whether matches are never sent. Checksum-based types (ID card,
 * bank card, USCC) and context-scored types stay as code in `detect.ts`.
 */
export interface PatternRule {
  readonly id: string
  readonly type: Entity['type']
  readonly label: string
  /** Global + unicode regex. */
  readonly pattern: RegExp
  /** When set, the match counts only if this matches the text just before it. */
  readonly keywords?: RegExp
  readonly confidence: Confidence
  readonly block?: boolean
  /** Reject matches glued to a letter or digit on either side. */
  readonly boundary: boolean
}

/** Built-in data rules. Formats this generic need their context word, or they would hit order numbers. */
export const BUILTIN_RULES: readonly PatternRule[] = [
  {
    id: 'cn.fund-account',
    type: 'FUND_ACCOUNT',
    label: TYPE_LABELS.FUND_ACCOUNT,
    pattern: /\d{8,12}/gu,
    keywords: /资金账[号户][ \t:是为]{0,6}$/u,
    confidence: 'high',
    boundary: true,
  },
  {
    id: 'cn.passport',
    type: 'PASSPORT',
    label: TYPE_LABELS.PASSPORT,
    pattern: /[EeGg]\d{8}|[Ee][A-Za-z]\d{7}|[DdPpSs]\d{7}/gu,
    keywords: /护照|passport|出入境|证件号码?/iu,
    confidence: 'high',
    boundary: true,
  },
  {
    id: 'cn.hk-macao-permit',
    type: 'TRAVEL_PERMIT',
    label: TYPE_LABELS.TRAVEL_PERMIT,
    pattern: /[CcHhMm]\d{8,10}|[Cc][A-Za-z]\d{7}/gu,
    keywords: /通行证|回乡证|港澳/u,
    confidence: 'high',
    boundary: true,
  },
  {
    id: 'cn.taiwan-permit',
    type: 'TRAVEL_PERMIT',
    label: TYPE_LABELS.TRAVEL_PERMIT,
    pattern: /\d{8}|[A-Za-z]\d{9}/gu,
    keywords: /台胞证|台湾居民|台湾通行证|赴台/u,
    confidence: 'high',
    boundary: true,
  },
  {
    id: 'jwt',
    type: 'SECRET',
    label: TYPE_LABELS.SECRET,
    pattern: /eyJ[A-Za-z0-9_-]{10,2000}\.eyJ[A-Za-z0-9_-]{10,8000}\.[A-Za-z0-9_-]{10,2000}/gu,
    confidence: 'high',
    boundary: true,
  },
]

export const MAX_CUSTOM_RULES = 50
const MAX_PATTERN_LENGTH = 300
const MAX_REPEAT = 100
/** Time a rule may spend on one probe before it is rejected as backtracking-prone. */
const PROBE_BUDGET_MS = 50
/** Probes grow, so a slow pattern is caught on a short input before a long one could stall the host. */
const PROBE_SIZES = [200, 2_000, 20_000]
const probesOf = (n: number): string[] => ['a'.repeat(n), '1'.repeat(n), `${'a1-_. '.repeat(n / 5)}!`, `${'x'.repeat(n / 2)}@${'y'.repeat(n / 2)}`]

const BACKREFERENCE = /\\[1-9]|\\k</u
/** Remove escapes and character classes so the checks below see only structure. */
const structureOf = (source: string): string => source.replace(/\\./gu, 'e').replace(/\[(?:[^\]\\]|\\.)*\]/gu, 'c')
/** `*`, `+` or `{n,}`: repetition without an upper bound. */
const UNBOUNDED = /[*+]|\{\d+,\}/u
/** A repeated group that itself repeats or alternates, e.g. `(a{1,9}){1,9}` or `(a|ab){1,9}`. */
const NESTED_REPEAT = /\([^()]*(?:\}|\|)[^()]*\)\{/u

function keywordsPattern(words: readonly string[]): RegExp {
  const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'))
  return new RegExp(escaped.join('|'), 'iu')
}

/**
 * Validate and compile configured rules. Throws on the first bad rule, naming
 * its id but never its pattern's matches.
 */
export function compileCustomRules(configs: readonly CustomRuleConfig[] | undefined): PatternRule[] {
  if (configs === undefined) return []
  if (!Array.isArray(configs)) throw new TypeError('pii-guard: customRules must be a list')
  if (configs.length > MAX_CUSTOM_RULES) throw new TypeError(`pii-guard: at most ${MAX_CUSTOM_RULES} customRules`)
  const ids = new Set<string>()
  return configs.map((config) => {
    const id = typeof config?.id === 'string' && config.id.length > 0 ? config.id : '(missing id)'
    const fail = (reason: string): never => {
      throw new TypeError(`pii-guard: customRules "${id}": ${reason}`)
    }
    if (id === '(missing id)') fail('id is required')
    if (ids.has(id)) fail('duplicate id')
    ids.add(id)
    if (typeof config.label !== 'string' || !/^[^\s\]_]{1,20}$/u.test(config.label)) fail('label must be 1-20 chars without spaces, "_" or "]"')
    if (typeof config.pattern !== 'string' || config.pattern.length === 0 || config.pattern.length > MAX_PATTERN_LENGTH) {
      fail(`pattern must be 1-${MAX_PATTERN_LENGTH} chars`)
    }
    if (BACKREFERENCE.test(config.pattern)) fail('back-references are not allowed')
    const structure = structureOf(config.pattern)
    if (UNBOUNDED.test(structure)) fail('use bounded repetition such as {1,20} instead of *, + or {n,}')
    for (const m of structure.matchAll(/\{\d+(?:,(\d+))?\}/gu)) {
      if (Number(m[1] ?? m[0].slice(1, -1)) > MAX_REPEAT) fail(`repetition bounds must not exceed ${MAX_REPEAT}`)
    }
    if (NESTED_REPEAT.test(structure)) fail('repeated groups containing repetition or alternation are not allowed')
    let pattern: RegExp
    try {
      pattern = new RegExp(config.pattern, config.ignoreCase === true ? 'giu' : 'gu')
    } catch {
      return fail('pattern does not compile')
    }
    if (new RegExp(pattern.source, pattern.flags.replace('g', '')).test('')) fail('pattern matches the empty string')
    for (const size of PROBE_SIZES) {
      for (const probe of probesOf(size)) {
        const started = performance.now()
        for (const _ of probe.matchAll(pattern)) { /* drain */ }
        if (performance.now() - started > PROBE_BUDGET_MS) fail('pattern is too slow on long input')
      }
    }
    const keywords = config.keywords
    if (keywords !== undefined && (!Array.isArray(keywords) || keywords.length === 0 || keywords.some((k) => typeof k !== 'string' || k.length === 0))) {
      fail('keywords must be a non-empty list of words')
    }
    const confidence = config.confidence ?? 'high'
    if (confidence !== 'high' && confidence !== 'medium' && confidence !== 'low') fail('confidence must be high, medium or low')
    return {
      id,
      type: 'CUSTOM' as const,
      label: config.label,
      pattern,
      ...(keywords === undefined ? {} : { keywords: keywordsPattern(keywords) }),
      confidence,
      ...(config.block === true ? { block: true } : {}),
      boundary: true,
    }
  })
}
