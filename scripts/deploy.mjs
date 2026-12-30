import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// Publish only the Vite output. Use a separate index so the current checkout,
// branch, and staging area are untouched, including on a failed deployment.
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const remote = git('remote', 'get-url', 'origin')
const project = /github\.com[:/][^/]+\/([\w.-]+?)(?:\.git)?$/.exec(remote)?.[1]
if (!project) throw new Error('Expected a GitHub project repository at origin.')
const head = git('rev-parse', 'HEAD')
if (git('status', '--porcelain') || git('ls-remote', 'origin', 'refs/heads/main').split(/\s/)[0] !== head) {
  throw new Error('Commit your changes and push main before publishing.')
}
const base = process.env.LASTROW_BASE || `/${project}/`
for (const task of ['typecheck', 'test', 'build']) {
  execFileSync('npm', ['run', task], {
    env: { ...process.env, LASTROW_BASE: base },
    stdio: 'inherit',
  })
}
const branch = 'refs/heads/gh-pages'
const previous = git('ls-remote', 'origin', branch).split(/\s/)[0]
if (previous) git('fetch', '--no-tags', 'origin', branch)

const temp = mkdtempSync(join(tmpdir(), 'lastrow-publish-'))
try {
  const cwd = resolve('dist')
  writeFileSync(join(cwd, '.nojekyll'), '')
  const buildGit = (...args) => execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_DIR: git('rev-parse', '--absolute-git-dir'),
      GIT_WORK_TREE: cwd,
      GIT_INDEX_FILE: join(temp, 'index'),
    },
  }).trim()
  buildGit('add', '-f', '--all', '.')
  const tree = buildGit('write-tree')
  if (previous && tree === git('rev-parse', `${previous}^{tree}`)) {
    console.log('The published files are already up to date.')
  } else {
    const commit = git('commit-tree', tree, ...(previous ? ['-p', previous] : []),
      '-m', `deploy: publish LastRow from ${head.slice(0, 10)} at ${base}`)
    git('push', 'origin', `${commit}:${branch}`)
    console.log(`Published build ${commit.slice(0, 10)} to gh-pages.`)
  }
} finally {
  rmSync(temp, { recursive: true, force: true })
}
