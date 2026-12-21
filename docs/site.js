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
 const buy=$('#buyLink');if(buy)buy.href='/checkout?m='+[1,6,12][i];
});
const observer=new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting){e.target.classList.add('revealed');observer.unobserve(e.target)}}));
document.querySelectorAll('.reveal').forEach(s=>observer.observe(s));
const dlDlg=$('#dlDlg');
if(dlDlg){
 document.querySelectorAll('[data-dl-open]').forEach(el=>el.addEventListener('click',e=>{
  e.preventDefault();
  if(!dlDlg.open)dlDlg.showModal();
 }));
 const closeBtn=$('#dlClose');
 if(closeBtn)closeBtn.onclick=()=>dlDlg.close();
 dlDlg.addEventListener('click',e=>{
  if(e.target!==dlDlg)return;
  const r=dlDlg.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dlDlg.close();
 });
}
fetch('/release.json').then(r=>r.ok?r.json():null).catch(()=>null).then(async d=>{
 if(!d?.androidVersion){
   try {
     const res=await fetch('https://api.github.com/repos/fri3nddev2143/flowway/releases/latest');
     if(res.ok){
       const j=await res.json(), apk=j.assets.find(a=>/^Flowway-\d+\.\d+\.\d+\.apk$/.test(a.name));
       d={version:j.tag_name.replace(/^v/i,''),androidVersion:apk?.name.slice(8,-4),android:apk?.browser_download_url};
     }
   }catch{}
 }
 if(!d?.version)return;
 const pc='Windows x64 · '+d.version, android='Android · '+(d.androidVersion||'ожидает публикации');
 $('#siteVer').textContent=pc+'  /  '+android;
 $('#dlVer').textContent='Выберите устройство';
 $('#winVersion').textContent='Версия '+d.version;
 $('#androidVersion').textContent=d.androidVersion?'Версия '+d.androidVersion:'Скоро';
 if(!d.android)$('#dlAnd .dlAct').textContent='Открыть релизы →';
 if(d.download){const w=$('#dlWin');if(w)w.href=d.download}
 if(d.android){const a=$('#dlAnd');if(a)a.href=d.android}
}).catch(()=>{});
