import { readFileSync, writeFileSync } from 'node:fs'

// @astrojs/vercel 7 falls back to Node 18 when building on Node 26.
const file = '.vercel/output/functions/_render.func/.vc-config.json'
const config = JSON.parse(readFileSync(file, 'utf8'))
const { engines } = JSON.parse(readFileSync('package.json', 'utf8'))
const runtime = `nodejs${engines.node}`
if (config.runtime !== runtime) {
  config.runtime = runtime
  writeFileSync(file, JSON.stringify(config, null, 2))
}
console.log('Vercel SSR runtime', runtime)
