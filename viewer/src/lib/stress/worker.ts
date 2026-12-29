import { runStress, type Setup } from './solve.ts'

/** Runs the stress test off the page's main thread. Cancel it by ending the worker. */
self.onmessage = (e: MessageEvent<{ pos: Float32Array; setup: Setup }>) => {
  let last = 0
  try {
    const { result, field } = runStress(e.data.pos, e.data.setup, (share, text) => {
      if (performance.now() - last < 100) return
      last = performance.now()
      self.postMessage({ share, text })
    })
    self.postMessage({ result, field }, { transfer: [field.pos.buffer, field.move.buffer, field.load.buffer] })
  } catch (err) {
    self.postMessage({ error: (err as Error).message })
  }
}
