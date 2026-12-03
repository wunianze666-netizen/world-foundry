import { handleApiRequest } from './app'
import type { Env, WorkerExecutionContext } from './types'

export default {
  async fetch(request: Request, env: Env, ctx: WorkerExecutionContext): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      try {
        const response = handleApiRequest(request, env)
        if (request.method === 'POST' && url.pathname.endsWith('/step')) {
          // Keep finishing the acknowledged stage if the browser reloads.
          ctx.waitUntil(response.then(() => {}, () => {}))
        }
        return await response
      } catch {
        return new Response(JSON.stringify({ error: '服务暂时不可用，请稍后重试。' }), {
          status: 500,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        })
      }
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request)
    }

    return new Response(JSON.stringify({ error: 'Not Found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    })
  },
}
