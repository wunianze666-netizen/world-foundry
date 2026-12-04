import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'

const baseUrl = new URL(process.env.FOUNDRY_URL ?? 'http://127.0.0.1:8787')
const live = process.argv.includes('--live')
const prompt = process.env.FOUNDRY_PROMPT ?? '做一个北斗报时亭：每按一次击鼓，三次后点亮屋顶，第四次恢复初始。'
const revision = process.env.FOUNDRY_REVISION_PROMPT ??
  '保留此世界的主控玩法，把整个场景改成初雪后的蓝白色，并让天空和中心物体随主控件变化。'
let ownerCookie = ''

async function request(path, { body, owner = true } = {}) {
  const headers = new Headers()
  if (body !== undefined) {
    headers.set('Content-Type', 'application/json')
    headers.set('Origin', baseUrl.origin)
  }
  if (owner && ownerCookie) headers.set('Cookie', ownerCookie)
  const response = await fetch(new URL(path, baseUrl), {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(75_000),
  })
  if (owner && !ownerCookie) {
    const cookie = response.headers.getSetCookie().find(value => /HttpOnly/i.test(value))
    if (cookie) {
      assert.match(cookie, /SameSite=Lax/i)
      if (baseUrl.protocol === 'https:') assert.match(cookie, /(?:^|;)\s*Secure(?:;|$)/i)
      ownerCookie = cookie.split(';', 1)[0]
    }
  }
  assert.match(response.headers.get('Content-Type') ?? '', /application\/json/)
  return { status: response.status, data: await response.json() }
}

const home = await fetch(baseUrl, { signal: AbortSignal.timeout(15_000) })
assert.equal(home.status, 200)
assert.match(await home.text(), /世界铸造台/)
const health = await request('/api/health')
assert.equal(health.status, 200)
assert.equal(health.data.ok, true)
assert.equal(typeof health.data.generation, 'boolean')
assert.equal((await request('/api/unknown')).status, 404)

if (!live) {
  if (!health.data.generation) {
    const disabled = await request('/api/projects', { body: { prompt } })
    assert.equal(disabled.status, 503)
    assert.ok(disabled.data.error)
  }
  console.log('Static app, JSON routing and generation availability checked.')
} else {
  assert.equal(health.data.generation, true, 'Live generation is unavailable')
  const startedAt = performance.now()
  const created = await request('/api/projects', { body: { prompt } })
  assert.ok([200, 201].includes(created.status))
  assert.ok(ownerCookie, 'Anonymous ownership requires an HttpOnly cookie')

  let project = created.data.project
  assert.ok(project?.id)
  const projectPath = '/api/projects/' + encodeURIComponent(project.id)
  const otherSession = await request(projectPath, { owner: false })
  assert.ok([401, 403, 404].includes(otherSession.status))

  async function finish(project) {
    for (let index = 0; index < 8 && project.status === 'running'; index++) {
      const step = await request(projectPath + '/step', { body: {} })
      assert.equal(step.status, 200, step.data.error)
      assert.equal(step.data.project.id, project.id)
      const newEvents = step.data.project.events.slice(project.events.length)
      for (const event of newEvents) console.log(event.stage + ': ' + event.label)
      project = step.data.project
    }
    assert.equal(project.status, 'ready', project.error)
    return project
  }

  function activeVersion(project) {
    const active = project.versions.find(version => version.id === project.activeVersionId)
    assert.ok(active?.html && active.checks.length > 0 && active.checks.every(check => check.passed))
    assert.match(active.html, /default-src 'none'/)
    assert.ok(!/<script\s+[^>]*src\s*=/i.test(active.html))
    return active
  }

  project = await finish(project)
  const active = activeVersion(project)
  if (process.env.FOUNDRY_EXPECT_PLAN_MODEL) {
    assert.ok(project.events.some(event => event.stage === 'plan'
      && event.label.includes(process.env.FOUNDRY_EXPECT_PLAN_MODEL)), 'Missing expected planner in the saved trace')
  }
  if (process.env.FOUNDRY_EXPECT_BUILD_MODEL) {
    assert.equal(active.model, process.env.FOUNDRY_EXPECT_BUILD_MODEL, 'Unexpected model on the saved artifact')
  }
  const primary = active.spec?.controls?.find(control => control.primary)
  if (process.env.FOUNDRY_EXPECT_CONTROL) {
    assert.equal(primary?.kind, process.env.FOUNDRY_EXPECT_CONTROL, 'Unexpected generated interaction')
  }
  if (process.env.FOUNDRY_ARTIFACT_PATH) {
    await writeFile(process.env.FOUNDRY_ARTIFACT_PATH, active.html, { flag: 'wx' })
  }
  console.log(`Verified world: ${active.title} (${primary?.kind ?? 'unknown'}), ${active.checks.length} checks`)
  assert.ok(project.events.length >= 3)
  const reloaded = await request(projectPath)
  assert.equal(reloaded.status, 200)
  assert.equal(reloaded.data.project.activeVersionId, active.id)
  assert.equal(reloaded.data.project.versions.find(version => version.id === active.id)?.html, active.html)

  if (process.argv.includes('--revisions')) {
    const iteration = await request(projectPath + '/step', {
      body: { prompt: revision },
    })
    assert.equal(iteration.status, 200, iteration.data.error)
    assert.equal(iteration.data.project.activeVersionId, active.id)
    for (const event of iteration.data.project.events.slice(project.events.length)) {
      console.log(event.stage + ': ' + event.label)
    }
    const nextVersion = activeVersion(await finish(iteration.data.project))
    assert.notEqual(nextVersion.id, active.id)

    const restore = await request(projectPath + '/restore', { body: { versionId: active.id } })
    assert.equal(restore.status, 200, restore.data.error)
    assert.equal(restore.data.project.activeVersionId, active.id)
    assert.equal((await request(projectPath)).data.project.activeVersionId, active.id)
    console.log('A second verified version and persistent restore passed.')
  }
  console.log('Live generation, private access, deterministic checks and stored HTML recovery passed.')
  console.log('Duration: ' + ((performance.now() - startedAt) / 1000).toFixed(1) + ' s')
}
