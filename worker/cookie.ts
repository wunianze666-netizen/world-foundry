const COOKIE_NAME = 'wf_anon'
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30 // 30 days
const RAW_TOKEN_RE = /^[a-f0-9]{48,64}$/
const SIGNED_TOKEN_RE = /^([a-f0-9]{48,64})\.([a-f0-9]{64})$/

function toHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0')
  }
  return out
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

async function signOwnerId(ownerId: string, secret: string): Promise<string> {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(ownerId))
  return toHex(new Uint8Array(sig))
}

function generateOwnerId(): string {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  return toHex(bytes)
}

function parseCookies(cookieHeader: string | null): Record<string, string> {
  const map: Record<string, string> = {}
  if (!cookieHeader) return map
  const parts = cookieHeader.split(';')
  for (const part of parts) {
    const idx = part.indexOf('=')
    if (idx <= 0) continue
    const key = part.slice(0, idx).trim()
    const val = part.slice(idx + 1).trim()
    if (key) map[key] = val
  }
  return map
}

export function isSignedSessionRequired(flag?: string): boolean {
  if (!flag) return false
  const normalized = flag.trim().toLowerCase()
  return normalized === '1' || normalized === 'true'
}

export function isSessionSecretMissing(flag?: string, secret?: string): boolean {
  return isSignedSessionRequired(flag) && (!secret || secret.trim().length === 0)
}

export async function readOwnerCookie(
  request: Request,
  secret?: string,
): Promise<string | null> {
  const cookies = parseCookies(request.headers.get('Cookie'))
  const raw = cookies[COOKIE_NAME]
  if (!raw) return null

  if (secret) {
    const match = SIGNED_TOKEN_RE.exec(raw)
    if (!match) return null
    const [, ownerId, sig] = match
    const expected = await signOwnerId(ownerId, secret)
    return constantTimeEqual(sig, expected) ? ownerId : null
  }

  if (RAW_TOKEN_RE.test(raw)) {
    return raw
  }
  const signedMatch = SIGNED_TOKEN_RE.exec(raw)
  return signedMatch ? signedMatch[1] : null
}

export async function buildOwnerSetCookieHeader(
  ownerId: string,
  request: Request,
  secret?: string,
): Promise<string> {
  const token = secret ? `${ownerId}.${await signOwnerId(ownerId, secret)}` : ownerId
  const isHttps = new URL(request.url).protocol === 'https:'
  const attrs = [
    `${COOKIE_NAME}=${token}`,
    'Path=/',
    `Max-Age=${COOKIE_MAX_AGE_SECONDS}`,
    'HttpOnly',
    'SameSite=Lax',
  ]
  if (isHttps) attrs.push('Secure')
  return attrs.join('; ')
}

export async function ensureOwnerSession(
  request: Request,
  secret?: string,
): Promise<{ ownerId: string; setCookie?: string }> {
  const existing = await readOwnerCookie(request, secret)
  if (existing) {
    return { ownerId: existing }
  }
  const ownerId = generateOwnerId()
  const setCookie = await buildOwnerSetCookieHeader(ownerId, request, secret)
  return { ownerId, setCookie }
}

export async function hashClientIp(request: Request): Promise<string> {
  const rawIp = request.headers.get('CF-Connecting-IP') ?? 'local'
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawIp))
  return toHex(new Uint8Array(digest)).slice(0, 24)
}
