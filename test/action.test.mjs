import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'
import { parse } from 'yaml'

const manifest = parse(await readFile('action.yml', 'utf8'))
const defaults = Object.fromEntries(
  Object.entries(manifest.inputs)
    .filter(([, input]) => input.default !== undefined)
    .map(([name, input]) => ['INPUT_' + name.toUpperCase(), input.default])
)

test('the runner executes the verified bundle on Node 24', () => {
  assert.deepEqual(manifest.runs, { using: 'node24', main: 'dist/index.js' })
  assert.equal(process.versions.node.split('.')[0], '24')
})

const repo = '/repos/example/project'
const path = 'signatures/cla/v2-test.json'
const phrase = 'I agree to the test CLA v2.'
const author = { id: 82, login: 'contributor' }
const prompt = {
  id: 5,
  user: { login: 'github-actions[bot]', id: 41898282 },
  body: 'Posted by the **CLA Assistant Lite bot**.'
}
const signature = {
  id: 6,
  user: author,
  body: phrase,
  created_at: '2026-01-02T03:04:05Z'
}
const existing = { id: 51, name: 'previous', comment_id: 3 }

// Run a standalone copy so an unbundled import cannot resolve from the checkout.
async function run(
  t,
  {
    action = 'opened',
    event = 'pull_request_target',
    comments = [],
    users = [author],
    ledger = [existing],
    readStatus = 200,
    writeStatus = 200,
    inputs = {},
    runs = []
  } = {}
) {
  const dir = await mkdtemp(join(tmpdir(), 'cla-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await copyFile(manifest.runs.main, join(dir, 'index.js'))
  const payload = {
    action,
    repository: { id: 42, name: 'project', owner: { login: 'example' } },
    ...(event === 'issue_comment'
      ? { issue: { number: 7, pull_request: {} }, comment: signature }
      : { pull_request: { number: 7, merged: action === 'closed' } })
  }
  await writeFile(join(dir, 'event.json'), JSON.stringify(payload))

  const requests = []
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    const route = req.method + ' ' + decodeURIComponent(url.pathname)
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = chunks.length
      ? JSON.parse(Buffer.concat(chunks).toString())
      : null
    requests.push({ route, query: url.searchParams, body })
    const reply = (data, status = 200) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(data))
    }
    switch (route) {
      case 'POST /graphql': {
        const edges = users.map(({ login, id }) => ({
          node: {
            commit: {
              author: { user: { login, databaseId: id } },
              committer: { user: null }
            }
          }
        }))
        return reply({
          data: { repository: { pullRequest: { commits: { edges } } } }
        })
      }
      case 'GET ' + repo + '/contents/' + path:
        if (readStatus !== 200)
          return reply({ message: 'Cannot read' }, readStatus)
        return reply({
          sha: 'original',
          content: Buffer.from(
            JSON.stringify({ signedContributors: ledger })
          ).toString('base64')
        })
      case 'PUT ' + repo + '/contents/' + path:
        return reply({ message: 'Ledger response' }, writeStatus)
      case 'GET ' + repo + '/issues/7/comments':
        return reply(comments)
      case 'POST ' + repo + '/issues/7/comments':
        return reply({ id: 5 }, 201)
      case 'PATCH ' + repo + '/issues/comments/5':
        return reply({ id: 5 })
      case 'PUT ' + repo + '/issues/7/lock':
        return reply(null, 204)
      case 'GET ' + repo + '/pulls/7':
        return reply({ head: { ref: 'branch' } })
      case 'GET ' + repo + '/actions/workflows':
        return reply({
          total_count: 1,
          workflows: [{ name: 'CLA Assistant', id: 19 }]
        })
      case 'GET ' + repo + '/actions/workflows/19/runs':
        return reply({ total_count: runs.length, workflow_runs: runs })
      case 'GET ' + repo + '/actions/runs/99':
        return reply({ conclusion: 'failure' })
      case 'POST ' + repo + '/actions/runs/99/rerun':
        return reply({}, 201)
      default:
        return reply({ message: 'Unexpected request ' + route }, 400)
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const api = 'http://127.0.0.1:' + server.address().port
  const result = await promisify(execFile)(process.execPath, ['index.js'], {
    cwd: dir,
    timeout: 10000,
    env: {
      GITHUB_TOKEN: 'test-only',
      GITHUB_EVENT_PATH: join(dir, 'event.json'),
      GITHUB_EVENT_NAME: event,
      GITHUB_API_URL: api,
      GITHUB_GRAPHQL_URL: api + '/graphql',
      GITHUB_REPOSITORY: 'example/project',
      GITHUB_WORKFLOW: 'CLA Assistant',
      GITHUB_ACTOR: author.login,
      ...defaults,
      INPUT_BRANCH: 'cla-signatures',
      'INPUT_PATH-TO-SIGNATURES': path,
      'INPUT_PATH-TO-DOCUMENT': 'https://example.org/cla/v2',
      'INPUT_CUSTOM-PR-SIGN-COMMENT': phrase,
      INPUT_ALLOWLIST: 'owner,*[bot]',
      ...inputs
    }
  }).catch(error => error)
  const log = result.stdout + result.stderr
  assert.ok(result.code === undefined || result.code === 1, log)
  const writes = requests.filter(
    r => !r.route.startsWith('GET ') && r.route !== 'POST /graphql'
  )
  return { requests, writes, status: result.code ?? 0, log }
}

test('a merged PR is locked without writing the ledger', async t => {
  const { status, log, requests } = await run(t, { action: 'closed' })
  assert.equal(status, 0, log)
  assert.deepEqual(
    requests.map(r => r.route),
    ['PUT ' + repo + '/issues/7/lock']
  )
})

test('an unsigned PR fails and receives the configured signing instructions', async t => {
  const { status, log, writes, requests } = await run(t)
  assert.equal(status, 1, log)
  assert.equal(
    requests.find(r => r.route.includes('/contents/')).query.get('ref'),
    'cla-signatures'
  )
  assert.deepEqual(
    writes.map(r => r.route),
    ['POST ' + repo + '/issues/7/comments'],
    log
  )
  assert.ok(writes[0].body.body.includes(phrase))
  const link = writes[0].body.body.match(
    /\[Contributor License Agreement\]\(([^)]+)\)/
  )
  assert.equal(link?.[1], 'https://example.org/cla/v2')
})

