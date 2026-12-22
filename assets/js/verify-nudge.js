(()=>{
// Shows a banner to freelancers who are not yet verified. Reads the stored session; no second auth client.
try{
  const raw=sessionStorage.getItem('sb-xfaiafiftivdekhuqwnz-auth-token');if(!raw)return;
  const s=JSON.parse(raw),c=window.VENUS_SUPABASE_CONFIG;
  if(!s.access_token||!c||(s.expires_at&&s.expires_at*1000<Date.now()))return;
  const uid=s.user&&s.user.id;if(!/^[0-9a-f-]{36}$/i.test(uid||''))return;
  if(sessionStorage.getItem('venus_nudge_dismissed'))return;
  const h={apikey:c.publishableKey,Authorization:'Bearer '+s.access_token};
  Promise.all([fetch(`${c.url}/rest/v1/profiles?select=account_type&id=eq.${uid}`,{headers:h}),fetch(`${c.url}/rest/v1/account_status?select=verification_status&user_id=eq.${uid}`,{headers:h})])
    .then(rs=>Promise.all(rs.map(r=>r.ok?r.json():[])))
    .then(([p,a])=>{
      if(!p[0]||p[0].account_type!=='freelancer'||(a[0]&&a[0].verification_status==='verified'))return;
      const bar=document.createElement('div');
      bar.setAttribute('role','region');bar.setAttribute('aria-label','Verification reminder');
      bar.style.cssText='position:fixed;left:12px;right:12px;bottom:12px;z-index:85;background:#0b1b3d;color:#fff;border-radius:14px;padding:12px 16px;display:flex;gap:12px;align-items:center;flex-wrap:wrap;max-width:620px;margin:0 auto;box-shadow:0 12px 30px -10px rgba(0,0,0,.5);font:14px/1.4 system-ui,sans-serif';
      const t=document.createElement('span');t.style.flex='1';t.textContent='Complete your freelancer verification to start applying for jobs.';
      const l=document.createElement('a');l.href=(location.pathname.includes('/pages/')?'../':'')+'verify.html';l.textContent='Verify now';l.style.cssText='background:#3d7bff;color:#fff;padding:8px 14px;border-radius:99px;text-decoration:none;font-weight:600';
      const x=document.createElement('button');x.type='button';x.setAttribute('aria-label','Dismiss');x.textContent='×';x.style.cssText='background:none;border:0;color:#fff;font-size:20px;cursor:pointer';
      x.addEventListener('click',()=>{sessionStorage.setItem('venus_nudge_dismissed','1');bar.remove()});
      bar.append(t,l,x);document.body.appendChild(bar);
    }).catch(()=>{});
}catch(_){}
})();
