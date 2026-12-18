import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { useStage } from "./useStage";
import { createAvatar, type AvatarHandle, type AvatarPreview } from "../three/avatar";
import {
  ACCENTS, BOTTOMS, BOTTOM_COLOURS, BUILDS, FACE_STYLES, HAIR_COLOURS, HAIR_STYLES, OUTERWEAR, OUTER_COLOURS, OUTFITS, PERSONAS, PERSONA_PRESETS,
  SHOES, SHOE_COLOURS, SKIN_TONES, TOPS, normalizeAvatar, randomAvatar, type Avatar,
} from "../lib/prefs";

const LABELS: Record<string, string> = {
  male: "Male persona", female: "Female persona", jacket: "Jacket", hoodie: "Hoodie", afro: "Short afro", ponytail: "Braided ponytail", none: "None", tee: "T-shirt", crop: "Crop top", polo: "Polo",
  cargo: "Cargo trousers", jeans: "Jeans", joggers: "Joggers", hightop: "High-tops", sneaker: "Sneakers", gesture: "Gesture",
};
const label = (v: string) => LABELS[v] ?? v;
const ACCESSORIES = [["glasses", "Glasses"], ["cap", "Cap"], ["watch", "Watch"], ["earrings", "Earrings"], ["bag", "Bag"]] as const;
const PREVIEWS: AvatarPreview[] = ["idle", "walk", "talk", "gesture", "dance"];
const chipOn = "border-[var(--hq-brand)]/70 text-[var(--hq-paper)]";

function Swatches({ label, values, value, onChange }: { label: string; values: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <fieldset>
      <legend className="label">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {values.map((c) => <button type="button" key={c} aria-label={`${label} ${c}`} aria-pressed={value === c} onClick={() => onChange(c)} className={`h-7 w-7 rounded-full border-2 ${value === c ? "border-[var(--hq-brand)]" : "border-[var(--hq-line)]"}`} style={{ background: c }} />)}
      </div>
    </fieldset>
  );
}
function Options<T extends string>({ label: legend, values, value, onChange }: { label: string; values: readonly T[]; value: T; onChange: (v: T) => void }) {
  return (
    <fieldset>
      <legend className="label">{legend}</legend>
      <div className="flex flex-wrap gap-1.5">
        {values.map((v) => <button type="button" key={v} aria-pressed={value === v} onClick={() => onChange(v)} className={`chip capitalize ${value === v ? chipOn : ""}`}>{label(v)}</button>)}
      </div>
    </fieldset>
  );
}
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 border-t border-[var(--hq-line)] pt-3.5 first:border-t-0 first:pt-0">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--hq-mist)]">{title}</h3>
      {children}
    </section>
  );
}

