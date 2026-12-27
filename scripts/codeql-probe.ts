// Throwaway: proves that CodeQL blocks a real weakness. Never merged.
import { exec } from 'node:child_process'
import { createServer } from 'node:http'

createServer((request, response) => {
  const name = new URL(request.url ?? '/', 'http://localhost').searchParams.get('name')
  exec(`ls ${name}`, (_error, out) => response.end(out))
})
