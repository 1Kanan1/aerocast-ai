import * as zlib from 'node:zlib'
import { createRouter, type Middleware, type RouterContext } from 'remix/router'
import { compression } from 'remix/middleware/compression'
import { render } from 'remix/middleware/render'
import { staticFiles } from 'remix/middleware/static'

import controller from './actions/controller.tsx'
import { assets } from './assets.ts'
import { routes } from './routes.ts'

const securityHeaders: Middleware = async (_context, next) => {
  let response = await next()
  let headers = new Headers(response.headers)
  headers.set('x-content-type-options', 'nosniff')
  headers.set('x-frame-options', 'DENY')
  headers.set('referrer-policy', 'strict-origin-when-cross-origin')
  headers.set('permissions-policy', 'geolocation=(), camera=(), microphone=()')
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

export const router = createRouter({
  middleware: [
    // Quality 6 compresses maplibre-gl.mjs ~83x faster than Node's default 11
    // (~12 ms vs ~1 s) while staying smaller than gzip.
    compression({
      brotli: {
        params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 },
      },
    }),
    securityHeaders,
    staticFiles('./public', {
      index: false,
      filter: (filePath) => filePath.startsWith('vendor/'),
      cacheControl: 'public, max-age=31536000, immutable',
    }),
    staticFiles('./public', {
      index: false,
      cacheControl: 'public, max-age=86400',
    }),
    render({ assets }),
  ],
})

export type AppContext = RouterContext<typeof router>

declare module 'remix' {
  interface RouterTypes {
    context: AppContext
  }
}

router.map(routes, controller)
