"""Draws the flat Venus City plan. Units are km; origin = CBD centre, +y = north."""
import math, os
H=os.path.dirname(os.path.abspath(__file__))
# points traced from the masterplan picture (pixels), clockwise from the west
COAST=[(18,455),(35,340),(85,225),(190,170),(330,110),(480,60),(640,32),(800,22),(960,22),(1130,38),(1290,75),(1410,125),(1475,200),(1480,290),(1515,400),(1518,500),(1490,590),(1515,640),(1480,740),(1330,765),(1130,785),(960,745),(790,745),(600,705),(480,700),(350,768),(230,730),(100,655),(30,570),(95,530)]
def km(p,s=122.0): return ((p[0]-750)/s, 10.75*(300-p[1])/(p[1]+508))
def area(P): return abs(sum(a[0]*b[1]-b[0]*a[1] for a,b in zip(P,P[1:]+P[:1])))/2
def smooth(P,n=3):
    for _ in range(n):
        P=[q for a,b in zip(P,P[1:]+P[:1]) for q in ((.75*a[0]+.25*b[0],.75*a[1]+.25*b[1]),(.25*a[0]+.75*b[0],.25*a[1]+.75*b[1]))]
    return P
C=smooth([km(p) for p in COAST]); f=88/area(C); XS=f
C=[(x*f,y) for x,y in C]
def T(p): x,y=km(p); return x*XS,y
def inside(x,y):
    r=False
    for (a,b),(c,d) in zip(C,C[1:]+C[:1]):
        if (b>y)!=(d>y) and x<(c-a)*(y-b)/(d-b)+a: r=not r
    return r
R1,R2,R3=[math.sqrt(a/math.pi) for a in (4,12,27)]
S=.04; cells=[]
for i in range(-190,191):
    for j in range(-130,151):
        x,y=i*S,j*S
        if math.hypot(x,y)>R3 and inside(x,y): cells.append(math.degrees(math.atan2(y,x)))
START=-15  # hills begin just south of east; then counter-clockwise
A=sorted((a-START)%360 for a in cells)
Z=[('Ngong Hills Ridge',18,'#39683a'),('Farmland Belt',20,'#8fae4b'),('Harbour',8,'#64808f'),('Future Expansion (reserved)',4,'#d6b84a'),('Airport',7,'#a3a8b0'),('Racing Track',4,'#b98068')]
tot=sum(z[1] for z in Z); edges=[0]; c=0
for z in Z: c+=z[1]; edges.append(A[min(len(A)-1,int(len(A)*c/tot))] if c<tot else 360)
pt=lambda r,d:(r*math.cos(math.radians(d)),r*math.sin(math.radians(d)))
path=lambda P,close=True:'M'+'L'.join(f'{x:.3f},{-y:.3f}' for x,y in P)+('Z' if close else '')
def ln(P,col,w,extra=''): return f'<path d="{path(P,False)}" fill="none" stroke="{col}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round" {extra}/>'
def ring(r,fill,st='none',w=0): return f'<circle r="{r:.3f}" fill="{fill}" stroke="{st}" stroke-width="{w}"/>'
o=[]; labels=[]
o.append(f'<defs><clipPath id="c"><path d="{path(C)}"/></clipPath></defs><path d="{path(C)}" fill="#e6d3a0" stroke="#e6d3a0" stroke-width=".22"/><g clip-path="url(#c)">')
report=[('Central Business District',4,math.pi*R1**2),('Inner Suburbs',8,math.pi*(R2**2-R1**2)),('Outer Ring',15,math.pi*(R3**2-R2**2))]
for k,(n,t,col) in enumerate(Z):
    a,b=edges[k],edges[k+1]
    o.append(f'<path d="{path([(0,0)]+[pt(12,START+a+(b-a)*i/40) for i in range(41)])}" fill="{col}"/>')
    report.append((n,t,sum(a<=q<b for q in A)*S*S))
    m=math.radians(START+(a+b)/2); d=R3
    while inside(d*math.cos(m),d*math.sin(m)): d+=.05
    d=(R3+d)/2; labels.append((d*math.cos(m),d*math.sin(m),n.split(' (')[0]))
