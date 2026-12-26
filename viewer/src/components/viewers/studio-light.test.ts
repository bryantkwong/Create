import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { boxMatrix, initialLook, MAX_BOXES, sameRig } from './studio-light'

// The key and top lights of the Pikmin studio scenes, as blend_web.py writes them.
const key = { name: 'Key', color: [1, 0.96, 0.9], position: [-0.55, 0.55, 0.45], direction: [0.643451, -0.555707, -0.52646], width: 0.7, height: 0.7, radiance: 14.29 }
const top = { name: 'Top', color: [1, 1, 1], position: [0, 0.9, 0], direction: [0, -1, 0], width: 0.8, height: 0.8, radiance: 2.49 }
const centre = new THREE.Vector3(0, 0.1, 0)

describe('studio rig', () => {
  it('puts the softboxes back where the file has them', () => {
    for (const azimuth of [0, 0.7, -2]) {
      const look = initialLook([key, top], centre, azimuth)
      expect(look.count).toBe(2)
      for (const [i, l] of [key, top].entries()) {
        const m = boxMatrix(look.boxes[i], 0, azimuth, 0)
        const at = new THREE.Vector3().setFromMatrixPosition(m)
        const dir = new THREE.Vector3(0, 0, -1).transformDirection(m)
        expect(at.distanceTo(new THREE.Vector3().fromArray(l.position))).toBeLessThan(0.01) // angles are whole degrees
        expect(dir.dot(new THREE.Vector3().fromArray(l.direction))).toBeGreaterThan(0.9999)
      }
    }
  })

  it('offers spare softboxes at separate angles', () => {
    const { boxes } = initialLook([key, top], centre, 0)
    expect(boxes).toHaveLength(MAX_BOXES)
    const angles = boxes.filter((b) => b.name !== 'Top').map((b) => b.angle)
    expect(new Set(angles).size).toBe(angles.length)
  })

  it('turns to the camera\'s right and stays above the floor', () => {
    const look = initialLook([key], centre, 0)
    const right = new THREE.Vector3().setFromMatrixPosition(boxMatrix({ ...look.boxes[0], angle: 90, height: 0 }, 0, 0, 0))
    expect(right.x).toBeGreaterThan(0.5)
    expect(right.y).toBeGreaterThanOrEqual(0.35)
  })

  it('compares rigs by value', () => {
    const look = initialLook([key], centre, 0)
    expect(sameRig(look, { ...structuredClone(look), wall: '#ff0000' })).toBe(true)
    expect(sameRig(look, { ...look, count: 3 })).toBe(false)
  })
})
