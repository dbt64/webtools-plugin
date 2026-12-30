import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { checkSdkReadme } from './check-sdk-readme.mjs'

const pkg = JSON.parse(readFileSync(new URL('../declarative-v1/package.json', import.meta.url)))
const guide = 'declarative-v1/docs/author-guide.md'
const files = new Set([guide])
const valid = '[作者指南](https://github.com/dbt64/webtools-plugin/blob/main/' + guide + ')'

test('npm README requires absolute links and exact repository paths', () => {
  assert.deepEqual(checkSdkReadme(valid + '\n[标题](#section)', pkg, files), files)
  for (const bad of ['[指南](docs/author-guide.md)', '[ref]: ./docs/missing.md',
    valid.replace('author-guide', 'Author-Guide'), valid.replace('declarative-v1/', '')]) {
    assert.throws(() => checkSdkReadme(valid + '\n' + bad, pkg, files), /link/)
  }
})

test('npm README requires an author guide and matching package metadata', () => {
  assert.throws(() => checkSdkReadme('', pkg, files), /guide/)
  for (const field of ['repository', 'homepage', 'bugs']) {
    assert.throws(() => checkSdkReadme(valid, { ...pkg, [field]: undefined }, files), /metadata/)
  }
})
