import type { Check, Event, Project, Stage, WorldVersion } from '../contract'

export function quotaMessage(message: string, resetAt?: string): string {
  if (!resetAt || !Number.isFinite(Date.parse(resetAt))) return message
  return `${message} ${dateTimeFormat.format(new Date(resetAt))} 自动刷新额度。`
}

export const STAGES: readonly Stage[] = ['plan', 'build', 'verify', 'repair', 'save']

export const STAGE_LABEL: Record<Stage, string> = {
  plan: '构思',
  build: '生成',
  verify: '检验',
  repair: '修复',
  save: '上展',
}

export const STATUS_LABEL: Record<Project['status'], string> = {
  running: '生成中',
  ready: '已上展',
  failed: '未通过',
}

const timeFormat = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
})

const dateTimeFormat = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

function safeDate(iso: string): Date | null {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : date
}

export function formatTime(iso: string): string {
  const date = safeDate(iso)
  return date ? timeFormat.format(date) : iso
}

export function formatDateTime(iso: string): string {
  const date = safeDate(iso)
  return date ? dateTimeFormat.format(date) : iso
}

export function passCount(checks: readonly Check[]): { passed: number; total: number } {
  return { passed: checks.filter((check) => check.passed).length, total: checks.length }
}

/** A version is approved only when it has checks and every one of them passed. */
export function isApproved(version: WorldVersion): boolean {
  return version.checks.length > 0 && version.checks.every((check) => check.passed)
}

export function activeVersion(project: Project | null): WorldVersion | null {
  if (!project || !project.activeVersionId) return null
  return project.versions.find((version) => version.id === project.activeVersionId) ?? null
}

/** Events of the latest run: everything from the most recent `plan` event onward (real events only). */
export function currentRunEvents(events: readonly Event[]): Event[] {
  let start = 0
  for (let index = events.length - 1; index >= 0; index -= 1) {
    if (events[index].stage === 'plan') {
      start = index
      break
    }
  }
  return events.slice(start)
}

export function downloadVersionHtml(version: WorldVersion): void {
  downloadWorldHtml(version.html, `world-foundry-v${version.number}.html`)
}

export function downloadWorldHtml(html: string, fileName: string): void {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.rel = 'noopener'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
