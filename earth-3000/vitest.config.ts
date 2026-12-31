import { defineConfig } from 'vitest/config'
// The server functions import npm: packages for Deno; the tests run them with the same packages from node_modules.
export default defineConfig({ resolve: { alias: [{ find: /^npm:(@?[^@]+)@\d+$/, replacement: '$1' }] }, test: { include: ['tests/**/*.test.ts'], testTimeout: 60_000, hookTimeout: 240_000, fileParallelism: false } })
