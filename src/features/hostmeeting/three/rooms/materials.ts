import * as THREE from "three";
import type { RoomStyle } from "../../data/rooms";

export interface StyleKit {
  floor: THREE.Material; wall: THREE.Material; accentWall: THREE.Material; ceiling: THREE.Material;
  table: THREE.Material; tableEdge: THREE.Material; chair: THREE.Material; chairFrame: THREE.Material;
  glass: THREE.Material; trim: THREE.Material; light: THREE.Material; lightColor: string; ambient: number; windowWall: boolean;
}

function woodTexture(base: string, grain: string) {
  const c = document.createElement("canvas"); c.width = 256; c.height = 256; const x = c.getContext("2d")!;
  x.fillStyle = base; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 70; i++) { x.strokeStyle = grain; x.globalAlpha = 0.08 + Math.random() * 0.12; x.lineWidth = 1 + Math.random() * 2; x.beginPath(); const y = Math.random() * 256; x.moveTo(0, y); x.bezierCurveTo(80, y + Math.random() * 10 - 5, 170, y + Math.random() * 10 - 5, 256, y); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.repeat.set(2, 1); return t;
}
function tileTexture(base: string, line: string, n = 4) {
  const c = document.createElement("canvas"); c.width = c.height = 256; const x = c.getContext("2d")!;
  x.fillStyle = base; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 400; i++) { x.fillStyle = `rgba(255,255,255,${Math.random() * 0.03})`; x.fillRect(Math.random() * 256, Math.random() * 256, 3, 3); }
  x.strokeStyle = line; x.lineWidth = 1.2; for (let i = 0; i <= n; i++) { x.beginPath(); x.moveTo((i * 256) / n, 0); x.lineTo((i * 256) / n, 256); x.moveTo(0, (i * 256) / n); x.lineTo(256, (i * 256) / n); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function styleKit(style: RoomStyle, size: [number, number, number]): StyleKit {
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  const floorTex = (t: THREE.Texture) => { t.repeat.set(size[0] / 2.4, size[1] / 2.4); return t; };
  const glass = new THREE.MeshPhysicalMaterial({ color: "#b8cad6", metalness: 0, roughness: 0.05, transmission: 0, transparent: true, opacity: 0.18, depthWrite: false });
  const light = new THREE.MeshBasicMaterial({ color: "#fff6e6", toneMapped: false });
  const steel = std({ color: "#2b2f36", metalness: 0.8, roughness: 0.35 });
  const brass = std({ color: "#b8913d", metalness: 0.9, roughness: 0.3 });
  switch (style) {
    case "wood": return { floor: std({ map: floorTex(woodTexture("#3b2a1e", "#140c06")), roughness: 0.45 }), wall: std({ color: "#d9d2c5", roughness: 0.9 }), accentWall: std({ map: woodTexture("#5a3c26", "#1c110a"), roughness: 0.6 }), ceiling: std({ color: "#e9e5de" }), table: std({ map: woodTexture("#4a2f1c", "#160c05"), roughness: 0.25, metalness: 0.05 }), tableEdge: brass, chair: std({ color: "#2b2522", roughness: 0.55 }), chairFrame: brass, glass, trim: brass, light, lightColor: "#ffe2b8", ambient: 0.55, windowWall: true };
    case "glass": return { floor: std({ map: floorTex(tileTexture("#d8d6d2", "#bcb9b4")), roughness: 0.25 }), wall: std({ color: "#f1f1ef", roughness: 0.8 }), accentWall: std({ color: "#20252d", roughness: 0.5 }), ceiling: std({ color: "#f6f6f4" }), table: std({ color: "#f3f3f1", roughness: 0.15, metalness: 0.1 }), tableEdge: steel, chair: std({ color: "#e7e4de", roughness: 0.6 }), chairFrame: steel, glass, trim: steel, light, lightColor: "#f4f7ff", ambient: 0.8, windowWall: true };
    case "tech": return { floor: std({ map: floorTex(tileTexture("#1a1e25", "#2a303a", 2)), roughness: 0.35, metalness: 0.2 }), wall: std({ color: "#232831", roughness: 0.7 }), accentWall: std({ color: "#15191f", roughness: 0.4, metalness: 0.4 }), ceiling: std({ color: "#1a1d23" }), table: std({ color: "#121418", roughness: 0.2, metalness: 0.5 }), tableEdge: std({ color: "#6fb3a8", emissive: "#2f6b62", emissiveIntensity: 0.6 }), chair: std({ color: "#2e333c", roughness: 0.5 }), chairFrame: steel, glass, trim: std({ color: "#6fb3a8", emissive: "#6fb3a8", emissiveIntensity: 0.4 }), light, lightColor: "#dfe9ff", ambient: 0.45, windowWall: false };
    case "warm": return { floor: std({ map: floorTex(woodTexture("#8a6a4a", "#3d2a18")), roughness: 0.55 }), wall: std({ color: "#e6dccb", roughness: 0.95 }), accentWall: std({ map: woodTexture("#9b7550", "#4a321c"), roughness: 0.7 }), ceiling: std({ color: "#efe8dc" }), table: std({ map: woodTexture("#a07a52", "#4a321c"), roughness: 0.4 }), tableEdge: std({ color: "#6b4c30" }), chair: std({ color: "#7b5a3f", roughness: 0.7 }), chairFrame: std({ color: "#3a2a1e" }), glass, trim: std({ color: "#6b4c30" }), light, lightColor: "#ffd9a8", ambient: 0.6, windowWall: true };
    case "theatre": return { floor: std({ color: "#2a1d22", roughness: 0.95 }), wall: std({ color: "#1d1a1f", roughness: 0.9 }), accentWall: std({ color: "#3b2630", roughness: 0.8 }), ceiling: std({ color: "#121014" }), table: std({ color: "#1c1c20" }), tableEdge: brass, chair: std({ color: "#5b2333", roughness: 0.7 }), chairFrame: std({ color: "#1a1a1e" }), glass, trim: brass, light, lightColor: "#ffe7c4", ambient: 0.35, windowWall: false };
    default: return { floor: std({ map: floorTex(tileTexture("#bdb8af", "#aaa49a", 2)), roughness: 0.6 }), wall: std({ color: "#ecebe7", roughness: 0.9 }), accentWall: std({ color: "#3a3f4b", roughness: 0.7 }), ceiling: std({ color: "#f2f1ee" }), table: std({ color: "#d9d5cd", roughness: 0.4 }), tableEdge: steel, chair: std({ color: "#3a3f4b", roughness: 0.6 }), chairFrame: steel, glass, trim: steel, light, lightColor: "#fff4e4", ambient: 0.7, windowWall: true };
  }
}
