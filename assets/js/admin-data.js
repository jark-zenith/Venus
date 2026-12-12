(()=>{
'use strict';
// Loads live data for the admin dashboard. Access is enforced by Row Level Security in Supabase;
// this client-side check only decides what to show.
const cfg=window.VENUS_SUPABASE_CONFIG,sb=window.supabase.createClient(cfg.url,cfg.publishableKey);
const show=()=>document.body.classList.remove('pending');
const gate=(title,msg)=>{const m=document.createElement('main');m.style.cssText='display:grid;place-items:center;height:100dvh;text-align:center;padding:24px';
  m.innerHTML='<div><h1></h1><p class="mu"></p><a class="b p" style="display:inline-flex;align-items:center;text-decoration:none" href="../">Go to Venus</a></div>';
  m.querySelector('h1').textContent=title;m.querySelector('p').textContent=msg;document.body.replaceChildren(m);show()};
const nm=p=>p?[p.first_name,p.last_name].filter(Boolean).join(' ')||'—':'—';
const one=a=>Array.isArray(a)?a[0]:a;
const state=a=>{const s=one(a);return !s?'pending':s.is_suspended?'suspended':s.verification_status==='verified'?'verified':'pending'};
NAV.splice(NAV.length-1,0,['quotes','📨','Quote requests'],['team-applications','👥','Team applications'],['verifications','✅','Verifications']);
$('#nv').innerHTML=NAV.map(n=>`<button class="ni" data-n="${n[0]}"><span>${n[1]}</span><span class="lb">${n[2]}</span></button>`).join('');
D.quotes={t:'Quote requests',s:['new','contacted','quoted','won','lost'],c:[['date','Received'],['name','Name'],['service','Service'],['budget','Budget'],['contact','Contact'],['status','Status']],r:[]};
D.teamApplications={t:'Team applications',s:['pending','approved','rejected'],c:[['date','Applied'],['name','Name'],['email','Email'],['status','Status']],r:[]};
D.verifications={t:'Verifications',s:['pending','verified','rejected'],c:[['name','Freelancer'],['phone','Phone'],['county','County'],['experience','Experience'],['doc','ID document'],['status','Status']],r:[]};
document.addEventListener('click',async e=>{const b=e.target.closest('[data-doc]');if(!b)return;
  const {data,error}=await sb.storage.from('verification-docs').createSignedUrl(b.dataset.doc,60);
  if(error){toast('Could not open the document');return}window.open(data.signedUrl,'_blank','noopener')});
let pay=[];
async function load(){
  const prof='id,first_name,last_name,created_at,account_status(verification_status,is_suspended)';
  const [c,j,f,cl,p]=await Promise.all([
    sb.from('contracts').select('id,status,amount_kes,created_at,client:profiles!contracts_client_id_fkey(first_name,last_name),freelancer:profiles!contracts_freelancer_id_fkey(first_name,last_name)').order('created_at',{ascending:false}).limit(500),
    sb.from('jobs').select('id,title,budget_kes,status,client:profiles!jobs_client_id_fkey(first_name,last_name),proposals(count)').order('created_at',{ascending:false}).limit(500),
    sb.from('profiles').select(prof).eq('account_type','freelancer').limit(500),
    sb.from('profiles').select(prof).eq('account_type','client').limit(500),
    sb.from('payments').select('amount_kes,created_at').eq('status','succeeded').limit(5000)]);
  for(const r of [c,j,f,cl,p])if(r.error)throw r.error;
  pay=p.data;
  D.contracts.r=c.data.map((x,i)=>({_i:i,_id:x.id,id:x.id.slice(0,8).toUpperCase(),client:nm(x.client),freelancer:nm(x.freelancer),status:x.status,date:String(x.created_at).slice(0,10),amount:x.amount_kes}));
  D.jobs.r=j.data.map((x,i)=>({_i:i,_id:x.id,title:x.title,client:nm(x.client),budget:x.budget_kes,proposals:one(x.proposals)?.count??0,status:x.status}));
  D.freelancers.r=f.data.map((x,i)=>({_i:i,_id:x.id,name:nm(x),skill:'—',country:'—',rate:'—',status:state(x.account_status)}));
  D.clients.r=cl.data.map((x,i)=>{const s=state(x.account_status);return {_i:i,_id:x.id,name:nm(x),email:'—',spend:0,status:s==='verified'?'active':s}});
  const [q,t,v]=await Promise.all([
    sb.from('quote_requests').select('id,name,email,phone,service,budget_range,status,created_at').order('created_at',{ascending:false}).limit(500),
    sb.from('venus_team_applications').select('user_id,first_name,last_name,email,status,submitted_at').order('submitted_at',{ascending:false}).limit(500),
    sb.from('freelancer_applications').select('user_id,phone,county,experience_summary,id_document_path,submitted_at,profiles!freelancer_applications_user_id_fkey(first_name,last_name,account_status(verification_status))').order('submitted_at',{ascending:false}).limit(500)]);
  for(const r of [q,t,v])if(r.error)throw r.error;
  D.quotes.r=q.data.map((x,i)=>({_i:i,_id:x.id,date:String(x.created_at).slice(0,10),name:x.name,service:x.service,budget:x.budget_range||'—',contact:x.email+(x.phone?' · '+x.phone:''),status:x.status}));
  D.teamApplications.r=t.data.map((x,i)=>({_i:i,_id:x.user_id,date:String(x.submitted_at).slice(0,10),name:[x.first_name,x.last_name].filter(Boolean).join(' '),email:x.email,status:x.status}));
  D.verifications.r=v.data.map((x,i)=>({_i:i,_id:x.user_id,name:nm(x.profiles),phone:x.phone,county:x.county,experience:String(x.experience_summary).slice(0,80),doc:x.id_document_path,status:one(x.profiles?.account_status)?.verification_status||'pending'}));
  view();
}
ser=r=>{const n=RG[r][0],out=Array(n).fill(0),now=new Date(),t0=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate());
  for(const x of pay){const d=new Date(x.created_at);let i;
    if(r==='12m')i=n-1-((now.getUTCFullYear()-d.getUTCFullYear())*12+now.getUTCMonth()-d.getUTCMonth());
    else{const days=Math.floor((t0-Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()))/864e5);i=r==='90d'?n-1-Math.floor(days/7):n-1-days}
    if(i>=0&&i<n)out[i]+=x.amount_kes/1000}
  return out};
