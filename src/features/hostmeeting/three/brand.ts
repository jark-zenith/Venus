/** Venus palette read by the 3D scenes when they build textures. Static, so the scene code has no storage dependency. */
export interface Theme { name: string; blue: string; red: string; silver: string; white: string; ink: string; accent: "blue" | "red"; }

export const brand: Theme = { name: "Venus Signature", blue: "#1f6fff", red: "#e0263a", silver: "#c3cad4", white: "#f6f8fb", ink: "#070b14", accent: "blue" };
