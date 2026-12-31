// Trees, shrubs, palms and grass. Every plant is an instance of a small shared shape.
import * as THREE from 'three'
import type { SolidGrid } from '../city/collision'
import type { City } from '../city/types'
import { painted, rng } from './geometry'
import { leaf } from './materials'

const at = (g: THREE.BufferGeometry, x: number, y: number, z: number) => g.translate(x, y, z)
/** A leafy mass pushed in and out by noise, so no crown is a perfect ball. */
function crown(r: number, x: number, y: number, z: number, flat: number, seed: number, detail = 1) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, n = g.attributes.normal, bump = (a: number, b: number, c: number) => Math.sin(a * 5.1 + seed) * Math.sin(b * 4.3 + seed * 2.1) * Math.sin(c * 5.7 + seed * 1.3)
  for (let i = 0; i < p.count; i++) { const a = p.getX(i), b = p.getY(i), c = p.getZ(i), k = r * (1 + 0.34 * bump(a, b, c)); p.setXYZ(i, a * k, b * k * flat, c * k); const l = Math.hypot(a, b / flat, c); n.setXYZ(i, a / l, b / flat / l, c / l) }
  return at(g, x, y, z)
}
const trunk = (r: number, h: number, lean = 0) => { const g = new THREE.CylinderGeometry(r * 0.62, r, h, 5); if (lean) g.rotateZ(lean); return at(g, 0, h / 2, 0) }
export const PLANTS = {
  broad: () => painted([[trunk(0.27, 3.2), '#6b4f38'], [crown(2.15, 0, 4.6, 0, 0.86, 1), '#47743a'], [crown(1.5, 1.25, 4, 0.5, 0.8, 5), '#5c8a45'], [crown(1.45, -1.05, 4.2, -0.7, 0.8, 9), '#54803f']]),
  jacaranda: () => painted([[trunk(0.24, 3.4), '#5f4a3c'], [crown(2.1, 0.2, 4.9, 0, 0.66, 3), '#8468bd'], [crown(1.55, 1.5, 4.3, -0.4, 0.6, 7), '#a18ad4'], [crown(1.5, -1.3, 4.4, 0.6, 0.6, 4), '#9179c8']]),
  acacia: () => painted([[trunk(0.22, 4.3, 0.07), '#6f5a43'], [crown(3.1, 0.2, 5, 0, 0.23, 2), '#5d7f3c'], [crown(2, 1.9, 4.5, 0.8, 0.22, 6), '#6f9147'], [crown(1.9, -1.7, 4.6, -0.7, 0.22, 8), '#668843']]),
  cypress: () => painted([[trunk(0.16, 1), '#5e4a37'], [crown(1.05, 0, 3.1, 0, 2.6, 4), '#2f5a38'], [crown(0.62, 0, 5.4, 0, 2.2, 2), '#3a6841']]),
  shrub: () => painted([[crown(0.75, 0, 0.5, 0, 0.8, 2, 1), '#4c7a3c'], [crown(0.5, 0.6, 0.38, 0.25, 0.8, 5, 0), '#6a9450'], [crown(0.45, -0.5, 0.36, -0.3, 0.8, 7, 0), '#5a8445']]),
  palm: () => {
    const parts: [THREE.BufferGeometry, string][] = [[trunk(0.26, 7.6, 0.05), '#8a7355']]
    for (let i = 0; i < 9; i++) { // each frond is a folded strip that droops
      const g = new THREE.PlaneGeometry(0.75, 3.6, 2, 4), p = g.attributes.position; for (let j = 0; j < p.count; j++) { const x = p.getX(j), s = (p.getY(j) + 1.8) / 3.6; p.setXYZ(j, x * (1 - s * 0.75), 0.5 * s - 1.9 * s * s - Math.abs(x) * 0.35, s * 3.4) }
      g.computeVertexNormals(); const both = g.clone(); both.index!.array.reverse(); g.rotateY((i / 9) * 6.283 + (i % 2) * 0.2); both.rotateY((i / 9) * 6.283 + (i % 2) * 0.2); parts.push([at(g, -0.37, 7.6, 0), i % 2 ? '#5c8a3f' : '#4a7738'], [at(both, -0.37, 7.6, 0), '#456f35'])
    }
    return painted(parts)
  },
} as const
export type Plant = keyof typeof PLANTS
/** Which plant grows here. The same spot always gets the same plant. */
export function plantFor(place: 'street' | 'park' | 'coast', r: number): Plant {
  if (place === 'coast') return r < 0.8 ? 'palm' : 'shrub'
  if (place === 'street') return r < 0.52 ? 'broad' : r < 0.82 ? 'jacaranda' : r < 0.93 ? 'cypress' : 'shrub'
  return r < 0.34 ? 'broad' : r < 0.52 ? 'acacia' : r < 0.66 ? 'jacaranda' : r < 0.76 ? 'cypress' : 'shrub'
}

