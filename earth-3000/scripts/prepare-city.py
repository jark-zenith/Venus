#!/usr/bin/env python3
"""Turns the OpenStreetMap Nairobi extract into Venus City's compact, name-free city file.

usage: prepare-city.py <nairobi.json> <output.json> <coast.json>
Coordinates are metres: x = east, z = south. Building names are dropped on purpose;
each building gets a permanent ID derived from its position, so it can be sold and named later.
"""
import json, math, hashlib, sys
src, out = sys.argv[1:3]
d = json.load(open(src))
CENTRE, RADIUS = (-150, -50), 900        # the first, fully detailed district
# Original landmarks: id, x, z, clear radius. Buildings inside the radius make way for them.
LANDMARKS = [("venus-tower", -645.5, 586, 66), ("tech-house", -300, -40, 50), ("pruden-industries", -500, -600, 60),
             ("teravex-labs", -60, 470, 172), ("artir-networks", 240, -280, 66), ("kito-exchange", -500, 460, 40), ("deon-industries", 170, 870, 192)]
HUB_RING = 183  # the mobility hub road around Deon Industries; streets that met the site now end on it
CITY = 2950  # metres of real street grid kept; farms, hills, harbour and airport zones lie beyond it
COAST = json.load(open(sys.argv[3]))     # [[x, z], ...] from plan/make_plan.py
def on_land(x, z):
    r = False
    for (a, b), (c, e) in zip(COAST, COAST[1:]+COAST[:1]):
        if (b > z) != (e > z) and x < (c-a)*(z-b)/(e-b)+a: r = not r
    return r
def area(p):
    n = len(p)//2
    return abs(sum(p[2*i]*p[2*((i+1)%n)+1]-p[2*((i+1)%n)]*p[2*i+1] for i in range(n)))/2
def centre(p): return sum(p[::2])/(len(p)//2), sum(p[1::2])/(len(p)//2)
seen, B, dropped = set(), [], 0
for b in d["buildings"]:
    p = [round(v, 1) for v in b["p"]]
    if p[:2] == p[-2:]: p = p[:-2]
    if len(p) < 6 or area(p) < 12: dropped += 1; continue
    x, z = centre(p)
    if math.hypot(x, z) > CITY or not on_land(x, z): dropped += 1; continue
    if any(min(math.hypot(px-lx, pz-lz) for px, pz in zip(p[::2]+[x], p[1::2]+[z])) < r for _, lx, lz, r in LANDMARKS): dropped += 1; continue
    k = hashlib.sha1(f"{x:.1f},{z:.1f},{area(p):.0f}".encode()).hexdigest()[:8]
    if k in seen: dropped += 1; continue
    seen.add(k)
    B.append({"i": "vc-"+k, "p": p, "h": round(b["h"], 1), **({"e": 1} if b.get("e") else {}), **({"c": 1} if math.hypot(x-CENTRE[0], z-CENTRE[1]) < RADIUS else {})})
R = []
for r in d["roads"]:                     # cut each road where it leaves the city
    run = []
    for x, z in list(zip(r["p"][::2], r["p"][1::2])) + [(1e9, 1e9)]:
        if math.hypot(x, z) < CITY + 60 and on_land(x, z): run += [round(x, 1), round(z, 1)]
        else:
            if len(run) >= 4: R.append({"p": run, "w": r["w"], "k": r["k"]})
            run = []
def clip(p, cx, cz, r):
    """Splits a street into the parts outside a circle, ending exactly on its edge."""
    parts, run = [], []
    for (a, b), (c, e) in zip(p, p[1:]):
        dx, dz, fx, fz = c-a, e-b, a-cx, b-cz
        A, H, K = dx*dx+dz*dz, fx*dx+fz*dz, fx*fx+fz*fz-r*r; D = H*H-A*K
        ts = sorted(t for t in ((-H-math.sqrt(D))/A, (-H+math.sqrt(D))/A) if 0 < t < 1) if A and D > 0 else []
        cuts = [0, *ts, 1]
        for t, u in zip(cuts, cuts[1:]):
            m = (t+u)/2; at = lambda v: (a, b) if v == 0 else (c, e) if v == 1 else (round(a+dx*v, 1), round(b+dz*v, 1))
            if math.hypot(a+dx*m-cx, b+dz*m-cz) < r:
                if len(run) > 1: parts.append(run)
                run = []
            else: run = (run or [at(t)]) + [at(u)]
    if len(run) > 1: parts.append(run)
    return parts
for name, lx, lz, r in LANDMARKS:        # streets stop at a landmark instead of running through it
    hub = name == "deon-industries"; r = HUB_RING if hub else r-2; cut, ends = [], set()
    for q in R:
        p = list(zip(q["p"][::2], q["p"][1::2]))
        if all(math.hypot(x-lx, z-lz) > r+400 for x, z in p): cut.append(q); continue
        for c in clip(p, lx, lz, r):
            cut.append({**q, "p": [v for t in c for v in t]}); ends |= {t for t in (c[0], c[-1]) if abs(math.hypot(t[0]-lx, t[1]-lz)-r) < 0.2}
    R = cut
    if hub:
        ring = sorted([(round(lx+r*math.cos(i*math.pi/36), 1), round(lz+r*math.sin(i*math.pi/36), 1)) for i in range(72)] + list(ends), key=lambda t: math.atan2(t[1]-lz, t[0]-lx))
        R.append({"p": [v for t in ring+ring[:1] for v in t], "w": 9, "k": "hub"}); print("streets joined to the hub road", len(ends))
P = [[round(v, 1) for v in p["p"]] for p in d["parks"] if math.hypot(*p["p"][:2]) < CITY]
json.dump({"attribution": d["attribution"], "centre": CENTRE, "radius": RADIUS, "landmarks": [{"i": i, "x": x, "z": z, "r": r} for i, x, z, r in LANDMARKS], "coast": [[round(v) for v in c] for c in COAST], "buildings": B, "roads": R, "parks": P}, open(out, "w"), separators=(",", ":"))
print("buildings", len(B), "central", sum("c" in b for b in B), "dropped", dropped, "roads", len(R), "parks", len(P))
xs=[v for b in B for v in b["p"][::2]]; zs=[v for b in B for v in b["p"][1::2]]
print("extent", min(xs), max(xs), min(zs), max(zs))
