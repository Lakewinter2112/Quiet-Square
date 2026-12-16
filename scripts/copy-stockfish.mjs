import { copyFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const source = join(root, 'node_modules', 'stockfish', 'bin')
const destination = join(root, 'public', 'engine')
const files = [
  'stockfish-19-lite-single.js',
  'stockfish-19-lite-single.wasm',
]

await mkdir(destination, { recursive: true })
await Promise.all(files.map((file) => copyFile(join(source, file), join(destination, file))))
await copyFile(join(root, 'node_modules', 'stockfish', 'Copying.txt'), join(destination, 'Stockfish-LICENSE.txt'))