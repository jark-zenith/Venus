(() => {
"use strict";
const infoPagesScript=document.currentScript;
const currentPath=window.location.pathname.replace(/\/+$/,"")||"/";
const privatePaths=["/admin","/account","/verify","/workspace","/checkout","/cart","/login","/signup","/host-meeting/new","/host-meeting/join","/host-meeting/meeting"];
const isPublicInfoPage=!privatePaths.some(path=>currentPath===path||currentPath.startsWith(path+"/"));
if(infoPagesScript?.src&&isPublicInfoPage&&!document.querySelector('script[src*="webmcp.js"]')){
  const webmcpScript=document.createElement("script");
  webmcpScript.src=new URL("./webmcp.js",infoPagesScript.src).href;
  webmcpScript.async=true;
  document.head.appendChild(webmcpScript);
}
const groups=[
{title:"For clients",links:[["Browse services","/services"],["Request a quote","/pages/digital-solutions"],["Post a job","/pages/how-to-hire"],["Browse talent","/pages/talent-marketplace"],["How to hire","/pages/how-to-hire"],["How it works","/pages/how-to-hire"],["Talent marketplace","/pages/talent-marketplace"],["Project catalog","/pages/project-catalog"],["Venus Business","/pages/venus-business"],["Enterprise","/pages/enterprise"]]},
{title:"For talent",links:[["Find freelance jobs","/pages/freelance-jobs"],["Create a profile","/?auth=signup"],["How to find work","/pages/how-to-find-work"],["Direct contracts","/pages/direct-contracts"],["Venus Academy","/pages/venus-academy"],["Success stories","/pages/success-stories"]]},
{title:"Resources",links:[["Product updates","/pages/blog"],["Help & support","/pages/help"],["Blog","/pages/blog"],["Community","/pages/community"],["Affiliate program","/pages/affiliate-program"],["Free business tools","/pages/business-tools"]]},
{title:"Company",links:[["About us","/pages/about"],["Leadership","/pages/leadership"],["Careers","/pages/careers"],["Trust, safety & security","/pages/trust-and-safety"],["Contact us","/pages/contact"]]}
];
const socials=[{name:"LinkedIn"},{name:"TikTok",url:"https://www.tiktok.com/@teravex.ai"}];
const makeSocial=item=>item.url
  ? '<a class="social-placeholder" href="'+item.url+'" target="_blank" rel="noopener noreferrer" aria-label="Venus Work on '+item.name+'">'+item.name+'<small>Visit profile</small></a>'
  : '<span class="social-placeholder" aria-label="'+item.name+' account coming soon">'+item.name+'<small>Coming soon</small></span>';
const makeLink=item=>'<a href="'+item[1]+'">'+item[0]+'</a>';
const makeGroupLinks=group=>group.links.map(makeLink).join("");
const header='<header class="site-header"><div class="page-wrap site-nav">'+
'<a class="venus-logo" href="/" aria-label="Venus home"><span class="venus-mark">V<i>✦</i><i>✧</i></span>enus</a>'+
'<nav class="desktop-nav" aria-label="Main navigation">'+groups.map(group=>'<details class="nav-group"><summary>'+group.title+'</summary><div class="nav-panel">'+makeGroupLinks(group)+'</div></details>').join("")+'</nav>'+
'<a class="nav-action" href="/services">Services</a><a class="nav-action" href="/movie-shop">Movie Shop</a><span class="nav-spacer"></span><a class="nav-action" id="venus-login-link" href="/?auth=login">Log in</a><a class="nav-action primary" id="venus-signup-link" href="/?auth=signup">Sign up</a>'+
'<button class="mobile-toggle" type="button" aria-label="Open navigation" aria-expanded="false" aria-controls="mobile-nav">☰</button></div>'+
'<nav class="mobile-nav page-wrap" id="mobile-nav" aria-label="Mobile navigation" hidden>'+
groups.map(group=>'<details><summary>'+group.title+'</summary>'+makeGroupLinks(group)+'</details>').join("")+
'<div class="mobile-primary-links"><a href="/services">Services</a><a href="/pages/digital-solutions">Digital Solutions</a><a href="/movie-shop">Movie Shop</a></div>'+
'<div class="mobile-actions"><a class="nav-action" id="venus-mobile-login-link" href="/?auth=login">Log in</a><a class="nav-action primary" id="venus-mobile-signup-link" href="/?auth=signup">Sign up</a></div></nav></header>';
const footer='<footer class="site-footer"><div class="page-wrap"><div class="footer-grid">'+
groups.map(group=>'<section class="footer-column"><h2>'+group.title+'</h2>'+makeGroupLinks(group)+'</section>').join("")+
'</div><div class="footer-socials" aria-label="Venus social accounts">'+socials.map(makeSocial).join("")+'</div>'+
'<div class="footer-bottom"><span>© 2026 Venus Digital Solutions · Operated by an individual sole proprietor</span><span><a href="/legal/terms.html">Terms</a> · <a href="/legal/privacy.html">Privacy</a> · <a href="/legal/cookies.html">Cookies</a> · <a href="/legal/refunds.html">Refunds</a> · <a href="/legal/acceptable-use.html">Acceptable use</a> · <a href="/legal/freelancer-agreement.html">Freelancer status</a></span><a href="/">Venus home</a></div></div></footer>';
const headerMount=document.getElementById("site-header"),footerMount=document.getElementById("site-footer");
if(headerMount)headerMount.innerHTML=header;if(footerMount)footerMount.innerHTML=footer;
const toggle=document.querySelector(".mobile-toggle"),mobileNav=document.getElementById("mobile-nav");
if(toggle&&mobileNav){
toggle.addEventListener("click",()=>{const opening=mobileNav.hidden;mobileNav.hidden=!opening;toggle.setAttribute("aria-expanded",String(opening));toggle.setAttribute("aria-label",opening?"Close navigation":"Open navigation");toggle.textContent=opening?"×":"☰";});
document.addEventListener("keydown",event=>{if(event.key==="Escape"&&!mobileNav.hidden){mobileNav.hidden=true;toggle.setAttribute("aria-expanded","false");toggle.setAttribute("aria-label","Open navigation");toggle.textContent="☰";toggle.focus();}});
}
document.querySelectorAll(".desktop-nav details").forEach(item=>item.addEventListener("toggle",()=>{if(item.open)document.querySelectorAll(".desktop-nav details").forEach(other=>{if(other!==item)other.open=false;});}));

// Slow sliding background photos in the page hero (Unsplash), chosen per section.
const SLIDES={"For clients": ["f", "d", "c", "g"], "For talent": ["j", "h", "b", "i"], "Resources": ["i", "b", "g", "a"], "Company": ["e", "g", "f", "a"], "Digital Solutions": ["h", "i", "b", "a"]};
const U=(k,w)=>"../assets/img/"+k+"-"+w+".jpg";
const hero=document.querySelector(".page-hero"),set=SLIDES[document.body.dataset.pageGroup];
if(hero&&set){const wrap=document.createElement("div");wrap.className="slides";wrap.setAttribute("aria-hidden","true");
wrap.innerHTML=set.map((k,n)=>'<img src="'+U(k,1280)+'" srcset="'+U(k,640)+' 640w, '+U(k,1280)+' 1280w, '+U(k,1920)+' 1920w" sizes="100vw" alt="" width="1600" height="1000" decoding="async"'+(n?' loading="lazy"':'')+'>').join("");
hero.prepend(wrap);hero.classList.add("has-slides");const pb=document.createElement("button");pb.type="button";pb.className="slide-pause";pb.setAttribute("aria-pressed","false");pb.setAttribute("aria-label","Pause background slideshow");pb.textContent="⏸";pb.addEventListener("click",()=>{const p=wrap.classList.toggle("paused");pb.setAttribute("aria-pressed",String(p));pb.textContent=p?"▶":"⏸";pb.setAttribute("aria-label",p?"Play background slideshow":"Pause background slideshow")});hero.appendChild(pb);}
const icon=document.createElement("link");icon.rel="icon";icon.type="image/svg+xml";icon.href="../assets/favicon.svg";document.head.appendChild(icon);

// Keep the shared information-page header in sync with the same Supabase session
// used by the Venus homepage. Supabase persists this session in same-origin storage.
const loadScript=(src,integrity)=>new Promise((resolve,reject)=>{
  const script=document.createElement("script");
  script.src=src;
  if(integrity){script.integrity=integrity;script.crossOrigin="anonymous";}
  script.onload=resolve;
  script.onerror=()=>reject(new Error("Could not load "+src));
  document.head.appendChild(script);
});
const syncInformationPageAuth=async()=>{
  const loginLinks=[document.getElementById("venus-login-link"),document.getElementById("venus-mobile-login-link")].filter(Boolean);
  const signupLinks=[document.getElementById("venus-signup-link"),document.getElementById("venus-mobile-signup-link")].filter(Boolean);
  const renderLink=(link,kind,user)=>{
    if(!link)return;
    if(user&&kind==="login"){link.hidden=true;return;}
    link.hidden=false;
    if(user){
      link.href="/account";
      link.className="nav-profile-avatar";
      link.textContent="";
      const metadata=user.user_metadata||{};
      const picture=[metadata.avatar_url,metadata.picture,metadata.photo_url].find(value=>typeof value==="string"&&value.startsWith("https://"));
      const label=(metadata.full_name||metadata.name||user.email||"Venus").trim();
      if(picture){
        const img=document.createElement("img");
        img.src=picture;img.alt="";img.referrerPolicy="no-referrer";img.loading="lazy";
        link.appendChild(img);
      }else{
        link.textContent=label.split(/\s+/).slice(0,2).map(part=>part[0]).join("").toUpperCase();
      }
      link.setAttribute("aria-label","Open your Venus profile");
      link.title="Your profile";
    }else{
      link.href=kind==="login"?"/?auth=login":"/?auth=signup";
      link.className=kind==="login"?"nav-action":"nav-action primary";
      link.textContent=kind==="login"?"Log in":"Sign up";
      link.removeAttribute("aria-label");
      link.removeAttribute("title");
    }
  };
  const render=session=>{
    const user=session?.user||null;
    loginLinks.forEach(link=>renderLink(link,"login",user));
    signupLinks.forEach(link=>renderLink(link,"signup",user));
  };
  try{
    if(!window.supabase?.createClient){
      await loadScript("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0","sha384-WNkkpSDVun++lc5olg6hk3UJoG6WIndnfdfLtjOTYBJYWqroRMUETn46wGgXAmM5");
    }
    const configUrl=infoPagesScript?.src?new URL("./supabase-config.js",infoPagesScript.src).href:"/assets/js/supabase-config.js";
    if(typeof window.getVenusSupabaseClient!=="function")await loadScript(configUrl);
    const config=window.VENUS_SUPABASE_CONFIG;
    if(!config?.url||!config?.publishableKey||typeof window.getVenusSupabaseClient!=="function")throw new Error("Venus authentication configuration is unavailable.");
    // Shared per-page client: avoids competing session-refresh timers.
    const client=window.getVenusSupabaseClient();
    client.auth.onAuthStateChange((_event,session)=>render(session));
    const {data,error}=await client.auth.getSession();
    if(error)throw error;
    render(data.session);
  }catch(error){
    console.error("Venus information-page authentication could not be initialized:",error);
  }
};
void syncInformationPageAuth();

})();
