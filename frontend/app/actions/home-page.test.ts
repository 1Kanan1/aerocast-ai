import * as fs from 'node:fs'
import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import {
  MAPLIBRE_CSS_URL,
  MAPLIBRE_JS_URL,
  MAPLIBRE_VERSION,
  OPENFREEMAP_ORIGIN,
} from '#app/lib/public/maplibre.ts'
import { router } from '#app/router.ts'
import { routes } from '#app/routes.ts'
import {
  envelope,
  get,
  mockApi,
  mockApiDown,
  META,
  STATION,
} from './test-helpers.ts'

const BRIEF = {
  data: {
    stations: [
      {
        icao: 'KSFO',
        name: STATION.name,
        lat: STATION.lat,
        lon: STATION.lon,
        metar: null,
        taf: null,
        advisories: [],
      },
    ],
    definitions: {},
    brief_hash: 'sha256:abc',
  },
  meta: META,
}

describe('map page', () => {
  it('renders the workspace with the islands the page needs', async (t) => {
    mockApi(t, {
      '/api/map/layers': () => Response.json(envelope({ advisories: [] })),
    })

    let response = await get(routes.home.href())
    let html = await response.text()

    assert.equal(response.status, 200)
    assert.match(html, /AEROCAST/)
    assert.match(html, /aria-label="Map tools"/)
    assert.doesNotMatch(html, /data-navbar/)
    assert.match(html, /MapIsland/)
    assert.match(html, /AskBar/)
    assert.match(html, /AnswerPanel/)
    assert.match(html, /Ask about the weather/)
    assert.match(html, /StationPopup/)
    assert.match(html, /Not for flight planning/)
    assert.match(
      html,
      /:root:has\(meta\[name="color-scheme"\]\[content="light"\]\)/,
    )
    assert.doesNotMatch(html, /:root:has\(&gt;/)
    assert.doesNotMatch(html, /\[object Object\]/)
    assert.match(html, /:is\(main:has\(\[aria-label="Timeline"\]\)\) &/)

    // The WeatherKey wrapper stays pointer-transparent so the collapsed mobile
    // layers box never blocks map drags.
    let keyWrapClass = html.match(
      /data-timeline="false" class="(rmxc-[a-z0-9]+)"/,
    )?.[1]
    assert.ok(keyWrapClass)
    let keyWrapStyle = html.match(
      new RegExp(`data-rmx-style="${keyWrapClass}"[^>]*>([^<]+)</style>`),
    )?.[1]
    assert.ok(keyWrapStyle)
    assert.match(keyWrapStyle, /pointer-events:\s*none/)
  })

  it('leaves search to the ask bar instead of the navbar', async (t) => {
    mockApi(t, {
      '/api/map/layers': () => Response.json(envelope({ advisories: [] })),
    })

    let html = await (await get(routes.home.href())).text()

    assert.doesNotMatch(html, /aria-label="Search stations"/)
    assert.doesNotMatch(html, /id="station-search"/)
    assert.match(html, /Station code \(KSFO\), city \(Seattle\), or coords/)
  })

  it('proxies layer requests same-origin', async (t) => {
    let layers = envelope({ advisories: [] })
    mockApi(t, { '/api/map/layers': () => Response.json(layers) })

    let response = await get(`${routes.layers.href()}?bbox=-123,37,-122,38`)

    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), layers)
  })

  it('proxies station search same-origin', async (t) => {
    mockApi(t, { '/api/stations': () => Response.json(envelope([STATION])) })

    let response = await get(`${routes.search.href()}?q=sfo`)

    assert.equal(response.status, 200)
    assert.match(JSON.stringify(await response.json()), /KSFO/)
  })

  it('proxies the brief the card reads', async (t) => {
    mockApi(t, {
      '/api/stations/KSFO/brief': () => Response.json(BRIEF),
    })

    let response = await get(routes.brief.href({ icao: 'KSFO' }))

    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), BRIEF)
  })

  it('proxies the detail and history the card reads', async (t) => {
    let detail = envelope({
      station: STATION,
      metar: null,
      taf: null,
      advisories: [],
    })
    let history = envelope([])
    mockApi(t, {
      '/api/stations/KSFO': () => Response.json(detail),
      '/api/stations/KSFO/observations': () => Response.json(history),
    })

    assert.equal((await get(routes.detail.href({ icao: 'KSFO' }))).status, 200)
    assert.equal((await get(routes.history.href({ icao: 'KSFO' }))).status, 200)
  })

  it('answers 502 when a proxy cannot reach the API', async (t) => {
    mockApiDown(t)

    assert.equal((await get(routes.layers.href())).status, 502)
    assert.equal((await get(routes.brief.href({ icao: 'KSFO' }))).status, 502)
    assert.equal((await get(routes.search.href())).status, 502)
    assert.equal((await get(routes.detail.href({ icao: 'KSFO' }))).status, 502)
    assert.equal((await get(routes.history.href({ icao: 'KSFO' }))).status, 502)
  })

  it('preloads maplibre non-blockingly on the map page only', async (t) => {
    mockApi(t, {
      '/api/map/layers': () => Response.json(envelope({ advisories: [] })),
      '/api/advisories': () => Response.json(envelope([])),
    })

    let homeHtml = await (await get(routes.home.href())).text()
    assert.match(homeHtml, /<meta name="description" content="[^"]{20,}"/)
    assert.doesNotMatch(
      homeHtml,
      /<link[^>]*rel="stylesheet"[^>]*maplibre-gl\.css/,
    )
    assert.ok(homeHtml.includes(`rel="preload"`))
    assert.ok(homeHtml.includes(MAPLIBRE_CSS_URL))
    assert.ok(homeHtml.includes(`rel="modulepreload"`))
    assert.ok(homeHtml.includes(MAPLIBRE_JS_URL))
    assert.ok(homeHtml.includes(OPENFREEMAP_ORIGIN))
    assert.match(homeHtml, /<noscript><p[^>]*>The map needs JavaScript\./)

    let advisoriesHtml = await (await get(routes.advisories.href())).text()
    assert.doesNotMatch(advisoriesHtml, /maplibre-gl/)
  })

  it('serves vendor assets compressed with immutable cache headers and synced version', async () => {
    let pkg = JSON.parse(
      fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
    ) as { devDependencies: Record<string, string> }
    let installedRange = pkg.devDependencies['maplibre-gl'] ?? ''
    assert.equal(installedRange.replace(/^[^0-9]*/, ''), MAPLIBRE_VERSION)

    for (let assetUrl of [MAPLIBRE_JS_URL, MAPLIBRE_CSS_URL]) {
      let res = await router.fetch(
        new Request(`http://localhost${assetUrl}`, {
          headers: { 'accept-encoding': 'br, gzip' },
        }),
      )
      assert.equal(res.status, 200)
      assert.equal(
        res.headers.get('cache-control'),
        'public, max-age=31536000, immutable',
      )
      assert.equal(res.headers.get('content-encoding'), 'br')
      await res.arrayBuffer()
    }

    let favicon = await get('/favicon.svg')
    assert.equal(favicon.status, 200)
    assert.equal(favicon.headers.get('cache-control'), 'public, max-age=86400')

    for (let file of ['maplibre-gl.mjs', 'maplibre-gl-worker.mjs']) {
      let body = fs.readFileSync(
        new URL(`../../public/vendor/maplibre/${file}`, import.meta.url),
        'utf8',
      )
      assert.doesNotMatch(body, /\/\/# sourceMappingURL=/)
    }
  })
})
