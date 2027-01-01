(()=>{
'use strict';
const cfg=window.VENUS_SUPABASE_CONFIG;
const sb=window.getVenusSupabaseClient?window.getVenusSupabaseClient():(window.supabase&&cfg?window.supabase.createClient(cfg.url,cfg.publishableKey):null);
const f=document.getElementById('quote-form'),msg=document.getElementById('quote-msg'),btn=document.getElementById('quote-submit');
if(!f)return;
f.method='post';
f.removeAttribute('action');
const show=(kind,text)=>{msg.className=kind;msg.textContent=text;msg.focus()};
const unavailable='The quote form could not connect. Please try again, or contact Venus on WhatsApp at +254 180 574 470.';
if(!sb){
  show('error',unavailable);
  f.addEventListener('submit',e=>{e.preventDefault();show('error',unavailable)});
  return;
}
const pre=new URLSearchParams(location.search).get('service');
if(pre&&[...f.service.options].some(o=>o.value===pre))f.service.value=pre;
document.querySelectorAll('[data-service]').forEach(b=>b.addEventListener('click',()=>{
  f.service.value=b.dataset.service;document.getElementById('quote').scrollIntoView({behavior:'smooth'});setTimeout(()=>f.name.focus({preventScroll:true}),400)}));
const kenyanPhone=p=>{
  const digits=String(p||'').replace(/[^0-9]/g,'');
  if(/^254[17]\d{8}$/.test(digits))return '+'+digits;
  if(/^0[17]\d{8}$/.test(digits))return '+254'+digits.slice(1);
  if(/^[17]\d{8}$/.test(digits))return '+254'+digits;
  return null;
};
f.addEventListener('submit',async e=>{
  e.preventDefault();msg.className='';msg.textContent='';
  if(f.company_site.value){msg.className='ok';msg.textContent='Thank you! We will be in touch.';f.reset();return} // bots fill the hidden field
  const v=n=>f[n].value.trim();
  if(v('name').length<2){show('error','Enter your name.');f.name.focus();return}
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v('email'))){show('error','Enter a valid email address.');f.email.focus();return}
  if(!v('service')){show('error','Select a service.');f.service.focus();return}
  if(v('details').length<20){show('error','Describe the project in at least 20 characters.');f.details.focus();return}
  if(!f.consent.checked){show('error','Please agree that Venus may contact you about this request.');f.consent.focus();return}
  let phone=null;
  if(v('phone')){
    phone=kenyanPhone(v('phone'));
    if(!phone){show('error','Enter a Kenyan phone number such as 0712 345 678, or leave the phone field blank.');f.phone.focus();return}
  }
  const row={name:v('name'),email:v('email'),phone,company:v('company')||null,service:v('service'),budget_range:v('budget_range')||null,timeline:v('timeline')||null,details:v('details')};
  btn.disabled=true;btn.textContent='Sending…';
  try{
    const {error}=await sb.from('quote_requests').insert(row);
    if(error){
      const text=error.message||'';
      if(/Too many|lot of requests/i.test(text))show('error',text);
      else if(/not currently available/i.test(text))show('error','The selected service is not currently available. Please choose another service.');
      else show('error','Sorry, we could not send your request. Please check your details and try again.');
      return;
    }
    f.reset();show('ok','Thank you! Your request was received. The Venus Digital Solutions team will reply by email soon.');
  }catch(failure){
    show('error','Sorry, we could not send your request. Please check your connection and try again.');
  }finally{
    btn.disabled=false;btn.textContent='Request a quote';
  }
});
})();
