import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { loadRuntime } from './runtime.ts'

export interface NerSpan {
  readonly start: number
  readonly end: number
  readonly score: number
}

export interface NerBackend {
  names(text: string): Promise<NerSpan[]>
}

export interface OnnxRuntime {
  Tensor: new (type: 'int64', data: BigInt64Array, dims: number[]) => unknown
  InferenceSession: {
    create(model: Buffer, options: { intraOpNumThreads: number }): Promise<{
      run(feeds: Record<string, unknown>): Promise<{ logits: { dims: readonly number[]; data: Float32Array } }>
    }>
  }
}

const CHUNK_SIZE = 510
const OVERLAP = 20

interface TokenPiece {
  readonly token: string
  readonly start: number
  readonly end: number
}

interface TokenizerConfig {
  readonly do_lower_case?: boolean
  readonly strip_accents?: boolean | null
}

async function loadTokenizerConfig(modelDir: string): Promise<TokenizerConfig> {
  try {
    return JSON.parse(await readFile(join(modelDir, 'tokenizer_config.json'), 'utf8')) as TokenizerConfig
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}
    throw error
  }
}

function isChinese(code: number): boolean {
  return (code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3400 && code <= 0x4dbf)
    || (code >= 0x20000 && code <= 0x2a6df) || (code >= 0x2a700 && code <= 0x2b73f)
    || (code >= 0x2b740 && code <= 0x2b81f) || (code >= 0x2b820 && code <= 0x2ceaf)
    || (code >= 0xf900 && code <= 0xfaff) || (code >= 0x2f800 && code <= 0x2fa1f)
}

