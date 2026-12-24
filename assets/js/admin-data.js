(()=>{
'use strict';
// Loads live data for the admin dashboard. Access is enforced by Row Level Security in Supabase;
// this client-side check only decides what to show.
const sb=window.getVenusSupabaseClient();
const show=()=>document.body.classList.remove('pending');
const gate=(title,msg)=>{const m=document.createElement('main');m.style.cssText='display:grid;place-items:center;height:100dvh;text-align:center;padding:24px';
  m.innerHTML='<div><h1></h1><p class="mu"></p><a class="b p" style="display:inline-flex;align-items:center;text-decoration:none" href="../">Go to Venus</a></div>';
  m.querySelector('h1').textContent=title;m.querySelector('p').textContent=msg;document.body.replaceChildren(m);show()};
const nm=p=>p?[p.first_name,p.last_name].filter(Boolean).join(' ')||'—':'—';
const one=a=>Array.isArray(a)?a[0]:a;
const state=a=>{const s=one(a);return !s?'pending':s.is_suspended?'suspended':s.verification_status==='verified'?'verified':'pending'};
NAV.splice(NAV.length-1,0,['quotes','📨','Quote requests'],['messages','✉️','Messages'],['team-applications','👥','Team applications'],['verifications','✅','Verifications'],['notifications','🔔','Notifications'],['profile','👤','My profile']);
$('#nv').innerHTML=NAV.map(n=>`<button class="ni" data-n="${n[0]}"><span>${n[1]}</span><span class="lb">${n[2]}</span></button>`).join('');
D.quotes={t:'Quote requests',s:['new','contacted','quoted','won','lost'],c:[['date','Received'],['name','Name'],['service','Service'],['package','Package'],['budget','Budget'],['contact','Contact'],['details','Project details'],['status','Status']],r:[]};
D.teamApplications={t:'Team applications',s:['pending','approved','rejected'],c:[['date','Applied'],['name','Name'],['email','Email'],['status','Status']],r:[]};
D['team-applications']=D.teamApplications;
D.contracts.s=['pending','active','completed','disputed','cancelled'];
D.clients.c=[['name','Client'],['company','Company'],['industry','Industry'],['location','Location'],['status','Status']];
D.freelancers.c=[['name','Freelancer'],['skill','Skills / headline'],['country','Location'],['rate','Rate/hr'],['status','Status']];
D.verifications={t:'Verifications',s:['pending','verified','rejected'],c:[['name','Freelancer'],['phone','Phone'],['county','County'],['experience','Experience'],['doc','ID document'],['status','Status']],r:[]};
document.addEventListener('click',async e=>{const b=e.target.closest('[data-doc]');if(!b)return;
  const {data,error}=await sb.storage.from('verification-docs').createSignedUrl(b.dataset.doc,60);
  if(error){toast('Could not open the document');return}window.open(data.signedUrl,'_blank','noopener')});
let pay=[],salesRecords=[];
async function load(){
  const prof='id,first_name,last_name,created_at,account_status(verification_status,is_suspended)';
  const [c,j,f,cl,p,sq]=await Promise.all([
    sb.from('contracts').select('id,status,amount_kes,created_at,client:profiles!contracts_client_id_fkey(first_name,last_name),freelancer:profiles!contracts_freelancer_id_fkey(first_name,last_name)').order('created_at',{ascending:false}).limit(500),
    sb.from('jobs').select('id,title,budget_kes,status,client:profiles!jobs_client_id_fkey(first_name,last_name),proposals(count)').order('created_at',{ascending:false}).limit(500),
    sb.from('profiles').select(prof+',freelancer_profiles(headline,location,hourly_rate_kes,skills,years_experience)').eq('account_type','freelancer').limit(500),
    sb.from('profiles').select(prof+',client_profiles(company_name,industry,location)').eq('account_type','client').limit(500),
    sb.from('payments').select('id,amount_kes,status,created_at,provider,mpesa_receipt,checkout_request_id').order('created_at',{ascending:false}).limit(5000),
    sb.from('service_quote_payment_attempts').select('id,reference,amount_kes,status,created_at,paid_at,channel,receipt_number').order('created_at',{ascending:false}).limit(5000)]);
  for(const r of [c,j,f,cl,p])if(r.error)throw r.error;
  if(sq.error&&sq.error.code!=='42P01'&&sq.error.code!=='PGRST205')throw sq.error;
  const movieResult=await sb.from('movie_shop_orders').select('id,payment_reference,customer_email,product_title,amount_kes,status,created_at,paid_at,test_mode').order('created_at',{ascending:false}).limit(5000);
  if(movieResult.error&&movieResult.error.code!=='42P01'&&movieResult.error.code!=='PGRST205')throw movieResult.error;
  const marketplaceRows=(p.data||[]).map(x=>({id:'marketplace-'+x.id,category:'Marketplace',reference:x.mpesa_receipt||x.checkout_request_id||x.id,customer:'Marketplace customer',description:'Contract payment',amount_kes:x.amount_kes,status:x.status==='succeeded'?'paid':x.status,created_at:x.created_at,paid_at:x.status==='succeeded'?x.created_at:null,channel:x.provider||'M-Pesa'}));
  const serviceRows=(sq.data||[]).map(x=>({id:'service-'+x.id,category:'Digital Solutions',reference:x.reference,customer:'Service client',description:'Service quote milestone',amount_kes:x.amount_kes,status:x.status,created_at:x.created_at,paid_at:x.paid_at,channel:x.channel||'Paystack'}));
  const movieRows=(movieResult.data||[]).map(x=>({id:'movie-'+x.id,category:'Movie Shop',reference:x.payment_reference||x.id,customer:x.customer_email,description:x.product_title,amount_kes:x.amount_kes,status:x.status,created_at:x.created_at,paid_at:x.paid_at,channel:x.test_mode?'Paystack test':'Paystack'}));
  salesRecords=[...marketplaceRows,...serviceRows,...movieRows].sort((a,b)=>new Date(b.created_at)-new Date(a.created_at));
  window.VENUS_ADMIN_SALES_DATA=salesRecords;
  pay=salesRecords.filter(x=>x.status==='paid').map(x=>({amount_kes:x.amount_kes,created_at:x.paid_at||x.created_at}));
  D.contracts.r=c.data.map((x,i)=>({_i:i,_id:x.id,id:x.id.slice(0,8).toUpperCase(),client:nm(x.client),freelancer:nm(x.freelancer),status:x.status,date:String(x.created_at).slice(0,10),amount:x.amount_kes}));
  D.jobs.r=j.data.map((x,i)=>({_i:i,_id:x.id,title:x.title,client:nm(x.client),budget:x.budget_kes,proposals:one(x.proposals)?.count??0,status:x.status}));
  D.freelancers.r=f.data.map((x,i)=>{const p=one(x.freelancer_profiles)||{};return {_i:i,_id:x.id,name:nm(x),skill:(p.skills||[]).join(', ')||p.headline||'—',country:p.location||'—',rate:p.hourly_rate_kes==null?'—':M(p.hourly_rate_kes),status:state(x.account_status)}});
  D.clients.r=cl.data.map((x,i)=>{const p=one(x.client_profiles)||{},s=state(x.account_status);return {_i:i,_id:x.id,name:nm(x),company:p.company_name||'—',industry:p.industry||'—',location:p.location||'—',status:s==='verified'?'active':s}});
  const [q,t,v]=await Promise.all([
    sb.from('quote_requests').select('id,name,email,phone,company,service,budget_range,status,created_at,details,package_name,package_price_kes,billing_period,timeline').order('created_at',{ascending:false}).limit(500),
    sb.from('venus_team_applications').select('user_id,first_name,last_name,email,status,submitted_at').order('submitted_at',{ascending:false}).limit(500),
    sb.from('freelancer_applications').select('user_id,phone,county,experience_summary,id_document_path,submitted_at,profiles!freelancer_applications_user_id_fkey(first_name,last_name,account_status(verification_status))').order('submitted_at',{ascending:false}).limit(500)]);
  for(const r of [q,t,v])if(r.error)throw r.error;
  D.quotes.r=q.data.map((x,i)=>({_i:i,_id:x.id,date:String(x.created_at).slice(0,10),name:x.name,service:x.service,package:x.package_name||'—',budget:x.budget_range||'—',contact:x.email+(x.phone?' · '+x.phone:''),details:String(x.details||'').slice(0,240),status:x.status}));
  D.teamApplications.r=t.data.map((x,i)=>({_i:i,_id:x.user_id,date:String(x.submitted_at).slice(0,10),name:[x.first_name,x.last_name].filter(Boolean).join(' '),email:x.email,status:x.status}));
  D.verifications.r=v.data.map((x,i)=>({_i:i,_id:x.user_id,name:nm(x.profiles),phone:x.phone,county:x.county,experience:String(x.experience_summary).slice(0,80),doc:x.id_document_path,status:one(x.profiles?.account_status)?.verification_status||'pending'}));
  const [notesResult,prefsResult,messagesResult]=await Promise.all([
    sb.from('admin_notifications').select('id,event_type,title,message,entity_type,entity_id,created_at,read_at').eq('admin_user_id',adminUser.id).order('created_at',{ascending:false}).limit(100),
    sb.from('admin_preferences').select('preferences').eq('user_id',adminUser.id).maybeSingle(),
    sb.from('visitor_messages').select('id,name,email,message,source_path,status,created_at').order('created_at',{ascending:false}).limit(200)
  ]);
  const missingTable=e=>e&&(e.code==='42P01'||e.code==='PGRST205');
  if(notesResult.error&&!missingTable(notesResult.error))throw notesResult.error;
  if(prefsResult.error&&!missingTable(prefsResult.error))throw prefsResult.error;
  if(messagesResult.error&&!missingTable(messagesResult.error))throw messagesResult.error;
  notificationsReady=!notesResult.error;preferencesReady=!prefsResult.error;messagesReady=!messagesResult.error;
  notifications=notesResult.data||[];
  messages=messagesResult.data||[];
  preferences={...defaultPreferences,...(prefsResult.data?.preferences||{})};
  applyPreferences();
  updateNotificationIndicators();
  updateMessageIndicators();
  view();
}
ser=r=>{const n=RG[r][0],out=Array(n).fill(0),now=new Date(),t0=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate());
  for(const x of pay){const d=new Date(x.paid_at||x.created_at);let i;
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
  if(res.error){toast('Update failed: '+res.error.message);await load();return}
  row.status=v;tbl();toast('Status updated successfully');
});

let adminUser=null,adminProfile={},notifications=[],notificationsReady=false,preferencesReady=false,messages=[],messagesReady=false;
const defaultPreferences={theme:'system',compact_mode:false,default_range:'30d'};
let preferences={...defaultPreferences};
const missingTable=e=>e&&(e.code==='42P01'||e.code==='PGRST205');
const applyPreferences=()=>{if(preferences.theme==='system')document.documentElement.removeAttribute('data-theme');else document.documentElement.dataset.theme=preferences.theme;document.body.classList.toggle('compact-admin',!!preferences.compact_mode);if(['7d','30d','90d','12m'].includes(preferences.default_range))rng=preferences.default_range};
const updateNotificationIndicators=()=>{const count=notifications.filter(n=>!n.read_at).length,dot=$('#notification-dot'),bell=$('#bl');if(dot)dot.style.display=count?'block':'none';if(bell)bell.setAttribute('aria-label',count?('Notifications, '+count+' unread'):'Notifications');const nav=$('[data-n="notifications"]');if(nav){const label=$('.lb',nav);if(label)label.textContent=count?'Notifications ('+count+')':'Notifications'}};
const updateMessageIndicators=()=>{const count=messages.filter(m=>m.status==='new').length,nav=$('[data-n="messages"]');if(nav){const label=$('.lb',nav);if(label)label.textContent=count?'Messages ('+count+')':'Messages'}};
const renderNotifications=root=>{
  const unread=notifications.filter(n=>!n.read_at).length;
  root.innerHTML='<div class="ch"><div><h1>Notifications</h1><div class="mu">'+unread+' unread · In-app admin activity</div></div><span class="sp"></span><button class="b" id="mark-all-read" '+(!unread?'disabled':'')+'>Mark all as read</button></div>'+
  (!notificationsReady?'<div class="admin-note">Notifications are waiting for the admin notifications database migration. The dashboard remains available.</div>':
  '<section class="cd"><div class="notification-list">'+(notifications.length?notifications.map(n=>'<button class="notification-row '+(!n.read_at?'unread':'')+'" data-notification-id="'+esc(n.id)+'"><span class="'+(!n.read_at?'notification-dot':'')+'"></span><span><b>'+esc(n.title)+'</b><p>'+esc(n.message)+'</p><p>'+esc(new Date(n.created_at).toLocaleString())+(n.read_at?' · Read':' · Unread')+'</p></span></button>').join(''):'<p class="mu">You are all caught up. New quote requests and Venus team applications will appear here.</p>')+'</div></section>');
};
const renderMessages=root=>{
  const unread=messages.filter(m=>m.status==='new').length;
  const filtered=messages.filter(m=>!q||[m.name,m.email,m.message,m.source_path].join(' ').toLowerCase().includes(q));
  root.innerHTML='<div class="ch"><div><h1>Messages</h1><div class="mu">'+unread+' unread · Visitor enquiries</div></div><span class="sp"></span><button class="b" id="refresh-messages" type="button">Refresh</button></div>'+
    (!messagesReady?'<div class="admin-note">The visitor messages table is not available. Apply the visitor messaging migration to enable the inbox.</div>':
    (filtered.length?'<section class="visitor-message-list">'+filtered.map(m=>{
      const mailto='mailto:'+encodeURIComponent(m.email)+'?subject='+encodeURIComponent('Re: Your message to Venus')+'&body='+encodeURIComponent('Hi '+m.name+',\n\nThank you for getting in touch with Venus.\n\nJark Pruden\nFounder & CEO, Venus');
      const actions=m.status==='new'?'<button class="b" type="button" data-message-id="'+esc(m.id)+'" data-message-status="read">Mark as read</button><button class="b" type="button" data-message-id="'+esc(m.id)+'" data-message-status="archived">Archive</button>':m.status==='archived'?'<button class="b" type="button" data-message-id="'+esc(m.id)+'" data-message-status="new">Restore</button>':'<button class="b" type="button" data-message-id="'+esc(m.id)+'" data-message-status="archived">Archive</button>';
      return '<article class="cd visitor-message-card '+(m.status==='new'?'unread':'')+'"><div class="ch"><div><b>'+esc(m.name)+'</b><div class="mu">'+esc(m.email)+' · '+esc(new Date(m.created_at).toLocaleString())+'</div></div><span class="sp"></span><span class="visitor-message-status">'+esc(m.status)+'</span></div><p class="visitor-message-body">'+esc(m.message)+'</p><p class="mu visitor-message-source">Sent from '+esc(m.source_path||'/')+'</p><div class="admin-actions"><a class="b p visitor-message-reply" href="'+mailto+'">Reply by email</a>'+actions+'</div></article>';
    }).join('')+'</section>':'<section class="cd"><p class="mu">'+(messages.length?'No messages match your search.':'No visitor messages yet. New enquiries sent through Chat with Pruden will appear here.')+'</p></section>'));
};
$('#q').addEventListener('input',()=>{if(sec==='messages')renderMessages($('#v'))});
const renderProfile=root=>{
  const name=[adminProfile.first_name,adminProfile.last_name].filter(Boolean).join(' ');
  root.innerHTML='<div><h1>My profile</h1><p class="mu">Administrator account details</p></div><section class="cd"><form class="admin-form" id="admin-profile-form"><label>First name<input name="first_name" maxlength="80" required value="'+esc(adminProfile.first_name||'')+'"></label><label>Last name<input name="last_name" maxlength="80" required value="'+esc(adminProfile.last_name||'')+'"></label><label>Email address<input type="email" readonly value="'+esc(adminUser.email||'')+'"></label><label>Access level<input readonly value="Administrator"></label><div class="admin-actions"><button class="b p" type="submit">Save profile</button><button class="b" type="button" id="admin-signout">Sign out</button></div><p class="mu" id="admin-profile-message" role="status"></p></form></section>';
  $('#admin-profile-form').onsubmit=async e=>{e.preventDefault();const form=e.currentTarget,button=form.querySelector('button[type=submit]'),message=$('#admin-profile-message');button.disabled=true;message.textContent='Saving…';const first=form.elements.first_name.value.trim(),last=form.elements.last_name.value.trim();const {data,error}=await sb.from('profiles').update({first_name:first,last_name:last}).eq('id',adminUser.id).select('first_name,last_name').single();button.disabled=false;if(error){message.textContent='Could not save profile: '+error.message;return}adminProfile=data;$('#admin-name').textContent=first+' '+last;$('#admin-avatar').textContent=(first[0]+last[0]).toUpperCase();message.textContent='Profile saved.'};
  $('#admin-signout').onclick=async()=>{const {error}=await sb.auth.signOut();if(error){toast('Could not sign out: '+error.message);return}location.replace('/')};
};
const renderSettings=root=>{
  root.innerHTML='<div><h1>Settings</h1><p class="mu">Personal dashboard preferences. Payment, escrow and platform-wide controls are intentionally not exposed here.</p></div><section class="cd"><form class="admin-form" id="admin-preferences-form"><label>Colour theme<select name="theme"><option value="system">Use device setting</option><option value="light">Light</option><option value="dark">Dark</option></select></label><label>Default dashboard date range<select name="default_range"><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="90d">Last 90 days</option><option value="12m">Last 12 months</option></select></label><label class="inline"><input type="checkbox" name="compact_mode">Use compact tables</label><div class="admin-actions"><button class="b p" type="submit">Save preferences</button></div><p class="mu" id="admin-preferences-message" role="status"></p></form></section>'+(preferencesReady?'':'<div class="admin-note">Preference storage is waiting for the admin preferences database migration.</div>');
  const form=$('#admin-preferences-form');form.elements.theme.value=preferences.theme;form.elements.default_range.value=preferences.default_range;form.elements.compact_mode.checked=!!preferences.compact_mode;
  form.onsubmit=async e=>{e.preventDefault();const button=form.querySelector('button[type=submit]'),message=$('#admin-preferences-message');if(!preferencesReady){message.textContent='Apply the admin preferences migration before saving.';return}button.disabled=true;const next={theme:form.elements.theme.value,default_range:form.elements.default_range.value,compact_mode:form.elements.compact_mode.checked};const {error}=await sb.from('admin_preferences').upsert({user_id:adminUser.id,preferences:next},{onConflict:'user_id'});button.disabled=false;if(error){message.textContent='Could not save preferences: '+error.message;return}preferences=next;applyPreferences();message.textContent='Preferences saved.'};
};
window.VENUS_ADMIN_RELOAD_DATA=load;
window.VENUS_ADMIN_RENDER=(section,root)=>{if(section==='notifications'){renderNotifications(root);return true}if(section==='messages'){renderMessages(root);return true}if(section==='profile'){renderProfile(root);return true}if(section==='settings'){renderSettings(root);return true}return false};
document.addEventListener('click',async e=>{
  const refresh=e.target.closest('#refresh-messages');if(refresh){refresh.disabled=true;await load();toast('Inbox refreshed');return}
  const messageAction=e.target.closest('[data-message-status]');if(messageAction){const row=messages.find(m=>m.id===messageAction.dataset.messageId);if(!row)return;messageAction.disabled=true;const next=messageAction.dataset.messageStatus;const {error}=await sb.from('visitor_messages').update({status:next}).eq('id',row.id);if(error){toast('Could not update message status');messageAction.disabled=false;return}row.status=next;updateMessageIndicators();renderMessages($('#v'));return}
  const all=e.target.closest('#mark-all-read');if(all){if(!notificationsReady)return;all.disabled=true;const {error}=await sb.from('admin_notifications').update({read_at:new Date().toISOString()}).eq('admin_user_id',adminUser.id).is('read_at',null);if(error){toast('Could not mark notifications as read');all.disabled=false;return}notifications=notifications.map(n=>({...n,read_at:n.read_at||new Date().toISOString()}));updateNotificationIndicators();view();return}
  const item=e.target.closest('[data-notification-id]');if(!item||!notificationsReady)return;const note=notifications.find(n=>n.id===item.dataset.notificationId);if(!note)return;
  if(!note.read_at){const readAt=new Date().toISOString(),{error}=await sb.from('admin_notifications').update({read_at:readAt}).eq('id',note.id).eq('admin_user_id',adminUser.id);if(error){toast('Could not update notification');return}note.read_at=readAt;updateNotificationIndicators()}
  if(note.entity_type==='quote_request')window.VENUS_ADMIN_NAVIGATE?.('quotes');else if(note.entity_type==='team_application')window.VENUS_ADMIN_NAVIGATE?.('team-applications');else if(note.entity_type==='visitor_message')window.VENUS_ADMIN_NAVIGATE?.('messages');else view();
});

(async()=>{
  try{
    const {data:{session},error:sessionError}=await sb.auth.getSession();
    if(sessionError)return gate('Could not restore your session',sessionError.message);
    if(!session)return gate('Sign in required','Your Venus session is not available in this browser. Sign in on this same website address, then reopen the admin dashboard.');
    const {data:a,error}=await sb.from('admin_users').select('user_id').eq('user_id',session.user.id).maybeSingle();
    if(error)return gate('Could not verify administrator access',error.message);
    if(!a)return gate('Access denied','This signed-in account is not listed in Venus administrator access.');
    adminUser=session.user;
    const {data:profile,error:profileError}=await sb.from('profiles').select('first_name,last_name,account_type').eq('id',adminUser.id).maybeSingle();
    if(profileError)throw profileError;adminProfile=profile||{};
    const display=[adminProfile.first_name,adminProfile.last_name].filter(Boolean).join(' ')||adminUser.email||'Administrator';
    $('#admin-name').textContent=display;$('#admin-avatar').textContent=display.split(/\\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase();
    await load();show();
  }catch(err){console.error(err);gate('Dashboard could not load',err?.message||'Please try again.')}
})();
})();
