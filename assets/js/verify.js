(()=>{
'use strict';
const cfg=window.VENUS_SUPABASE_CONFIG,sb=window.supabase.createClient(cfg.url,cfg.publishableKey);
const $=id=>document.getElementById(id),VERSION='2026-12-06',BOXES=['v-loading','v-notfl','v-status','v-form'];
const msg=(t,type)=>{$('v-msg').className=type||'';$('v-msg').textContent=t||''};
const show=id=>BOXES.forEach(x=>{$(x).hidden=x!==id});
const normPhone=p=>{p=p.replace(/[\s()-]/g,'');if(/^0[17]\d{8}$/.test(p))return '+254'+p.slice(1);if(/^254[17]\d{8}$/.test(p))return '+'+p;return p};
let uid=null,app=null,hasConsent=false;
function fill(){const f=$('v-form');
  if(app){f.phone.value=app.phone||'';f.county.value=app.county||'';f.experience.value=app.experience_summary||'';f.portfolio.value=app.portfolio_url||'';$('v-doc-note').hidden=false}
  if(hasConsent){$('v-agree').checked=true}}
function status(title,text,note,canEdit){$('v-status-title').textContent=title;$('v-status-text').textContent=text;
  $('v-status-note').hidden=!note;$('v-status-note').textContent=note||'';$('v-edit').hidden=!canEdit;show('v-status')}
async function init(){
  const {data:{session}}=await sb.auth.getSession();
  if(!session){location.replace('index.html?auth=login');return}
  uid=session.user.id;
  const [p,s,a,c]=await Promise.all([
    sb.from('profiles').select('account_type').eq('id',uid).maybeSingle(),
    sb.from('account_status').select('verification_status,review_note').eq('user_id',uid).maybeSingle(),
    sb.from('freelancer_applications').select('*').eq('user_id',uid).maybeSingle(),
    sb.from('consents').select('id').eq('user_id',uid).eq('doc','freelancer_agreement').limit(1)]);
  if(p.error||s.error||a.error||c.error){msg('Something went wrong loading your verification. Please refresh the page.','error');show('v-notfl');return}
  if(p.data?.account_type!=='freelancer'){show('v-notfl');return}
  app=a.data;hasConsent=(c.data||[]).length>0;fill();
  const st=s.data?.verification_status||'pending';
  if(st==='verified')status('You are verified','You are a verified Venus freelancer and can apply for jobs.',null,false);
  else if(st==='rejected')status('More information needed','We could not verify you yet.',s.data.review_note||'Please update your details and submit again.',true);
  else if(app)status('Under review','We received your details and will review them soon. We will contact you by email.',null,true);
  else show('v-form');
}
$('v-edit').addEventListener('click',()=>{msg('');show('v-form')});
$('v-form').addEventListener('submit',async e=>{
  e.preventDefault();msg('');const f=e.target,file=f.idfile.files[0];
  if(!app&&!file){msg('Please upload your ID document.','error');return}
  if(file&&(!['image/jpeg','image/png','application/pdf'].includes(file.type)||file.size>5*1024*1024)){msg('The ID document must be a JPG, PNG or PDF up to 5 MB.','error');return}
  const btn=$('v-submit');btn.disabled=true;btn.textContent='Submitting…';
  try{
    const {error:ce}=await sb.from('consents').upsert([{user_id:uid,doc:'freelancer_agreement',version:VERSION}],{onConflict:'user_id,doc,version',ignoreDuplicates:true});
    if(ce)throw ce;
    let path=app?.id_document_path;
    if(file){
      const ext=file.type==='application/pdf'?'pdf':file.type==='image/png'?'png':'jpg',np=`${uid}/id-${Date.now()}.${ext}`;
      const {error:ue}=await sb.storage.from('verification-docs').upload(np,file,{contentType:file.type});if(ue)throw ue;
      if(path)await sb.storage.from('verification-docs').remove([path]);path=np}
    const row={phone:normPhone(f.phone.value),county:f.county.value.trim(),experience_summary:f.experience.value.trim(),portfolio_url:f.portfolio.value.trim()||null,id_document_path:path};
    const q=app?await sb.from('freelancer_applications').update(row).eq('user_id',uid):await sb.from('freelancer_applications').insert({user_id:uid,...row});
    if(q.error)throw q.error;
    msg('Thank you! Your details were submitted.','ok');await init();
  }catch(err){console.error(err);msg('We could not submit your details. Please check them and try again.','error')}
  finally{btn.disabled=false;btn.textContent='Submit for verification'}
});
init();
})();
