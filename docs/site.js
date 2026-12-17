const $=s=>document.querySelector(s),reduced=matchMedia('(prefers-reduced-motion:reduce)');
const motion=$('#motion');
function pause(on){document.body.classList.toggle('paused',on);motion.setAttribute('aria-label',on?'Включить анимацию':'Приостановить анимацию')}
pause(reduced.matches);
motion.onclick=()=>pause(!document.body.classList.contains('paused'));
for(const name of ['Стекло','Сакура','Закат','Сияние']){
 const b=document.createElement('button');b.textContent=name;b.setAttribute('aria-pressed',name==='Стекло');$('.themes').append(b);
}
function select(group,cb){
 const bar=$(group),buttons=Array.from(bar.children);
 buttons.forEach((b,i)=>b.onclick=()=>{
  buttons.forEach(x=>x.setAttribute('aria-pressed',x===b));
  bar.style.setProperty('--at',i);cb(i,b.textContent)
 });
}
function show(el){if(!reduced.matches)el.animate([{opacity:.48,transform:'scale(.977)'},{opacity:1,transform:'none'}],{duration:410,easing:'ease-out'})}
select('.themes',(i,name)=>{
 const pic=$('#screen');pic.alt='Flowway в теме '+name;pic.onload=()=>show(pic);pic.src=['main','sakura','sun','aurora'][i]+'.png'
});
select('.terms',i=>{
 $('#price').textContent=['149 ₽','749 ₽','1 299 ₽'][i];$('#period').textContent=['За 1 месяц','За 6 месяцев','За 1 год'][i];show($('#price'));
 const buy=$('#buyLink');if(buy)buy.href='https://flowway.pages.dev/checkout?m='+[1,6,12][i];
});
const observer=new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting){e.target.classList.add('revealed');observer.unobserve(e.target)}}));
document.querySelectorAll('.reveal').forEach(s=>observer.observe(s));
fetch('https://api.github.com/repos/fri3nddev2143/flowway/releases/latest').then(r=>r.ok?r.json():null).then(j=>{const ver=j?.tag_name?.replace(/^v/i,'');const a=(j?.assets||[]).find(x=>String(x.name).toLowerCase()==='flowwaysetup.exe');const d=ver?{version:ver,download:a?.browser_download_url}:null;
 if(!d||!d.version)return;
 const v=$('#siteVer');if(v)v.textContent='Версия '+d.version+' · Windows x64';
 if(d.download)document.querySelectorAll('a[href*="FlowwaySetup.exe"]').forEach(a=>{a.href=d.download});
}).catch(()=>{});
