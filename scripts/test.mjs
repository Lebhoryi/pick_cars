import { build } from 'esbuild'
import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const filters = process.argv.slice(2)
const tests = readdirSync('tests').filter(name => name.endsWith('.test.ts') &&
  (!filters.length || filters.some(filter => name.includes(filter))))
if (!tests.length) throw new Error('未找到匹配的测试文件')
const { outputFiles } = await build({
  stdin: { contents: tests.map(name => `import './tests/${name}'`).join('\n'), resolveDir: process.cwd() },
  alias: { '@': resolve('src') }, define: { 'import.meta.env.BASE_URL': '"./"' },
  bundle: true, write: false, platform: 'node', format: 'esm', sourcemap: 'inline',
})
const result = spawnSync(process.execPath, ['--enable-source-maps', '--input-type=module'], {
  input: outputFiles[0].contents, stdio: ['pipe', 'inherit', 'inherit'],
})
if (result.error) throw result.error
process.exitCode = result.status ?? 1
