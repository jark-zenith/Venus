(()=>{
'use strict';
const cfg=window.VENUS_SUPABASE_CONFIG,sb=window.getVenusSupabaseClient?window.getVenusSupabaseClient():window.supabase.createClient(cfg.url,cfg.publishableKey);
const f=document.getElementById('quote-form'),msg=document.getElementById('quote-msg'),btn=document.getElementById('quote-submit');
if(!f)return;
const pre=new URLSearchParams(location.search).get('service');
if(pre&&[...f.service.options].some(o=>o.value===pre))f.service.value=pre;
document.querySelectorAll('[data-service]').forEach(b=>b.addEventListener('click',()=>{
  f.service.value=b.dataset.service;document.getElementById('quote').scrollIntoView({behavior:'smooth'});setTimeout(()=>f.name.focus({preventScroll:true}),400)}));
const phone=p=>{p=p.replace(/[\s()-]/g,'');if(/^0[17]\d{8}$/.test(p))return '+254'+p.slice(1);if(/^254[17]\d{8}$/.test(p))return '+'+p;return p};
f.addEventListener('submit',async e=>{
  e.preventDefault();msg.className='';msg.textContent='';
  if(f.company_site.value){msg.className='ok';msg.textContent='Thank you! We will be in touch.';f.reset();return} // bots fill the hidden field
  const v=n=>f[n].value.trim();
  const {data:{session}}=await sb.auth.getSession();
  const row={name:v('name'),email:v('email'),phone:v('phone')?phone(v('phone')):null,company:v('company')||null,service:v('service'),budget_range:v('budget_range')||null,timeline:v('timeline')||null,details:v('details')};
  btn.disabled=true;btn.textContent='Sending…';
  const {error}=await sb.from('quote_requests').insert(row);
  btn.disabled=false;btn.textContent='Request a quote';
  if(error){msg.className='error';msg.textContent=/Too many|lot of requests/i.test(error.message)?error.message:'Sorry, we could not send your request. Please check your details and try again.';return}
  f.reset();msg.className='ok';msg.textContent='Thank you! Your request was received. The Venus Digital Solutions team will reply by email soon.';msg.focus();
});
})();
