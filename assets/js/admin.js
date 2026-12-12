(() => {
  if (!['/admin', '/admin/', '/admin/index.html'].includes(window.location.pathname)) return;
  const cleanUrl = new URL(window.location.href);
  cleanUrl.pathname = '/admin/';
  window.history.replaceState(null, '', cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
})();

const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const M=v=>'KES '+Math.round(v).toLocaleString('en-US');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const toast=m=>{const t=$('#toast');t.textContent=m;t.classList.add('on');clearTimeout(toast.t);toast.t=setTimeout(()=>t.classList.remove('on'),2200)};
const ST={active:'ok',pending:'wn',completed:'mu2',disputed:'er',cancelled:'mu2',verified:'ok',suspended:'er',open:'ok',closed:'mu2',draft:'wn'};
/* Placeholder rows; admin-data.js replaces them with live Supabase data after the admin check. */
const mk=(c,rows)=>rows.map((a,i)=>Object.fromEntries([['_i',i],...c.map((x,j)=>[x[0],a[j]])]));
const C1=[['id','Contract'],['client','Client'],['freelancer','Freelancer'],['status','Status'],['date','Date'],['amount','Amount']],
C2=[['name','Freelancer'],['skill','Skill'],['country','Country'],['rate','Rate/hr'],['status','Status']],
C3=[['title','Job'],['client','Client'],['budget','Budget'],['proposals','Proposals'],['status','Status']],
C4=[['name','Client'],['email','Email'],['spend','Total spend'],['status','Status']];
const D={contracts:{t:'Contracts',s:['active','pending','completed','disputed'],c:C1,r:mk(C1,[["VN-1042","Fieldnote","Amina Wanjiru","active","2026-12-03",2480],["VN-1041","Kilnworks","Tomás Reyes","pending","2026-12-03",1120],["VN-1040","Northpier","Ines Halvorsen","completed","2026-12-02",890],["VN-1039","Quietloop","Dev Raman","disputed","2026-12-01",3120],["VN-1038","Lumenhaus","Aiko Brandt","active","2026-11-30",2430],["VN-1037","Saltmarsh","Noor Al-Sayed","completed","2026-11-29",575],["VN-1036","Arkivet","Amina Wanjiru","active","2026-11-28",1860],["VN-1035","Brightwater","Dev Raman","pending","2026-11-27",420]])},
freelancers:{t:'Freelancers',s:['verified','pending','suspended'],c:C2,r:mk(C2,[["Amina Wanjiru","Full-stack developer","Kenya",45,"verified"],["Tomás Reyes","UI designer","Spain",60,"verified"],["Ines Halvorsen","Copywriter","Norway",38,"pending"],["Dev Raman","AI engineer","India",70,"verified"],["Aiko Brandt","Mobile developer","Germany",65,"pending"],["Noor Al-Sayed","Video editor","UAE",42,"suspended"],["Kwame Asante","Data analyst","Ghana",50,"verified"]])},
jobs:{t:'Jobs',s:['open','draft','closed'],c:C3,r:mk(C3,[["Marketing website redesign","Fieldnote",3200,14,"open"],["Mobile app MVP","Kilnworks",9800,22,"open"],["Brand identity","Northpier",1500,9,"closed"],["AI support chatbot","Quietloop",4200,17,"open"],["Product explainer video","Lumenhaus",1800,6,"draft"],["SEO content package","Arkivet",950,11,"open"]])},
clients:{t:'Clients',s:['active','pending','suspended'],c:C4,r:mk(C4,[["Fieldnote","hello@fieldnote.studio",12480,"active"],["Kilnworks","team@kilnworks.co",8920,"active"],["Northpier","ops@northpier.no",3100,"pending"],["Quietloop","dev@quietloop.io",15200,"active"],["Lumenhaus","hi@lumenhaus.de",2230,"suspended"]])}};
const NAV=[['overview','📊','Overview'],['contracts','📄','Contracts'],['jobs','💼','Jobs'],['freelancers','🧑‍💻','Freelancers'],['clients','🏢','Clients'],['settings','⚙️','Settings']];
let sec='overview',q='',sort={k:null,d:1},pg=0,rng='30d';
$('#nv').innerHTML=NAV.map(n=>`<button class="ni" data-n="${n[0]}"><span>${n[1]}</span><span class="lb">${n[2]}</span></button>`).join('');
const RG={'7d':[7,1],'30d':[30,2],'90d':[13,3],'12m':[12,4]},LB={'7d':'Last 7 days','30d':'Last 30 days','90d':'Last 90 days','12m':'Last 12 months'};
const rnd=s=>()=>{s=(s+0x6d2b79f5)|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
let ser=r=>{const[n,s]=RG[r],f=rnd(s*9);let v=40;return Array.from({length:n},()=>(v=Math.max(15,v+(f()-.4)*12)))};
const sum=a=>a.reduce((x,y)=>x+y,0);
function over(){const s=ser(rng),h=s.length>>1,d=sum(s.slice(0,h))?(sum(s.slice(h))/sum(s.slice(0,h))-1)*100:0,n=s.length,mx=(Math.max(...s)*1.1||1),X=i=>30+i/(n-1)*550,Y=v=>190-v/mx*170,line='M'+s.map((v,i)=>X(i).toFixed(1)+','+Y(v).toFixed(1)).join('L');
const K=[['Net revenue',M(sum(s)*1000),d],['Active contracts',D.contracts.r.filter(x=>x.status=='active').length,0],['Freelancers',D.freelancers.r.length,0],['Open jobs',D.jobs.r.filter(x=>x.status=='open').length,0]];
const tot=D.contracts.r.length||1,CH=D.contracts.s.map(s=>[s[0].toUpperCase()+s.slice(1),Math.round(D.contracts.r.filter(x=>x.status==s).length/tot*100)]);
return `<div style="display:flex;justify-content:space-between;align-items:end;flex-wrap:wrap;gap:12px"><div><h1>Overview</h1><div class="mu">${LB[rng]} · vs previous period</div></div><div class="rg" role="radiogroup" aria-label="Date range">${Object.keys(RG).map(k=>`<button role="radio" aria-checked="${k==rng}" class="${k==rng?'on':''}" data-r="${k}">${k.toUpperCase()}</button>`).join('')}</div></div>
<section class="kp" aria-label="Key metrics">${K.map(k=>`<div class="cd"><span class="mu">${k[0]}</span><b>${typeof k[1]=='number'?k[1].toLocaleString():k[1]}</b><span class="dl ${k[2]>=0?'up':'dn'}">${k[2]>=0?'▲ +':'▼ −'}${Math.abs(k[2]).toFixed(1)}%</span></div>`).join('')}</section>
<div class="two"><section class="cd"><div class="ch"><h2>Revenue</h2><span class="mu">${M(sum(s)*1000)}</span></div><div class="ct" id="ct"><svg viewBox="0 0 600 220" width="100%" role="img" aria-label="Revenue chart, ${LB[rng]}" id="sv">${[0,1,2,3].map(i=>`<line x1="30" x2="580" y1="${190-i*57}" y2="${190-i*57}" stroke="var(--line)" stroke-dasharray="${i?'3 4':''}"/>`).join('')}<defs><linearGradient id="g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#3d7bff" stop-opacity=".3"/><stop offset="1" stop-color="#3d7bff" stop-opacity="0"/></linearGradient></defs><path d="${line}L580,190L30,190Z" fill="url(#g)"/><path d="${line}" fill="none" stroke="#3d7bff" stroke-width="2.5" stroke-linejoin="round"/><g id="cr" style="display:none"><line y1="20" y2="190" stroke="var(--mut)"/><circle r="5" fill="#3d7bff" stroke="var(--sf)" stroke-width="2"/></g></svg><div class="tip" id="tp"></div></div></section>
<section class="cd"><div class="ch"><h2>Contracts by status</h2></div>${CH.map(c=>`<div style="display:flex;justify-content:space-between"><span>${c[0]}</span><span class="mu">${c[1]}%</span></div><div class="br"><i style="width:${c[1]}%"></i></div>`).join('')}</section></div>`}
function chart(e){const sv=$('#sv'),s=ser(rng),n=s.length,r=sv.getBoundingClientRect(),i=Math.max(0,Math.min(n-1,Math.round(((e.clientX-r.left)/r.width*600-30)/550*(n-1)))),mx=(Math.max(...s)*1.1||1),x=30+i/(n-1)*550,y=190-s[i]/mx*170,g=$('#cr');g.style.display='';$('line',g).setAttribute('x1',x);$('line',g).setAttribute('x2',x);$('circle',g).setAttribute('cx',x);$('circle',g).setAttribute('cy',y);const t=$('#tp');t.style.display='block';t.textContent=M(s[i]*1000);t.style.left=Math.min(r.width-80,x/600*r.width+10)+'px';t.style.top=(y/220*r.height-10)+'px'}
function tbl(){const d=D[sec==='overview'?'contracts':sec];let r=d.r.filter(x=>!q||Object.values(x).join(' ').toLowerCase().includes(q));
if(sort.k)r=[...r].sort((a,b)=>(a[sort.k]>b[sort.k]?1:-1)*sort.d);const P=6,pn=Math.max(1,Math.ceil(r.length/P));pg=Math.min(pg,pn-1);const v=r.slice(pg*P,pg*P+P);
$('#cnt').textContent=r.length+' records';
$('#tb').innerHTML=`<div class="tw"><table><caption class="sc"></caption><thead><tr>${d.c.map(c=>`<th scope="col"><button data-s="${c[0]}">${c[1]}${sort.k==c[0]?(sort.d>0?' ↑':' ↓'):''}</button></th>`).join('')}</tr></thead><tbody>${v.map(x=>`<tr>${d.c.map(([k])=>k=='status'?`<td><select class="p ${ST[x.status]}" data-i="${x._i}" aria-label="Status">${d.s.map(o=>`<option ${o==x.status?'selected':''}>${o}</option>`).join('')}</select></td>`:['amount','budget','spend'].includes(k)?`<td class="n">${M(x[k])}</td>`:k=='doc'?(x.doc?`<td><button class="b" data-doc="${esc(x.doc)}">View ID</button></td>`:'<td>—</td>'):k=='rate'?`<td>${esc(x[k])}</td>`:`<td>${esc(x[k])}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="9" class="mu" style="text-align:center;padding:28px">No records match “${esc(q)}”.</td></tr>`}</tbody></table></div><div class="pg"><span>${r.length?pg*P+1:0}–${Math.min(r.length,pg*P+P)} of ${r.length}</span><div><button class="b" data-p="-1" ${pg<1?'disabled':''} aria-label="Previous page">‹</button>${pg+1}/${pn}<button class="b" data-p="1" ${pg>=pn-1?'disabled':''} aria-label="Next page">›</button></div></div>`}
function view(){const v=$('#v'),n=(NAV.find(x=>x[0]==sec)||['','',sec])[2];$('#bc').textContent='Venus / '+n;document.querySelectorAll('.ni').forEach(b=>b.classList.toggle('on',b.dataset.n==sec));if(window.VENUS_ADMIN_RENDER&&window.VENUS_ADMIN_RENDER(sec,v))return;
if(sec=='settings'){v.innerHTML=`<h1>Settings</h1><section class="cd"><form class="fm" id="sf"><label>Platform fee (%)<input type="number" value="10" min="0" max="50"></label><label>Support email<input type="email" value="support@venus.app"></label><label class="tg"><input type="checkbox" checked>Require freelancer verification</label><label class="tg"><input type="checkbox" checked>Hold payments in escrow</label><label class="tg"><input type="checkbox">Maintenance mode</label><button class="b p" style="width:140px">Save changes</button></form></section>`;$('#sf').onsubmit=e=>{e.preventDefault();toast('Settings saved (connect your backend to persist)')};return}
v.innerHTML=(sec=='overview'?over():`<h1>${n}</h1>`)+`<section class="cd"><div class="ch"><h2>${sec=='overview'?'Recent contracts':n}</h2><span class="mu" id="cnt"></span><span class="sp"></span><button class="b" id="ex">Export CSV</button></div><div id="tb"></div></section>`;tbl();
if(sec=='overview'){const sv=$('#sv');sv.onpointermove=chart;sv.onpointerleave=()=>{$('#cr').style.display='none';$('#tp').style.display='none'}}}
document.addEventListener('click',e=>{const t=e.target.closest('button');if(!t)return;
if(t.dataset.n){sec=t.dataset.n;q='';$('#q').value='';sort={k:null,d:1};pg=0;view();$('#sb').classList.remove('o');$('#sc').classList.remove('on')}
else if(t.dataset.r){rng=t.dataset.r;view()}else if(t.dataset.s){sort={k:t.dataset.s,d:sort.k==t.dataset.s?-sort.d:1};tbl()}
else if(t.dataset.p){pg+=+t.dataset.p;tbl()}else if(t.id=='bl')window.VENUS_ADMIN_NAVIGATE?.('notifications')
else if(t.id=='ex'){const d=D[sec=='overview'?'contracts':sec],csv=[d.c.map(c=>c[1]),...d.r.map(x=>d.c.map(c=>x[c[0]]))].map(r=>r.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(',')).join('\n'),a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download=d.t+'.csv';a.click()}});
// Status changes are persisted by admin-data.js only after Supabase confirms them.
$('#q').oninput=e=>{q=e.target.value.toLowerCase();pg=0;if(['settings','profile','notifications'].includes(sec)){view()}else if(D[sec]||sec==='overview')tbl()};
document.addEventListener('keydown',e=>{if(e.key=='/'&&!/INPUT|SELECT/.test(e.target.tagName)){e.preventDefault();$('#q').focus()}if(e.key=='Escape'){$('#sb').classList.remove('o');$('#sc').classList.remove('on')}});
$('#bm').onclick=()=>{$('#sb').classList.add('o');$('#sc').classList.add('on')};$('#sc').onclick=()=>{$('#sb').classList.remove('o');$('#sc').classList.remove('on')};
$('#cl').onclick=()=>$('#sb').classList.toggle('c');
window.VENUS_ADMIN_NAVIGATE=(next)=>{if(!NAV.some(n=>n[0]===next))return;sec=next;q='';$('#q').value='';sort={k:null,d:1};pg=0;view();$('#sb').classList.remove('o');$('#sc').classList.remove('on')};
$('#admin-profile-link').onclick=()=>window.VENUS_ADMIN_NAVIGATE?.('profile');
view();

