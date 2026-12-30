// The build prepends version and manifest. Only the install event writes files.
const scope = self.registration.scope
const prefix = `lastrow:${encodeURIComponent(scope)}:`
const name = prefix + version
const assets = new Map(manifest.map(([path, hash]) => [new URL(path, scope).href, hash]))
const index = new URL('index.html', scope).href

self.addEventListener('install', event => {
  event.waitUntil(install())
})

async function install() {
  const cache = await caches.open(name)
  try {
    const requests = Array.from(assets, ([url, integrity]) =>
      new Request(url, { integrity, cache: 'no-cache', redirect: 'error', mode: 'same-origin' }))
    for (let i = 0; i < requests.length; i += 16) {
      await cache.addAll(requests.slice(i, i + 16))
    }
  } catch (error) {
    await caches.delete(name)
    throw error
  }
}

// Keep the previous build while any of its tabs still need lazy chunks.
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== name) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('message', event => {
  if (event.data !== 'lastrow-status' || !event.ports[0]) return
  event.waitUntil((async () => {
    const cache = await caches.open(name)
    const urls = new Set((await cache.keys()).map(request => request.url))
    event.ports[0].postMessage([...assets.keys()].every(url => urls.has(url)))
  })())
})

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET') return
  let key = request.url
  if (request.mode === 'navigate') {
    const url = new URL(key)
    url.search = url.hash = ''
    if (url.href === scope || url.href === index) key = index
  }
  if (!assets.has(key)) return
  event.respondWith(caches.match(key, { cacheName: name, ignoreVary: true })
    .then(hit => hit || fetch(request)))
})