test('a prior signature matches the account ID after a rename, with allowlisted coauthors', async t => {
  const { status, log, writes } = await run(t, {
    action: 'synchronize',
    users: [
      { login: 'renamed', id: existing.id },
      { login: 'owner', id: 24 },
      { login: 'helper[bot]', id: 25 }
    ]
  })
  assert.equal(status, 0, log)
  assert.deepEqual(writes, [])
})

test('a stale agreement and another account’s signature cannot sign for the author', async t => {
  const { status, log, writes } = await run(t, {
    comments: [
      prompt,
      { ...signature, body: 'I agree to the test CLA v1.' },
      { ...signature, user: { id: 26, login: 'other' } }
    ]
  })
  assert.equal(status, 1, log)
  assert.deepEqual(
    writes.map(r => r.route),
    ['PATCH ' + repo + '/issues/comments/5'],
    log
  )
  assert.ok(writes[0].body.body.includes(phrase))
})

test('a signature preserves earlier records and reruns the failed check after saving', async t => {
  const { status, log, writes } = await run(t, {
    event: 'issue_comment',
    action: 'created',
    comments: [prompt, signature],
    runs: [{ id: 99 }]
  })
  assert.equal(status, 0, log)
  assert.deepEqual(
    writes.map(r => r.route),
    [
      'PATCH ' + repo + '/issues/comments/5',
      'PUT ' + repo + '/contents/' + path,
      'POST ' + repo + '/actions/runs/99/rerun'
    ]
  )
  const { sha, branch, content } = writes[1].body
  assert.equal(sha, 'original')
  assert.equal(branch, 'cla-signatures')
  assert.deepEqual(JSON.parse(Buffer.from(content, 'base64')), {
    signedContributors: [
      existing,
      {
        name: 'contributor',
        id: 82,
        comment_id: 6,
        created_at: signature.created_at,
        repoId: 42,
        pullRequestNo: 7
      }
    ]
  })
})

