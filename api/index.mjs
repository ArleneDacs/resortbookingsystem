import { handler } from '../server/neon-app.mjs'

export default async function apiHandler(req, res) {
  const url = new URL(req.url || '/', 'http://localhost')
  const route = url.searchParams.get('__route')
  if (route) {
    url.searchParams.delete('__route')
    req.url = `/api/${route}${url.search ? `?${url.searchParams.toString()}` : ''}`
  }
  return handler(req, res)
}