/** BERT BasicTokenizer + greedy WordPiece, preserving original UTF-16 offsets. */
export function tokenizeBert(text: string, vocab: ReadonlyMap<string, number>, config: TokenizerConfig = {}): TokenPiece[] {
  const lowercase = config.do_lower_case ?? true
  const stripAccents = config.strip_accents ?? lowercase
  const words: TokenPiece[][] = []
  let word: TokenPiece[] = []
  const flush = () => {
    if (word.length > 0) words.push(word)
    word = []
  }
  let offset = 0
  for (const char of text) {
    const start = offset
    offset += char.length
    if (/^[ \t\n\r\p{Zs}]$/u.test(char)) {
      flush()
      continue
    }
    if (char === '\u0000' || char === '\ufffd' || /\p{C}/u.test(char)) continue
    const chinese = isChinese(char.codePointAt(0)!)
    let normalized = lowercase ? char.toLowerCase() : char
    if (stripAccents) normalized = normalized.normalize('NFD').replace(/\p{Mn}/gu, '')
    if (chinese) flush()
    for (const token of normalized) {
      const punctuation = /^[!-/:-@\[-`{-~\p{P}]$/u.test(token)
      if (punctuation) flush()
      word.push({ token, start, end: offset })
      if (punctuation) flush()
    }
    if (chinese) flush()
  }
  flush()
  const pieces: TokenPiece[] = []
  for (const chars of words) {
    const unknown = { token: '[UNK]', start: chars[0]!.start, end: chars.at(-1)!.end }
    if (chars.length > 100) {
      pieces.push(unknown)
      continue
    }
    const subwords: TokenPiece[] = []
    let start = 0
    while (start < chars.length) {
      let end = chars.length
      let token = ''
      while (end > start) {
        token = (start > 0 ? '##' : '') + chars.slice(start, end).map((char) => char.token).join('')
        if (vocab.has(token)) break
        end--
      }
      if (end === start) break
      subwords.push({ token, start: chars[start]!.start, end: chars[end - 1]!.end })
      start = end
    }
    pieces.push(...(start === chars.length ? subwords : [unknown]))
  }
  return pieces
}

interface ChunkSpan extends NerSpan {
  readonly clipped: boolean
}

export function createOnnxNerBackend(
  { modelDir, threads }: { modelDir: string; threads: number },
  runtimeSpecifier?: string,
): NerBackend {
  async function load() {
    const [ort, model, vocabText, labelText, tokenizerConfig] = await Promise.all([
      runtimeSpecifier === undefined ? loadRuntime() : import(runtimeSpecifier) as Promise<OnnxRuntime>,
      readFile(join(modelDir, 'model_int8.onnx')),
      readFile(join(modelDir, 'vocab.txt'), 'utf8'),
      readFile(join(modelDir, 'labels.json'), 'utf8'),
      loadTokenizerConfig(modelDir),
    ])
    const vocab = new Map(vocabText.split('\n').map((token, index) => [token.trim(), index]))
    const labels = JSON.parse(labelText) as Record<number, string>
    const unk = vocab.get('[UNK]')
    const cls = vocab.get('[CLS]')
    const sep = vocab.get('[SEP]')
    if (unk === undefined || cls === undefined || sep === undefined || !Object.values(labels).includes('B-PER') || !Object.values(labels).includes('I-PER')) {
      throw new Error('Invalid NER vocabulary or labels')
    }
    const session = await ort.InferenceSession.create(model, { intraOpNumThreads: threads })
    return { ort, vocab, labels, unk, cls, sep, session, tokenizerConfig }
  }

  let loaded: ReturnType<typeof load> | undefined
  return {
    async names(text) {
      const { ort, vocab, labels, unk, cls, sep, session, tokenizerConfig } = await (loaded ??= load())
      const pieces = tokenizeBert(text, vocab, tokenizerConfig)

      const spans: ChunkSpan[] = []
      for (let base = 0; base < pieces.length; base += CHUNK_SIZE - OVERLAP) {
        const limit = Math.min(base + CHUNK_SIZE, pieces.length)
        const window = pieces.slice(base, limit)
        const ids = [cls, ...window.map((piece) => vocab.get(piece.token) ?? unk), sep]
        if (window.length > 0) {
          const tensor = (values: number[]) => new ort.Tensor('int64', BigInt64Array.from(values, BigInt), [1, ids.length])
          const { logits } = await session.run({ input_ids: tensor(ids), attention_mask: tensor(ids.map(() => 1)), token_type_ids: tensor(ids.map(() => 0)) })
          const labelCount = logits.dims[2]
          if (!Number.isSafeInteger(labelCount) || !labelCount || logits.data.length !== ids.length * labelCount) {
            throw new Error('Invalid NER logits shape')
          }
          let current: { start: number; end: number; sum: number; count: number } | undefined
          const flush = () => {
            if (current === undefined) return
            spans.push({
              start: pieces[current.start]!.start,
              end: pieces[current.end]!.end,
              score: current.sum / current.count,
              clipped: (base > 0 && current.start === base) || (limit < pieces.length && current.end === limit - 1),
            })
            current = undefined
          }
          for (const [token, piece] of window.entries()) {
            const position = base + token
            const row = logits.data.subarray((token + 1) * labelCount, (token + 2) * labelCount)
            let best = 0
            for (let j = 1; j < row.length; j++) if (row[j]! > row[best]!) best = j
            const label = labels[best]
            if (label !== 'B-PER' && label !== 'I-PER') {
              flush()
              continue
            }
            const score = 1 / row.reduce((sum, logit) => sum + Math.exp(logit - row[best]!), 0)
            if (label === 'I-PER' && current !== undefined && (piece.start === pieces[current.end]!.end || piece.token.startsWith('##'))) {
              current.end = position
              current.sum += score
              current.count++
            } else {
              flush()
              current = { start: position, end: position, sum: score, count: 1 }
            }
          }
          flush()
        }
        if (limit === pieces.length) break
      }
      // Prefer an intact span over a prediction cut off by the chunk boundary.
      const merged: ChunkSpan[] = []
      spans.sort((a, b) => a.start - b.start || Number(a.clipped) - Number(b.clipped) || b.end - a.end || b.score - a.score)
      for (const span of spans) {
        const previous = merged.at(-1)
        if (previous === undefined || previous.end <= span.start) merged.push(span)
        else if ((previous.clipped && !span.clipped) || (previous.clipped === span.clipped && span.end - span.start > previous.end - previous.start)) merged[merged.length - 1] = span
      }
      return merged.map(({ start, end, score }) => ({ start, end, score }))
    },
  }
}
