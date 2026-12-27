import type { RunResult } from './run.ts'

export type Verdict = 'AC' | 'WA' | 'TLE' | 'RE' | 'CE'

// Judges compare tokens-ish: ignore \r, trailing spaces on each line, and trailing blank lines.
export function normalize(s: string): string {
  return s.replace(/\r/g, '').split('\n').map((l) => l.trimEnd()).join('\n').trimEnd()
}

export function sameOutput(expected: string, actual: string): boolean {
  return normalize(expected) === normalize(actual)
}

export function firstDifference(expected: string, actual: string): string {
  const e = normalize(expected).split('\n')
  const a = normalize(actual).split('\n')
  const clip = (s = '') => (s.length > 60 ? s.slice(0, 57) + '...' : s)
  for (let i = 0; i < Math.max(e.length, a.length); i++) {
    if (e[i] === undefined) return `Extra output from line ${i + 1}: "${clip(a[i])}"`
    if (a[i] === undefined) return `Missing output from line ${i + 1}: expected "${clip(e[i])}"`
    if (e[i] !== a[i]) return `Line ${i + 1}: expected "${clip(e[i])}", got "${clip(a[i])}"`
  }
  return ''
}

export function verdictOf(r: RunResult, expected: string): Verdict | 'ran' | 'stopped' {
  if (r.status === 'stopped') return 'stopped'
  if (r.status === 'timeout') return 'TLE'
  if (r.status === 'runtime_error') return 'RE'
  if (!expected.trim()) return 'ran'
  return sameOutput(expected, r.stdout) ? 'AC' : 'WA'
}

export type Shared = { lang: string; code: string; tests: { input: string; expected: string }[] }

function isShared(value: unknown): value is Shared {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && 'lang' in value && typeof value.lang === 'string'
    && 'code' in value && typeof value.code === 'string'
    && 'tests' in value && Array.isArray(value.tests)
    && value.tests.every((test: unknown) =>
      typeof test === 'object' && test !== null && !Array.isArray(test)
      && 'input' in test && typeof test.input === 'string'
      && 'expected' in test && typeof test.expected === 'string')
}

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream)).arrayBuffer())
}

export async function encodeShare(state: Shared): Promise<string> {
  return b64url(await pipe(new TextEncoder().encode(JSON.stringify(state)), new CompressionStream('deflate-raw')))
}

export async function decodeShare(hash: string): Promise<Shared | null> {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(await pipe(unb64url(hash), new DecompressionStream('deflate-raw'))))
    return isShared(value) ? value : null
  } catch {
    return null
  }
}
