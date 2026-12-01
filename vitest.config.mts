import { defineConfig } from 'vitest/config'

// Testes da lógica da aba Build (src/app/core/build e o processo principal em electron-src); o resto do app não usa vitest.
export default defineConfig({ test: { include: ['src/app/core/build/**/*.test.ts', 'electron-src/**/*.test.ts'] } })