/** Grass round the player, in parks only. One draw call; the blades are placed again only after a few steps. */
export function buildGrass(city: City, solids: SolidGrid, greens: SolidGrid, roads: SolidGrid, count: number) {
  const blades: number[] = [], nor: number[] = [], col: number[] = [], r = rng(31)
  for (let i = 0; i < 5; i++) { const a = r() * 6.28, x = (r() - 0.5) * 0.5, z = (r() - 0.5) * 0.5, h = 0.2 + r() * 0.2, w = 0.035, dx = Math.cos(a) * w, dz = Math.sin(a) * w; blades.push(x - dx, 0, z - dz, x + dx, 0, z + dz, x + (r() - 0.5) * 0.16, h, z + (r() - 0.5) * 0.16); for (let j = 0; j < 3; j++) { nor.push(0, 1, 0); const k = j === 2 ? 1 : 0.55; col.push(0.13 * k, 0.27 * k, 0.07 * k) } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(blades, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  const mat = leaf.clone(); mat.side = THREE.DoubleSide; mat.onBeforeCompile = leaf.onBeforeCompile; mat.customProgramCacheKey = leaf.customProgramCacheKey
  const o = new THREE.InstancedMesh(g, mat, Math.max(1, count)); o.frustumCulled = false; o.count = 0; o.userData.noShadow = true; o.receiveShadow = true
  const STEP = 0.62, reach = Math.sqrt((count * STEP * STEP) / Math.PI), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3()
  const hash = (i: number, j: number) => { let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 }
  let cx = Infinity, cz = Infinity, limit = count
  return {
    mesh: o, thin() { limit = Math.floor(count / 3); cx = Infinity },
    follow(x: number, z: number) {
      if (!count || Math.hypot(x - cx, z - cz) < 5) return; cx = x; cz = z; let n = 0
      if (greens.nearest(x, z, reach) || greens.inside(x, z)) {
        const i0 = Math.floor((x - reach) / STEP), i1 = Math.ceil((x + reach) / STEP), j0 = Math.floor((z - reach) / STEP), j1 = Math.ceil((z + reach) / STEP)
        for (let i = i0; i <= i1 && n < limit; i++) for (let j = j0; j <= j1 && n < limit; j++) {
          const h = hash(i, j), px = (i + h) * STEP, pz = (j + hash(j, i)) * STEP, d = Math.hypot(px - x, pz - z); if (d > reach || !greens.inside(px, pz) || roads.inside(px, pz) || solids.inside(px, pz)) continue
          const k = (0.7 + h * 0.8) * Math.min(1, (reach - d) / 5); o.setMatrixAt(n++, m.compose(p.set(px, 0.02, pz), q.setFromAxisAngle(up, h * 6.28), s.set(1.2, k, 1.2)))
        }
      }
      o.count = n; o.visible = n > 0; o.instanceMatrix.needsUpdate = true
    },
  }
}
