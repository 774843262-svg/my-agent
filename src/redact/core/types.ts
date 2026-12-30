/** Built-in sensitive entity types. Dictionary hits carry their own label. */
export type BuiltinEntityType =
  | 'ID_CARD' | 'BANK_CARD' | 'FUND_ACCOUNT' | 'PHONE' | 'USCC' | 'EMAIL' | 'SECRET'
  | 'LANDLINE' | 'PASSPORT' | 'TRAVEL_PERMIT' | 'NAME' | 'CARD_AUTH' | 'OTP'

export type Confidence = 'high' | 'medium' | 'low'

export interface Entity {
  /** Built-in type, `DICT` for an enterprise dictionary term, `CUSTOM` for a configured regex rule. */
  readonly type: BuiltinEntityType | 'DICT' | 'CUSTOM'
  /** Placeholder label, e.g. `身份证`; dictionary terms use their configured label. */
  readonly label: string
  /** UTF-16 offsets into the scanned text, `[start, end)`. */
  readonly start: number
  readonly end: number
  readonly confidence: Confidence
  /** Normalized value used only as an in-memory key for numbering; never logged. */
  readonly value: string
  /** Treated like a credential: never sent (configured custom rules only). */
  readonly block?: boolean
}

export const ENTITY_LEVELS: Readonly<Record<Entity['type'], 'C2' | 'C3'>> = {
  ID_CARD: 'C2',
  BANK_CARD: 'C2',
  FUND_ACCOUNT: 'C2',
  PHONE: 'C2',
  USCC: 'C2',
  EMAIL: 'C2',
  SECRET: 'C3',
  LANDLINE: 'C2',
  PASSPORT: 'C2',
  TRAVEL_PERMIT: 'C2',
  NAME: 'C2',
  CARD_AUTH: 'C3',
  OTP: 'C2',
  DICT: 'C2',
  CUSTOM: 'C2',
}

/** Categories a user may leave unmasked; `CUSTOM` covers enterprise dictionary terms and rules. Names have their own switch. */
export const EXEMPTABLE_TYPES = [
  'ID_CARD', 'PASSPORT', 'TRAVEL_PERMIT', 'USCC', 'BANK_CARD', 'FUND_ACCOUNT', 'CARD_AUTH',
  'PHONE', 'LANDLINE', 'EMAIL', 'SECRET', 'OTP', 'CUSTOM',
] as const
export type ExemptableType = typeof EXEMPTABLE_TYPES[number]

/** Enterprise rules marked `block` cannot be exempted. */
export function isExempt(entity: Pick<Entity, 'type' | 'block'>, exempt: ReadonlySet<ExemptableType> | undefined): boolean {
  if (exempt === undefined || entity.block === true || entity.type === 'NAME') return false
  return exempt.has(entity.type === 'DICT' ? 'CUSTOM' : entity.type)
}

export interface DictionaryTerm {
  readonly term: string
  readonly label: string
}

export const TYPE_LABELS: Readonly<Record<BuiltinEntityType, string>> = {
  ID_CARD: '身份证',
  BANK_CARD: '银行卡',
  FUND_ACCOUNT: '资金账号',
  PHONE: '手机号',
  USCC: '信用代码',
  EMAIL: '邮箱',
  SECRET: '密钥',
  LANDLINE: '固话',
  PASSPORT: '护照',
  TRAVEL_PERMIT: '通行证',
  NAME: '姓名',
  CARD_AUTH: '卡验证码',
  OTP: '验证码',
}

/** Stable built-in code, or the configured label for enterprise rules. */
export function statsEntityType(entity: Pick<Entity, 'type' | 'label'>): string {
  return entity.type === 'DICT' || entity.type === 'CUSTOM' ? entity.label : entity.type
}

/** A configured enterprise regex rule, e.g. contract or securities account numbers. */
export interface CustomRuleConfig {
  readonly id: string
  /** Placeholder label, e.g. `合同编号`. */
  readonly label: string
  /** JavaScript regex source; compiled with the `u` flag. Checked for catastrophic backtracking at load. */
  readonly pattern: string
  readonly ignoreCase?: boolean
  /** When set, a match counts only if one of these words occurs shortly before it. */
  readonly keywords?: readonly string[]
  readonly confidence?: Confidence
  /** Treat matches like credentials: never sent anywhere. */
  readonly block?: boolean
}

/** Where scanned content is about to be sent. */
export type Destination = 'model-input' | 'model-history' | 'trusted-tool' | 'external-tool'

export type Action = 'mask' | 'keep' | 'block'

/** Raised when policy blocks an outbound payload. The message never contains the original text. */
export class PiiBlockedError extends Error {
  readonly code = 'PII_BLOCKED'
  constructor(message: string) {
    super(message)
    this.name = 'PiiPolicyError'
  }
}
