// Publishes the installer for the version in package.json to GitHub Releases.
// Run via `npm run dist:publish` (builds first with --publish never).
//
// Why this exists: electron-builder uploads files in parallel and both uploads
// try to create the release, which races and can drop latest.yml. This script
// creates the release once, uploads the three files one at a time with retries,
// verifies them, and only then publishes. Needs GH_TOKEN in the environment.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf-8'))
const version = pkg.version
const tag = `v${version}`
const pub = (pkg.build?.publish ?? [])[0] ?? {}
const owner = pub.owner
const repo = pub.repo
const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN

function die(msg) {
  console.error(`\nPUBLISH FAILED: ${msg}\n`)
  process.exit(1)
}

if (!owner || !repo) die('package.json build.publish needs "owner" and "repo".')
if (!token) die('GH_TOKEN is not set. In PowerShell: $env:GH_TOKEN="your-token"')

const relDir = path.join(root, 'release')
const exeName = `VanguardDB-Setup-${version}.exe`
const files = [exeName, `${exeName}.blockmap`, 'latest.yml'] // latest.yml last
for (const f of files) {
  if (!fs.existsSync(path.join(relDir, f))) die(`release\\${f} is missing. The build did not finish.`)
}
const yml = fs.readFileSync(path.join(relDir, 'latest.yml'), 'utf-8')
if (!yml.includes(`version: ${version}`) || !yml.includes(exeName)) {
  die(`release\\latest.yml does not describe version ${version}. Rebuild and try again.`)
}

const API = `https://api.github.com/repos/${owner}/${repo}`
const headers = {
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'vanguarddb-publisher',
}

async function api(method, url, body) {
  const r = await fetch(url.startsWith('http') ? url : API + url, {
    method,
    headers: { ...headers, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (r.status === 204) return null
  const text = await r.text()
  if (!r.ok) throw new Error(`${method} ${url} -> ${r.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : null
}

async function findRelease() {
  // Listing (not /tags/) so an existing draft for this tag is found too.
  const list = await api('GET', '/releases?per_page=50')
  return list.find((r) => r.tag_name === tag) ?? null
}

async function uploadOnce(rel, name) {
  const buf = fs.readFileSync(path.join(relDir, name))
  const base = rel.upload_url.replace(/\{.*$/, '')
  const r = await fetch(`${base}?name=${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/octet-stream', 'Content-Length': String(buf.length) },
    body: buf,
    signal: AbortSignal.timeout(15 * 60 * 1000),
  })
  const text = await r.text()
  if (!r.ok) throw new Error(`upload ${name} -> ${r.status} ${text.slice(0, 300)}`)
}

async function upload(rel, name) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      // Remove any same-named asset (from a previous partial run) first.
      const cur = await api('GET', `/releases/${rel.id}`)
      for (const a of cur.assets.filter((x) => x.name === name)) {
        await api('DELETE', `/releases/assets/${a.id}`)
      }
      const mb = (fs.statSync(path.join(relDir, name)).size / 1048576).toFixed(1)
      console.log(`  uploading ${name} (${mb} MB), attempt ${attempt}`)
      await uploadOnce(rel, name)
      return
    } catch (e) {
      console.warn(`  attempt ${attempt} failed: ${e.message}`)
      if (attempt === 4) throw e
      await new Promise((res) => setTimeout(res, 3000 * attempt))
    }
  }
}

try {
  console.log(`Publishing ${tag} to ${owner}/${repo}`)
  let rel = await findRelease()
  if (rel) {
    console.log(`  found existing release ${tag}${rel.draft ? ' (draft)' : ''}`)
  } else {
    rel = await api('POST', '/releases', { tag_name: tag, name: version, draft: true, prerelease: false, body: '' })
    console.log(`  created draft release ${tag}`)
  }

  for (const f of files) await upload(rel, f)

  // Verify every file is really on the release, with the right size.
  rel = await api('GET', `/releases/${rel.id}`)
  for (const f of files) {
    const want = fs.statSync(path.join(relDir, f)).size
    const a = rel.assets.find((x) => x.name === f)
    if (!a) throw new Error(`${f} is not on the release after upload.`)
    if (a.size !== want) throw new Error(`${f} size mismatch on GitHub (${a.size} vs ${want}).`)
  }
  console.log('  all 3 files verified on GitHub')

  // Publish last, so the updater never sees a release without latest.yml.
  await api('PATCH', `/releases/${rel.id}`, { draft: false, prerelease: false, make_latest: 'true' })
  console.log(`\nDone. ${rel.html_url}\n`)
} catch (e) {
  die(e.message)
}
