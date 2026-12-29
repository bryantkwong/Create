#!/usr/bin/env node
/**
 * The viewer's stress test from the command line, on a setup saved by the viewer or written by hand.
 *
 *   node tools/stress.mjs <test.json> [--stl part.stl] [--mode solid] [--kg 2] [--cells 45000] [--json out.json]
 *
 * test.json is a file from scratch/viewer/<product>/<project>/<revision>/stress-*.json, or { "file": "projects/…/part.stl", "setup": {…} }.
 * Needs Node 22.18 or newer. The result is an estimate: the output lists what it leaves out.
 */
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { parseStl } from '../viewer/src/lib/stress/mesh.ts'
import { MODES, runStress } from '../viewer/src/lib/stress/solve.ts'

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: { stl: { type: 'string' }, mode: { type: 'string' }, kg: { type: 'string' }, cells: { type: 'string' }, json: { type: 'string' } },
})
try {
  if (positionals.length !== 1) throw new Error('Give one saved test. See the top of tools/stress.mjs.')
  const saved = JSON.parse(fs.readFileSync(positionals[0], 'utf8'))
  const setup = saved.setup
  if (!setup) throw new Error('That file has no "setup"')
  if (opt.mode) {
    if (!MODES[opt.mode]) throw new Error(`Modes: ${Object.keys(MODES).join(', ')}`)
    setup.print = { mode: opt.mode, wall: MODES[opt.mode].wall, core: MODES[opt.mode].core }
  }
  if (opt.kg) setup.load.kg = Number(opt.kg)
  const root = path.resolve(import.meta.dirname, '..')
  const stl = opt.stl ? path.resolve(opt.stl) : path.resolve(root, saved.mesh ?? saved.file)
  const raw = fs.readFileSync(stl)
  let last = ''
  const { result } = runStress(
    parseStl(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)),
    setup,
    (share, text) => {
      const line = `${Math.floor(share * 10) * 10}% ${text}`
      if (process.stderr.isTTY && line !== last) process.stderr.write(`\r\x1b[K${(last = line)}`)
    },
    opt.cells ? Number(opt.cells) : undefined,
  )
  if (process.stderr.isTTY) process.stderr.write('\r\x1b[K')
  const f = result.fine
  console.log(`${path.basename(stl)}, ${setup.load.kg} kg, ${MODES[setup.print.mode].label}`)
  console.log(result.settled ? `Estimated margin: ${result.margin.toFixed(1)} times` : `NOT SETTLED: the two grids differ by ${Math.round(result.disagreement * 100)}%, so there is no margin to quote`)
  console.log(`Stress along the layers ${f.along.toFixed(1)} of ${setup.limits.along} MPa at ${f.alongAt.join(', ')}`)
  console.log(`Stress across the layers ${f.across.toFixed(1)} of ${setup.limits.across} MPa at ${f.acrossAt.join(', ')}`)
  console.log(`Coarse grid: ${result.coarse.along.toFixed(1)} and ${result.coarse.across.toFixed(1)} MPa`)
  console.log(`The load moves ${f.loadMovement.toFixed(2)} mm, ${f.cells} cells of ${f.cell.toFixed(2)} mm`)
  f.reactions.forEach((r, i) => console.log(`Support ${i + 1} (${setup.supports[i].kind}) pushes back ${r.map((v) => v.toFixed(1)).join(', ')} N`))
  console.log(`Left out: ${result.leftOut.join('; ')}`)
  if (opt.json) fs.writeFileSync(opt.json, JSON.stringify({ ...saved, setup, result }, null, 1))
} catch (e) {
  console.error(`Error: ${e.message}`)
  process.exit(1)
}
