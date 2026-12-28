import { build } from 'esbuild'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'

const { outputFiles, metafile } = await build({
  entryPoints: ['src/main.ts'],
  bundle: true,
  platform: 'node',
  target: 'node24',
  outfile: 'dist/index.js',
  write: false,
  metafile: true
})

// Include the licenses for the actual bundle, including nested versions.
const packages = new Set()
for (const input of Object.keys(metafile.inputs)) {
  const match = input.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/)
  if (match) packages.add(match[0])
}
const notices = []
for (const dir of [...packages].sort()) {
  const { name, version } = JSON.parse(
    await readFile(dir + '/package.json', 'utf8')
  )
  const files = (await readdir(dir))
    .filter(file => /^(license|notice)(\.(md|txt))?$/i.test(file))
    .sort()
  if (!files.some(file => /^license/i.test(file)))
    throw new Error('Missing license for ' + name)
  notices.push(name + '@' + version)
  for (const file of files)
    notices.push((await readFile(dir + '/' + file, 'utf8')).trim())
}

const files = new Map([
  ['index.js', outputFiles[0].contents],
  ['THIRD_PARTY_NOTICES.txt', Buffer.from(notices.join('\n\n') + '\n')]
])
if (process.argv.includes('--check')) {
  const entries = await readdir('dist', { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isFile() || !files.has(entry.name))
      throw new Error('Unexpected artifact in dist: ' + entry.name)
  }
  for (const [file, contents] of files) {
    if (!(await readFile('dist/' + file)).equals(contents)) {
      throw new Error(
        'Stale dist/' +
          file +
          '. Run npm run build and commit the regenerated files.'
      )
    }
  }
} else {
  await mkdir('dist', { recursive: true })
  for (const [file, contents] of files)
    await writeFile('dist/' + file, contents)
}
