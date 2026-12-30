/** Province-level region codes (first two digits) used by GB 11643 and GB 32100, plus 81/82/83 for HK/Macao/Taiwan residence permits. */
const REGION_PREFIXES = new Set([
  '11', '12', '13', '14', '15',
  '21', '22', '23',
  '31', '32', '33', '34', '35', '36', '37',
  '41', '42', '43', '44', '45', '46',
  '50', '51', '52', '53', '54',
  '61', '62', '63', '64', '65',
  '71', '81', '82', '83',
])

function isValidRegion(code: string): boolean {
  return REGION_PREFIXES.has(code.slice(0, 2))
}

/** Whether the eight digits `yyyymmdd` are a real calendar date between 1900-01-01 and today. */
export function isValidBirthDate(yyyymmdd: string, now: Date = new Date()): boolean {
  if (!/^\d{8}$/u.test(yyyymmdd)) return false
  const year = Number(yyyymmdd.slice(0, 4))
  const month = Number(yyyymmdd.slice(4, 6))
  const day = Number(yyyymmdd.slice(6, 8))
  if (year < 1900 || month < 1 || month > 12 || day < 1) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return false
  return date.getTime() <= now.getTime()
}

const ID_WEIGHTS = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2]
const ID_CHECK_CHARS = '10X98765432'

/** GB 11643 check character for the first 17 digits. */
export function idCardCheckChar(first17: string): string {
  let sum = 0
  for (let i = 0; i < 17; i++) sum += Number(first17[i]) * (ID_WEIGHTS[i] ?? 0)
  return ID_CHECK_CHARS[sum % 11] ?? ''
}

/** 18-digit resident ID: region, birth date and GB 11643 check character. */
export function isValidIdCard18(id: string, now?: Date): boolean {
  if (!/^\d{17}[\dX]$/u.test(id)) return false
  if (!isValidRegion(id)) return false
  if (!isValidBirthDate(id.slice(6, 14), now)) return false
  return idCardCheckChar(id.slice(0, 17)) === id[17]
}

/** Legacy 15-digit ID: region and 19yy birth date (no check digit exists). */
export function isPlausibleIdCard15(id: string): boolean {
  return /^\d{15}$/u.test(id) && isValidRegion(id) && isValidBirthDate(`19${id.slice(6, 12)}`)
}

/** Luhn (mod 10) check used by bank card numbers. */
export function luhnValid(digits: string): boolean {
  if (!/^\d+$/u.test(digits)) return false
  let sum = 0
  let double = false
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i])
    if (double) {
      n *= 2
      if (n > 9) n -= 9
    }
    sum += n
    double = !double
  }
  return sum % 10 === 0
}

/** GB 32100 character set: digits and upper-case letters except I, O, S, V, Z. */
const USCC_CHARS = '0123456789ABCDEFGHJKLMNPQRTUWXY'
const USCC_WEIGHTS = [1, 3, 9, 27, 19, 26, 16, 17, 20, 29, 25, 13, 8, 24, 10, 30, 28]

/** GB 32100 check character for the first 17 characters, or undefined for invalid input. */
export function usccCheckChar(first17: string): string | undefined {
  let sum = 0
  for (let i = 0; i < 17; i++) {
    const value = USCC_CHARS.indexOf(first17[i] ?? '')
    if (value < 0) return undefined
    sum += value * (USCC_WEIGHTS[i] ?? 0)
  }
  return USCC_CHARS[(31 - (sum % 31)) % 31]
}

/** Validates the unified social credit code structure and GB 32100 check character. */
export function isValidUscc(code: string): boolean {
  if (code.length !== 18) return false
  if (!/^[1-9ANY]\d{7}/u.test(code)) return false
  return usccCheckChar(code.slice(0, 17)) === code[17]
}
