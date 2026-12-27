import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deflateRawSync } from 'node:zlib'
import { normalize, sameOutput, firstDifference, verdictOf, encodeShare, decodeShare } from './judge.ts'
import type { RunResult } from './run.ts'

test('output compare ignores CRLF, trailing spaces and trailing blank lines', () => {
  assert.ok(sameOutput('1 2\n3\n', '1 2   \r\n3\r\n\n\n'))
  assert.ok(sameOutput('', '\n'))
  assert.ok(!sameOutput('1 2', '1  2'), 'inner whitespace still matters')
  assert.ok(!sameOutput('a\n\nb', 'a\nb'), 'inner blank lines still matter')
  assert.ok(!sameOutput('5', ' 5'), 'leading space still matters')
  assert.equal(normalize('x \n y \n'), 'x\n y')
})

test('firstDifference names the first line that differs', () => {
  assert.equal(firstDifference('1\n2\n3\n', '1\n2\n3\n'), '')
  assert.equal(firstDifference('41\n', '42\n'), 'Line 1: expected "41", got "42"')
  assert.equal(firstDifference('1\n2\n3\n', '1\n9\n3\n'), 'Line 2: expected "2", got "9"')
  assert.equal(firstDifference('1\n2\n3\n', '1\n2\n'), 'Missing output from line 3: expected "3"')
  assert.equal(firstDifference('1\n2\n', '1\n2\n3\n'), 'Extra output from line 3: "3"')
  assert.equal(firstDifference('a\n\nb', 'a\nb'), 'Line 2: expected "", got "b"', 'inner blank lines still matter')
})

test('firstDifference ignores CRLF, trailing spaces and trailing blank lines', () => {
  assert.equal(firstDifference('1 2\n3\n', '1 2   \r\n3\r\n\n\n'), '')
  assert.equal(firstDifference('a\r\nb\r\n', 'a\r\nc\r\n'), 'Line 2: expected "b", got "c"')
})

test('firstDifference clips long lines to 60 characters', () => {
  const line60 = 'x'.repeat(60)
  assert.equal(firstDifference(line60, 'y'.repeat(60)), `Line 1: expected "${line60}", got "${'y'.repeat(60)}"`)

  const clipX = 'x'.repeat(57) + '...'
  const clipY = 'y'.repeat(57) + '...'
  assert.equal(clipX.length, 60)
  assert.equal(firstDifference('x'.repeat(61), 'y'.repeat(61)), `Line 1: expected "${clipX}", got "${clipY}"`)
  assert.equal(firstDifference('ok\n' + 'x'.repeat(61), 'ok'), `Missing output from line 2: expected "${clipX}"`)
  assert.equal(firstDifference('ok', 'ok\n' + 'y'.repeat(61)), `Extra output from line 2: "${clipY}"`)
})

const runResult = (status: RunResult['status'], stdout = ''): RunResult => ({ status, stdout, stderr: '', ms: 1 })

test('verdictOf compares output only for a normal run with expected output', () => {
  assert.equal(verdictOf(runResult('ok', '42\n'), '42\n'), 'AC')
  assert.equal(verdictOf(runResult('ok', '42  \r\n'), '42\n'), 'AC')
  assert.equal(verdictOf(runResult('ok', '41\n'), '42\n'), 'WA')
  assert.equal(verdictOf(runResult('ok', 'anything'), ''), 'ran')
  assert.equal(verdictOf(runResult('ok', 'anything'), '  \n\t'), 'ran', 'blank expected output is not judged')
})

test('verdictOf reports TLE, RE and stopped before comparing output', () => {
  const cases: [RunResult['status'], 'TLE' | 'RE' | 'stopped'][] = [
    ['timeout', 'TLE'],
    ['runtime_error', 'RE'],
    ['stopped', 'stopped'],
  ]
  for (const [status, verdict] of cases) {
    assert.equal(verdictOf(runResult(status, '42\n'), '42\n'), verdict, `${status} beats a matching output`)
    assert.equal(verdictOf(runResult(status, 'wrong\n'), '42\n'), verdict, `${status} beats a differing output`)
    assert.equal(verdictOf(runResult(status, ''), ''), verdict, `${status} beats empty expected output`)
  }
})

test('share link round-trips unicode, big code and empty tests', async () => {
  const state = {
    lang: 'cpp',
    code: '#include <bits/stdc++.h>\n// नमस्ते 🚀\n' + 'int x;\n'.repeat(3000),
    tests: [{ input: '2 3\n', expected: '5' }, { input: '', expected: '' }],
  }
  const hash = await encodeShare(state)
  assert.match(hash, /^[A-Za-z0-9_-]+$/, 'hash is url-safe')
  assert.ok(hash.length < 2000, `repetitive code compresses (${hash.length} chars)`)
  assert.deepEqual(await decodeShare(hash), state)
  assert.equal(await decodeShare('not-a-valid-share'), null)
})

const validShare = { lang: 'js', code: 'print(input())', tests: [{ input: 'hello', expected: 'hello' }] }
const invalidShares: [string, unknown][] = [
  ['missing tests', { lang: 'js', code: '' }],
  ['tests as a string', { ...validShare, tests: 'hello' }],
  ['numeric input', { ...validShare, tests: [{ input: 42, expected: '' }] }],
  ['missing code', { lang: 'js', tests: [] }],
  ['null payload', null],
  ['array payload', []],
  ['string payload', 'hello'],
  ['number payload', 42],
  ['boolean payload', true],
  ['missing language', { code: '', tests: [] }],
  ['numeric language', { ...validShare, lang: 42 }],
  ['numeric code', { ...validShare, code: 42 }],
  ['null tests', { ...validShare, tests: null }],
  ['object tests', { ...validShare, tests: {} }],
  ['null test', { ...validShare, tests: [null] }],
  ['array test', { ...validShare, tests: [[]] }],
  ['string test', { ...validShare, tests: ['hello'] }],
  ['missing input', { ...validShare, tests: [{ expected: '' }] }],
  ['missing expected output', { ...validShare, tests: [{ input: '' }] }],
  ['numeric expected output', { ...validShare, tests: [{ input: '', expected: 42 }] }],
  ['invalid test after a valid test', { ...validShare, tests: [...validShare.tests, { input: 42, expected: '' }] }],
]

for (const [name, payload] of invalidShares) {
  test(`share link rejects ${name}`, async () => {
    const hash = deflateRawSync(JSON.stringify(payload)).toString('base64url')
    assert.equal(await decodeShare(hash), null)
  })
}

test('share link accepts empty code, no tests, and extra fields', async () => {
  const state = { lang: 'js', code: '', tests: [], version: 1 }
  assert.deepEqual(await decodeShare(await encodeShare(state)), state)
})
