import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  appendFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

test('the distribution check rejects source and artifact drift without repairing either', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'cla-build-'))
  t.after(() => rm(cwd, { force: true, recursive: true }))
  const build = (...args) =>
    execFileSync(process.execPath, [resolve('scripts/build.mjs'), ...args], {
      cwd,
      stdio: 'pipe'
    })
  const check = () => build('--check')
  const entry = join(cwd, 'src/main.ts')
  const bundle = join(cwd, 'dist/index.js')
  const notices = join(cwd, 'dist/THIRD_PARTY_NOTICES.txt')
  await mkdir(join(cwd, 'src'))
  await writeFile(entry, 'export const value = 1')
  build()
  check()
  const original = await readFile(bundle)
  await writeFile(entry, 'export const value = 2')
  assert.throws(check, /Stale dist\/index.js/)
  assert.deepEqual(await readFile(bundle), original)
  build()
  check()
  await appendFile(bundle, '\nthrow new Error()')
  assert.throws(check, /Stale dist\/index.js/)
  build()
  await appendFile(notices, 'foreign notice')
  assert.throws(check, /Stale dist\/THIRD_PARTY_NOTICES.txt/)
  build()
  await writeFile(join(cwd, 'dist/other.js'), '')
  assert.throws(check, /Unexpected artifact/)
})
