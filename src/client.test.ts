import { afterEach, expect, it, vi } from 'vitest'
import { api } from './client'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('expires an unresponsive health probe', async () => {
  const deadline = new AbortController()
  vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal)
  vi.stubGlobal('fetch', vi.fn((_path, { signal }) =>
    new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    }),
  ))

  const pending = api.health()
  const assertion = expect(pending).rejects.toMatchObject({ name: 'TimeoutError' })
  deadline.abort(new DOMException('Deadline reached', 'TimeoutError'))
  await assertion
  expect(AbortSignal.timeout).toHaveBeenCalledWith(12_000)
})

it('gives a model step its own deadline while honoring user cancellation', async () => {
  const deadline = new AbortController()
  const navigation = new AbortController()
  vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal)
  vi.stubGlobal('fetch', vi.fn((_path, { signal }) =>
    new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    }),
  ))

  const pending = api.step('project-id', navigation.signal)
  const assertion = expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  navigation.abort()
  await assertion
  expect(AbortSignal.timeout).toHaveBeenCalledWith(60_000)
  expect(deadline.signal.aborted).toBe(false)
})