test('a missing ledger is initialized empty and still requires signature', async t => {
  const { status, log, writes } = await run(t, { readStatus: 404 })
  assert.equal(status, 1, log)
  assert.deepEqual(
    writes.map(r => r.route),
    [
      'PUT ' + repo + '/contents/' + path,
      'POST ' + repo + '/issues/7/comments'
    ],
    log
  )
  assert.deepEqual(JSON.parse(Buffer.from(writes[0].body.content, 'base64')), {
    signedContributors: []
  })
})

test('a denied ledger read cannot initialize or overwrite it', async t => {
  const { status, log, writes } = await run(t, { readStatus: 403 })
  assert.equal(status, 1, log)
  assert.deepEqual(writes, [])
  assert.match(log, /403/)
})

test('a conflicting ledger update fails without rerunning the check', async t => {
  const { status, log, writes } = await run(t, {
    event: 'issue_comment',
    action: 'created',
    comments: [prompt, signature],
    writeStatus: 409,
    runs: [{ id: 99 }]
  })
  assert.equal(status, 1, log)
  assert.equal(writes.at(-1)?.route, 'PUT ' + repo + '/contents/' + path, log)
})

test('comments from deleted accounts do not prevent a contributor from signing', async t => {
  const { status, log, writes } = await run(t, {
    event: 'issue_comment',
    comments: [{ id: 2, user: null, body: null }, prompt, signature]
  })
  assert.equal(status, 0, log)
  assert.equal(writes.at(-1)?.route, 'PUT ' + repo + '/contents/' + path)
})

test('an allowlist wildcard respects literal brackets in bot names', async t => {
  const { status, log, writes } = await run(t, {
    users: [{ login: 'robot', id: 89 }]
  })
  assert.equal(status, 1, log)
  assert.equal(writes[0]?.route, 'POST ' + repo + '/issues/7/comments')
})

test('DCO mode uses the DCO request when no custom phrase is configured', async t => {
  const { status, log, writes } = await run(t, {
    inputs: { 'INPUT_USE-DCO-FLAG': 'true', 'INPUT_CUSTOM-PR-SIGN-COMMENT': '' }
  })
  assert.equal(status, 1, log)
  assert.ok(
    writes[0].body.body.includes(
      'I have read the DCO Document and I hereby sign the DCO'
    )
  )
})

test('turning off the lock leaves a signed PR untouched on close', async t => {
  const { status, log, writes } = await run(t, {
    action: 'closed',
    ledger: [author],
    inputs: { 'INPUT_LOCK-PULLREQUEST-AFTERMERGE': 'false' }
  })
  assert.equal(status, 0, log)
  assert.deepEqual(writes, [])
})

test('one signature is saved but cannot clear a PR with another unsigned author', async t => {
  const { status, log, writes } = await run(t, {
    event: 'issue_comment',
    action: 'created',
    users: [author, { login: 'coauthor', id: 53 }],
    comments: [prompt, signature],
    runs: [{ id: 99 }]
  })
  assert.equal(status, 1, log)
  assert.deepEqual(
    writes.map(r => r.route),
    [
      'PATCH ' + repo + '/issues/comments/5',
      'PUT ' + repo + '/contents/' + path
    ]
  )
  assert.ok(writes[0].body.body.includes('@coauthor'))
  const recorded = JSON.parse(Buffer.from(writes[1].body.content, 'base64'))
  assert.deepEqual(
    recorded.signedContributors.map(entry => entry.id),
    [51, 82]
  )
})

test('rechecking a recorded signature does not append it again', async t => {
  const { status, log, writes } = await run(t, {
    action: 'synchronize',
    ledger: [
      existing,
      { name: author.login, id: author.id, comment_id: signature.id }
    ],
    comments: [prompt, signature],
    inputs: { 'INPUT_CUSTOM-ALLSIGNED-PRCOMMENT': 'Test CLA v2 check passed.' }
  })
  assert.equal(status, 0, log)
  assert.ok(
    writes.every(r => r.route === 'PATCH ' + repo + '/issues/comments/5')
  )
  assert.ok(writes.at(-1)?.body.body.includes('Test CLA v2 check passed.'))
})
