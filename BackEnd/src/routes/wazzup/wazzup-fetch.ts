import { Agent } from 'undici'

// The default Node 22 key share stalls on Wazzup's TLS endpoint.
// Keep the compatible groups scoped to requests to Wazzup.
const dispatcher = new Agent({ connect: { ecdhCurve: 'X25519:P-256' } })

export function wazzupFetch(url: string | URL, options: RequestInit = {}) {
  const request = { ...options, dispatcher }
  return fetch(url, request)
}
