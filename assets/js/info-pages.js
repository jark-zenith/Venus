(() => {
"use strict";
const groups=[
{title:"For clients",links:[["How to hire","how-to-hire"],["Talent marketplace","talent-marketplace"],["Project catalog","project-catalog"],["Venus Business","venus-business"],["Enterprise","enterprise"]]},
{title:"For talent",links:[["How to find work","how-to-find-work"],["Direct contracts","direct-contracts"],["Find freelance jobs","freelance-jobs"],["Venus Academy","venus-academy"],["Success stories","success-stories"]]},
{title:"Resources",links:[["Help & support","help"],["Blog","blog"],["Community","community"],["Affiliate program","affiliate-program"],["Free business tools","business-tools"]]},
{title:"Company",links:[["About us","about"],["Leadership","leadership"],["Careers","careers"],["Trust, safety & security","trust-and-safety"],["Contact us","contact"]]}
];
const socials=["LinkedIn","Facebook","X","Instagram","YouTube","TikTok"];
const makeLink=item=>'<a href="./'+item[1]+'.html">'+item[0]+'</a>';
const makeGroupLinks=group=>group.links.map(makeLink).join("");
const header='<header class="site-header"><div class="page-wrap site-nav">'+
'<a class="venus-logo" href="../index.html#top" aria-label="Venus home"><span class="venus-mark">V<i>✦</i><i>✧</i></span>enus</a>'+
'<nav class="desktop-nav" aria-label="Main navigation">'+groups.map(group=>'<details class="nav-group"><summary>'+group.title+'</summary><div class="nav-panel">'+makeGroupLinks(group)+'</div></details>').join("")+'</nav>'+
'<span class="nav-spacer"></span><a class="nav-action" href="../index.html?auth=login">Log in</a><a class="nav-action primary" href="../index.html?auth=signup">Sign up</a>'+
'<button class="mobile-toggle" type="button" aria-label="Open navigation" aria-expanded="false" aria-controls="mobile-nav">☰</button></div>'+
'<nav class="mobile-nav page-wrap" id="mobile-nav" aria-label="Mobile navigation" hidden>'+
groups.map(group=>'<details><summary>'+group.title+'</summary>'+makeGroupLinks(group)+'</details>').join("")+
'<div class="mobile-actions"><a class="nav-action" href="../index.html?auth=login">Log in</a><a class="nav-action primary" href="../index.html?auth=signup">Sign up</a></div></nav></header>';
const footer='<footer class="site-footer"><div class="page-wrap"><div class="footer-grid">'+
groups.map(group=>'<section class="footer-column"><h2>'+group.title+'</h2>'+makeGroupLinks(group)+'</section>').join("")+
'</div><div class="footer-socials" aria-label="Venus social accounts">'+socials.map(name=>'<span class="social-placeholder" aria-label="'+name+' account coming soon">'+name+'<small>Coming soon</small></span>').join("")+'</div>'+
'<div class="footer-bottom"><span>© 2026 Venus Global Inc. · A Pruden Technologies product</span><a href="../index.html#top">Venus home</a></div></div></footer>';
const headerMount=document.getElementById("site-header"),footerMount=document.getElementById("site-footer");
if(headerMount)headerMount.innerHTML=header;if(footerMount)footerMount.innerHTML=footer;
const toggle=document.querySelector(".mobile-toggle"),mobileNav=document.getElementById("mobile-nav");
if(toggle&&mobileNav){
toggle.addEventListener("click",()=>{const opening=mobileNav.hidden;mobileNav.hidden=!opening;toggle.setAttribute("aria-expanded",String(opening));toggle.setAttribute("aria-label",opening?"Close navigation":"Open navigation");toggle.textContent=opening?"×":"☰";});
document.addEventListener("keydown",event=>{if(event.key==="Escape"&&!mobileNav.hidden){mobileNav.hidden=true;toggle.setAttribute("aria-expanded","false");toggle.setAttribute("aria-label","Open navigation");toggle.textContent="☰";toggle.focus();}});
}
document.querySelectorAll(".desktop-nav details").forEach(item=>item.addEventListener("toggle",()=>{if(item.open)document.querySelectorAll(".desktop-nav details").forEach(other=>{if(other!==item)other.open=false;});}));

// Slow sliding background photos in the page hero (Unsplash), chosen per section.
const SLIDES={"For clients": ["f", "d", "c", "g"], "For talent": ["j", "h", "b", "i"], "Resources": ["i", "b", "g", "a"], "Company": ["e", "g", "f", "a"]};
const U=(id,w)=>"https://images.unsplash.com/"+id+"?auto=format&fit=crop&w="+w+"&q=55";
const IDS={"a": "photo-1522071820081-009f0129c71c", "b": "photo-1519389950473-47ba0277781c", "c": "photo-1531482615713-2afd69097998", "d": "photo-1553877522-43269d4ea984", "e": "photo-1521737604893-d14cc237f11d", "f": "photo-1556761175-5973dc0f32e7", "g": "photo-1497366216548-37526070297c", "h": "photo-1551434678-e076c223a692", "i": "photo-1460925895917-afdab827c52f", "j": "photo-1573164713988-8665fc963095"};
const hero=document.querySelector(".page-hero"),set=SLIDES[document.body.dataset.pageGroup];
if(hero&&set){const wrap=document.createElement("div");wrap.className="slides";wrap.setAttribute("aria-hidden","true");
wrap.innerHTML=set.map((k,n)=>'<img src="'+U(IDS[k],1280)+'" srcset="'+U(IDS[k],640)+' 640w, '+U(IDS[k],1280)+' 1280w, '+U(IDS[k],1920)+' 1920w" sizes="100vw" alt="" width="1600" height="1000" decoding="async"'+(n?' loading="lazy"':'')+'>').join("");
hero.prepend(wrap);hero.classList.add("has-slides");}
const icon=document.createElement("link");icon.rel="icon";icon.type="image/svg+xml";icon.href="../assets/favicon.svg";document.head.appendChild(icon);
})();
