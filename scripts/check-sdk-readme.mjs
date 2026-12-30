import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const repo = 'https://github.com/dbt64/webtools-plugin'
const blob = repo + '/blob/main/'

// The npm package page cannot resolve paths relative to the SDK subdirectory.
// Check exact Git path casing even when the checkout is on Windows.
export function checkSdkReadme(markdown, pkg, files) {
  if (pkg.repository?.type !== 'git' || pkg.repository.url !== 'git+' + repo + '.git'
    || pkg.repository.directory !== 'declarative-v1' || pkg.homepage !== repo + '#readme'
    || pkg.bugs?.url !== repo + '/issues') {
    throw new Error('Incorrect SDK repository, homepage or issues metadata')
  }
  const links = new Set()
  const prose = markdown.replace(/^```[^\n]*\n[\s\S]*?^```\s*$/gm, '')
  for (const match of prose.matchAll(/(?:\]\(\s*|^\s*\[[^\]]+\]:\s*)<?([^\s)>]+)/gm)) {
    const href = match[1]
    if (href.startsWith('#')) continue
    if (!href.startsWith('https://')) throw new Error('Expected absolute HTTPS link in SDK README: ' + href)
    const url = new URL(href)
    if (url.hostname !== 'github.com' || !url.pathname.endsWith('.md')) continue
    const file = decodeURIComponent(url.pathname.slice(new URL(blob).pathname.length))
    if (!href.startsWith(blob) || !files.has(file)) throw new Error('Unknown SDK README link: ' + href)
    links.add(file)
  }
  if (!links.has('declarative-v1/docs/author-guide.md')) throw new Error('Missing plugin author guide link')
  return links
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0')
  const files = new Set(tracked.filter(name => name.endsWith('.md') && existsSync(join(root, name))))
  const read = file => readFileSync(join(root, 'declarative-v1', file), 'utf8')
  const links = checkSdkReadme(read('README.md'), JSON.parse(read('package.json')), files)
  console.log('Verified SDK metadata and ' + links.size + ' unique GitHub documentation targets')
}