/** Pick a persona, then dress and style it, with a live animated 3D preview. */
export function AvatarEditor({ name, avatar: raw, onChange }: { name: string; avatar: Avatar; onChange: (a: Avatar) => void }) {
  const avatar = normalizeAvatar(raw);
  const [preview, setPreview] = useState<AvatarPreview>("idle");
  const previewRef = useRef(preview); previewRef.current = preview;
  const latest = useRef({ avatar, name }); latest.current = { avatar, name };
  const handle = useRef<{ set: (a: Avatar, n: string) => void; play: (m: AvatarPreview) => void } | null>(null);
  const { ref, error } = useStage((stage) => {
    stage.scene.background = new THREE.Color("#11141a");
    stage.scene.add(new THREE.HemisphereLight("#ffffff", "#30281f", 1.25));
    const key = new THREE.DirectionalLight("#fff1dc", 2.2); key.position.set(-1.6, 3, -3); stage.scene.add(key);
    const rim = new THREE.DirectionalLight("#7fa8ff", 1.1); rim.position.set(2, 2, 3); stage.scene.add(rim);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(0.9, 48), new THREE.MeshStandardMaterial({ color: "#1d2129" })); floor.rotation.x = -Math.PI / 2; stage.scene.add(floor);
    // The character faces -Z, so the camera stands in front of it on that side.
    stage.camera.fov = 34; stage.camera.near = 0.05; stage.camera.position.set(0, 1.12, -4.1); stage.camera.lookAt(0, 0.93, 0); stage.camera.updateProjectionMatrix();
    let cur: AvatarHandle | null = null;
    const pivot = new THREE.Group(); stage.scene.add(pivot);
    const mine = {
      set: (a: Avatar, n: string) => { if (cur) { pivot.remove(cur.group); cur.dispose(); } cur = createAvatar(a, n || "You", "", { seated: false, detail: stage.profile.lowPower ? "low" : "high" }); cur.setTagVisible(false); cur.preview(previewRef.current); pivot.add(cur.group); },
      play: (m: AvatarPreview) => cur?.preview(m),
    };
    handle.current = mine;
    mine.set(latest.current.avatar, latest.current.name);
    stage.onFrame((dt, t) => { pivot.rotation.y = Math.sin(t * 0.45) * 0.75; cur?.update(dt, stage.camera); });
    // a stage that was replaced (remount, quality change) is cleaned up late and must not clear its successor's handle
    return () => { if (handle.current === mine) handle.current = null; };
  });
  const key = JSON.stringify(avatar);
  useEffect(() => { handle.current?.set(avatar, name); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { handle.current?.play(preview); }, [preview]);
  const set = <K extends keyof Avatar>(k: K, v: Avatar[K]) => onChange({ ...avatar, [k]: v });
  return (
    <div className="grid gap-5 sm:grid-cols-[240px_1fr]">
      <div className="sm:sticky sm:top-4 sm:self-start">
        <div className="relative h-80 overflow-hidden rounded-xl border border-[var(--hq-line)] sm:h-[26rem]">
          <div ref={ref} className="absolute inset-0" aria-label="Character preview" role="img" />
          {error && <div className="grid h-full place-items-center text-xs text-[var(--hq-mist)]">Preview unavailable</div>}
        </div>
        <fieldset className="mt-2.5">
          <legend className="label">Preview animation</legend>
          <div className="flex flex-wrap gap-1.5">
            {PREVIEWS.map((m) => <button type="button" key={m} aria-pressed={preview === m} onClick={() => setPreview(m)} className={`chip capitalize ${preview === m ? chipOn : ""}`}>{m}</button>)}
          </div>
        </fieldset>
      </div>
      <div className="space-y-3.5">
        <Section title="Character">
          <div className="grid grid-cols-2 gap-2">
            {PERSONAS.map((p) => (
              <button type="button" key={p} aria-pressed={avatar.persona === p} onClick={() => onChange({ ...PERSONA_PRESETS[p] })} className={`rounded-xl border px-3 py-2.5 text-left text-sm ${avatar.persona === p ? "border-[var(--hq-brand)] text-[var(--hq-paper)]" : "border-[var(--hq-line)] text-[var(--hq-mist)]"}`}>
                <span className="block font-medium">{label(p)}</span>
                <span className="block text-[11px] opacity-80">{p === "male" ? "178 cm · short afro" : "165 cm · braids"}</span>
              </button>
            ))}
          </div>
          <Swatches label="Skin tone" values={SKIN_TONES} value={avatar.skin} onChange={(v) => set("skin", v)} />
          <Options label="Face style" values={FACE_STYLES} value={avatar.face} onChange={(v) => set("face", v)} />
          <Options label="Body type" values={BUILDS} value={avatar.build} onChange={(v) => set("build", v)} />
        </Section>
        <Section title="Hair">
          <Options label="Hairstyle" values={HAIR_STYLES} value={avatar.hairStyle} onChange={(v) => set("hairStyle", v)} />
          <Swatches label="Hair colour" values={HAIR_COLOURS} value={avatar.hair} onChange={(v) => set("hair", v)} />
        </Section>
        <Section title="Clothes">
          <Options label="Jacket or hoodie" values={OUTERWEAR} value={avatar.outer} onChange={(v) => set("outer", v)} />
          {avatar.outer !== "none" && <Swatches label={`${label(avatar.outer)} colour`} values={OUTER_COLOURS} value={avatar.outerColor} onChange={(v) => set("outerColor", v)} />}
          <Options label="Top" values={TOPS} value={avatar.top} onChange={(v) => set("top", v)} />
          <Swatches label="Top colour" values={OUTFITS} value={avatar.outfit} onChange={(v) => set("outfit", v)} />
          <Options label="Bottoms" values={BOTTOMS} value={avatar.bottoms} onChange={(v) => set("bottoms", v)} />
          <Swatches label="Bottoms colour" values={BOTTOM_COLOURS} value={avatar.bottomColor} onChange={(v) => set("bottomColor", v)} />
          <Options label="Shoes" values={SHOES} value={avatar.shoes} onChange={(v) => set("shoes", v)} />
          <Swatches label="Shoe colour" values={SHOE_COLOURS} value={avatar.shoeColor} onChange={(v) => set("shoeColor", v)} />
          <Swatches label="Trim colour" values={ACCENTS} value={avatar.accent} onChange={(v) => set("accent", v)} />
        </Section>
        <Section title="Accessories">
          <div className="flex flex-wrap gap-1.5">
            {ACCESSORIES.map(([k, text]) => <button type="button" key={k} aria-pressed={avatar[k]} onClick={() => set(k, !avatar[k])} className={`chip ${avatar[k] ? chipOn : ""}`}>{text}</button>)}
          </div>
        </Section>
        <button type="button" className="btn-ghost !py-1.5 text-xs" onClick={() => onChange(randomAvatar())}>🎲 Surprise me</button>
      </div>
    </div>
  );
}
