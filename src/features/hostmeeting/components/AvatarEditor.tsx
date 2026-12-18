import { useEffect, useRef } from "react";
import * as THREE from "three";
import { useStage } from "./useStage";
import { createAvatar, type AvatarHandle } from "../three/avatar";
import { ACCENTS, HAIR_COLOURS, HAIR_STYLES, OUTFITS, SKIN_TONES, randomAvatar, type Avatar } from "../lib/prefs";

function Swatches({ label, values, value, onChange }: { label: string; values: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <fieldset>
      <legend className="label">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {values.map((c) => <button type="button" key={c} aria-label={`${label} ${c}`} aria-pressed={value === c} onClick={() => onChange(c)} className={`h-7 w-7 rounded-full border-2 ${value === c ? "border-[var(--hq-brand)]" : "border-transparent"}`} style={{ background: c }} />)}
      </div>
    </fieldset>
  );
}
function Options<T extends string>({ label, values, value, onChange }: { label: string; values: readonly T[]; value: T; onChange: (v: T) => void }) {
  return (
    <fieldset>
      <legend className="label">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {values.map((v) => <button type="button" key={v} aria-pressed={value === v} onClick={() => onChange(v)} className={`chip capitalize ${value === v ? "border-[var(--hq-brand)]/70 text-[var(--hq-paper)]" : ""}`}>{v}</button>)}
      </div>
    </fieldset>
  );
}

/** Avatar customisation with a live, rotating 3D preview. */
export function AvatarEditor({ name, avatar, onChange }: { name: string; avatar: Avatar; onChange: (a: Avatar) => void }) {
  const handle = useRef<{ set: (a: Avatar, n: string) => void } | null>(null);
  const { ref, error } = useStage((stage) => {
    stage.scene.background = new THREE.Color("#11141a");
    stage.scene.add(new THREE.HemisphereLight("#ffffff", "#30281f", 1.2));
    const key = new THREE.DirectionalLight("#fff1dc", 2); key.position.set(2, 3, -3); stage.scene.add(key);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(0.9, 48), new THREE.MeshStandardMaterial({ color: "#1d2129" })); floor.rotation.x = -Math.PI / 2; stage.scene.add(floor);
    stage.camera.position.set(0, 1.25, -2.4); stage.camera.lookAt(0, 0.95, 0); stage.camera.near = 0.05; stage.camera.updateProjectionMatrix();
    let cur: AvatarHandle | null = null;
    const pivot = new THREE.Group(); stage.scene.add(pivot);
    handle.current = { set: (a, n) => { if (cur) { pivot.remove(cur.group); cur.dispose(); } cur = createAvatar(a, n || "You", "", { seated: false }); pivot.add(cur.group); } };
    handle.current.set(avatar, name);
    stage.onFrame((dt, t) => { pivot.rotation.y = Math.PI + Math.sin(t * 0.5) * 0.6; cur?.update(dt, stage.camera); });
  });
  useEffect(() => { handle.current?.set(avatar, name); }, [avatar, name]);
  const set = <K extends keyof Avatar>(k: K, v: Avatar[K]) => onChange({ ...avatar, [k]: v });
  return (
    <div className="grid gap-5 sm:grid-cols-[200px_1fr]">
      <div className="relative h-60 overflow-hidden rounded-xl border border-[var(--hq-line)] sm:h-auto">
        <div ref={ref} className="absolute inset-0" aria-label="Avatar preview" role="img" />
        {error && <div className="grid h-full place-items-center text-xs text-[var(--hq-mist)]">Preview unavailable</div>}
      </div>
      <div className="space-y-3.5">
        <Swatches label="Skin tone" values={SKIN_TONES} value={avatar.skin} onChange={(v) => set("skin", v)} />
        <Options label="Hair" values={HAIR_STYLES} value={avatar.hairStyle} onChange={(v) => set("hairStyle", v)} />
        <Swatches label="Hair colour" values={HAIR_COLOURS} value={avatar.hair} onChange={(v) => set("hair", v)} />
        <Options label="Attire" values={["suit", "blazer", "casual", "dress"] as const} value={avatar.attire} onChange={(v) => set("attire", v)} />
        <Swatches label="Outfit colour" values={OUTFITS} value={avatar.outfit} onChange={(v) => set("outfit", v)} />
        <Swatches label="Accent" values={ACCENTS} value={avatar.accent} onChange={(v) => set("accent", v)} />
        <Options label="Build" values={["slim", "regular", "broad"] as const} value={avatar.build} onChange={(v) => set("build", v)} />
        <button type="button" className="btn-ghost !py-1.5 text-xs" onClick={() => onChange(randomAvatar())}>🎲 Surprise me</button>
      </div>
    </div>
  );
}