document.addEventListener('change',async e=>{
  const el=e.target;if(!el.matches||!el.matches('select.p'))return;
  const row=D[sec==='overview'?'contracts':sec].r[+el.dataset.i];if(!row||!row._id)return;
  const v=el.value;let res;
  if(sec==='contracts'||sec==='overview')res=await sb.from('contracts').update({status:v}).eq('id',row._id);
  else if(sec==='jobs')res=await sb.from('jobs').update({status:v}).eq('id',row._id);
  else if(sec==='quotes')res=await sb.from('quote_requests').update({status:v}).eq('id',row._id);
  else if(sec==='team-applications')res=await sb.from('venus_team_applications').update({status:v,reviewed_at:new Date().toISOString(),reviewed_by:(await sb.auth.getUser()).data.user?.id||null}).eq('user_id',row._id);
  else if(sec==='verifications')res=await sb.from('account_status').update({verification_status:v,review_note:v==='rejected'?(window.prompt('Reason shown to the freelancer (optional):')||null):null}).eq('user_id',row._id);
  else res=await sb.from('account_status').update(v==='suspended'?{is_suspended:true}:{is_suspended:false,verification_status:v==='pending'?'pending':'verified'}).eq('user_id',row._id);
  if(res.error){toast('Update failed: '+res.error.message);await load()}
});
(async()=>{
  try{
    const {data:{session}}=await sb.auth.getSession();
    if(!session)return gate('Sign in required','Log in to Venus with an administrator account, then open this page again.');
    const {data:a,error}=await sb.from('admin_users').select('user_id').eq('user_id',session.user.id).maybeSingle();
    if(error||!a)return gate('Access denied','This area is for Venus administrators only.');
    await load();show();
  }catch(err){console.error(err);gate('Something went wrong','The dashboard could not load. Please try again.')}
})();
})();