o.append('</g>')
o+= [ring(R3,'#c9b79c'),ring(R2,'#d9a78a'),ring(R1,'#6f86b8')]
o.append('<ellipse cx="-1.98" cy="-.05" rx=".72" ry=".85" fill="#4f9a55"/><ellipse cx="2.02" cy="-.1" rx=".42" ry=".34" fill="#eee" stroke="#a33" stroke-width=".08"/>')
W='#fff'
o+= [ln([(x*.9,y*.9) for x,y in C+C[:1]],'#30343c',.11),ln([(x*.9,y*.9) for x,y in C+C[:1]],'#f5c542',.02)]
o+= [ring(r,'none',W,.05) for r in (R2,R3)]
for d in (30,90,150,210,270,330): o.append(ln([pt(R1,d),pt(R3,d)],W,.04))
SUB=[[(120,355),(337,384),(472,473),(640,530),(853,525),(1108,408),(1155,365)],[(288,272),(555,256),(711,212),(937,206),(1120,248),(1162,267),(1268,315)],[(887,265),(937,206)],[(913,332),(1108,408)]]
o.append(ring(R1,'none','#1673ff',.07)); st=[pt(R1,d) for d in (20,110,200,310,345)]
for L in SUB: P=[T(p) for p in L]; o.append(ln(P,'#1673ff',.07)); st+=P
o+= [f'<circle cx="{x:.3f}" cy="{-y:.3f}" r=".08" fill="#fff" stroke="#1673ff" stroke-width=".04"/>' for x,y in st]
o.append('<path d="M0,-1 L.14,-.65 L-.14,-.65Z" fill="#fff" stroke="#123" stroke-width=".03"/>')
labels+= [(0,0,'CBD'),(0,.52,'Venus Tower'),(0,-1.55,'Inner Suburbs'),(0,-2.45,'Outer Ring'),(-1.98,.05,'Grand Park'),(2.02,-.42,'Stadium')]
o+= [f'<text x="{x:.2f}" y="{-y:.2f}">{n}</text>' for x,y,n in labels]
o.append('<g transform="translate(-6.6,5.1)"><path d="M0,0H2" stroke="#fff" stroke-width=".06"/><text x="1" y="-.12">2 km</text></g><text x="6.7" y="-5">N ↑</text>')
rows=''.join(f'<tr><td>{n}<td>{t}<td>{a:.1f}' for n,t,a in report)
html=f'''<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Venus City flat plan</title>
<style>body{{margin:0;background:#0d3a5c;color:#fff;font:14px system-ui;overflow:hidden}}svg{{width:100vw;height:100vh;touch-action:none;cursor:grab}}text{{font:600 .22px system-ui;fill:#fff;stroke:#102030;stroke-width:.06px;paint-order:stroke;text-anchor:middle;pointer-events:none}}details{{position:fixed;top:12px;left:12px;background:#071c2ee8;padding:10px 14px;border-radius:8px}}td,th{{padding:2px 10px 2px 0;text-align:left}}</style>
<svg viewBox="-7.5 -6 15 12">{''.join(o)}</svg>
<details open><summary><b>Venus City: flat plan, draft 1</b></summary><table><tr><th>Zone<th>Target km²<th>Drawn km²{rows}</table><p>Blue: subway. Dark: expressway. White: main roads.<br>Drag to move, scroll to zoom.<br>Traced from your masterplan; no real Nairobi data yet.</p></details>
<script>const s=document.querySelector('svg'),v=s.viewBox.baseVal;let p=null;
const k=()=>Math.max(v.width/s.clientWidth,v.height/s.clientHeight);
s.onpointerdown=e=>{{p=[e.clientX,e.clientY];s.setPointerCapture(e.pointerId)}};s.onpointerup=s.onpointercancel=()=>p=null;
s.onpointermove=e=>{{if(p){{v.x-=(e.clientX-p[0])*k();v.y-=(e.clientY-p[1])*k();p=[e.clientX,e.clientY]}}}};
s.addEventListener('wheel',e=>{{e.preventDefault();const f=Math.min(30/v.width,Math.max(1.5/v.width,Math.exp(e.deltaY*.001))),q=new DOMPoint(e.clientX,e.clientY).matrixTransform(s.getScreenCTM().inverse());v.x=q.x-(q.x-v.x)*f;v.y=q.y-(q.y-v.y)*f;v.width*=f;v.height*=f}},{{passive:false}});</script>'''
open(H+'/site/index.html','w').write(html)
print(report,[round(START+e) for e in edges],'size',[round(max(c[i] for c in C)-min(c[i] for c in C),1) for i in (0,1)])
print('stations off land:',[p for p in st if not inside(*p)])

import json
json.dump([[round(x*1000),round(-y*1000)] for x,y in C[::4]],open(H+'/coast.json','w'))
