(()=>{
 const modal=document.querySelector('#starGame'),field=modal.querySelector('canvas'),g=field.getContext('2d');
 const ui=id=>modal.querySelector('#'+id),action=ui('starAction'),cover=ui('starCover'),pause=ui('starPause');
 let best=0;
 try{best=Number(localStorage.getItem('fw.starBest'))||0}catch{}
 let state='ready',score,combo,life,elapsed,last,frame,next,x,target,objects,sparks,left,right;
 const quiet=matchMedia('(prefers-reduced-motion: reduce)');
 const sound=(...args)=>window.starSound?.(...args);
 let labels=[],tilt=0,bounce=0,hurt=0;
 function pulse(id){
   if(!quiet.matches)ui(id).animate([{transform:'scale(1)'},{transform:'scale(1.13)',offset:.28},{transform:'scale(1)'}],{duration:300});
 }
 const w=600,h=480,base=425;
 const sky=g.createLinearGradient(0,0,0,h);
 ['#080e2c','#252467','#44539a','#1e2357'].forEach((c,i)=>sky.addColorStop(i/3,c));
 function glow(cx,cy,r,color){
   const light=g.createRadialGradient(cx,cy,0,cx,cy,r);
   light.addColorStop(0,color);light.addColorStop(1,'transparent');
   g.fillStyle=light;g.fillRect(cx-r,cy-r,r*2,r*2);
 }
 function star(a,b,r,color){
   g.beginPath();
   for(let k=0;k<8;k++){
     const ang=k*Math.PI/4,rad=k%2?r*.34:r;
     g.lineTo(a+rad*Math.cos(ang),b+rad*Math.sin(ang));
   }
   g.closePath();g.fillStyle=color;g.fill();
 }
 function draw(){
   g.fillStyle=sky;g.fillRect(0,0,w,h);
   const t=quiet.matches?0:elapsed;
   glow(130+70*Math.sin(t*.45),115,260,'#2afbc149');glow(460+60*Math.sin(t*.33),190,280,'#af83ff58');
   for(let i=0;i<86;i++)star((71*i)%w,(i*i*13)%360,1+i%3*.52+.65*Math.sin(i+t*2.4),'#e3ffff9c');
   for(let j=0;j<3;j++){
     g.fillStyle=['#303567','#1b2553','#111b40'][j];g.beginPath();g.moveTo(0,h);
     for(let i=0;i<=w;i+=12)g.lineTo(i,325+j*43+Math.sin(i/67+j*4)*34+Math.cos(i/21)*13+Math.sin(i)*9);
     g.lineTo(w,h);g.fill();
   }
   for(const o of objects){
     const color=o.bad?'#ff637f':'#fff1ad';
     glow(o.x,o.y,37,o.bad?'#ff346066':'#ffd96b66');
     if(o.bad){
       g.save();g.translate(o.x,o.y);g.rotate(quiet.matches?0:o.y/65);g.fillStyle=color;g.fillRect(-10,-10,20,20);
       g.strokeStyle='#581b42';g.lineWidth=3;g.strokeRect(-4,-4,8,8);g.restore();
     }else{
       g.save();g.translate(o.x,o.y);
       if(!quiet.matches){
         for(let i=1;i<=4;i++)star(3*Math.sin(t*6+i),-i*10,5-i,'#ffe6a785');
         g.rotate(.28*Math.sin(t*5+o.x));
       }
       star(0,0,16+2*Math.sin(t*6),color);star(0,0,8,'#fff');g.restore();
     }
   }
   for(const p of sparks)star(p.x,p.y,10*p.age,p.color);
   glow(x,base,59+bounce*26,hurt?'#ff648990':'#6dfced80');
   if(!quiet.matches&&bounce>0){
     g.save();g.strokeStyle=hurt?'#ff819d':'#fff9bf';g.lineWidth=2;
     g.globalAlpha=bounce;g.beginPath();g.arc(x,base-5,27+55*(1-bounce),0,Math.PI*2);g.stroke();g.restore();
   }
   g.save();g.translate(x,base+2*Math.sin(t*4));
   if(!quiet.matches){g.rotate(tilt);g.scale(1+bounce*.1,1-bounce*.11)}
   g.fillStyle=hurt?'#ffc4d2':'#ddfaff';g.beginPath();
   g.moveTo(-26,12);g.bezierCurveTo(-49,12,-46,-13,-24,-12);g.bezierCurveTo(-19,-36,14,-35,19,-12);g.bezierCurveTo(45,-16,48,12,25,12);g.fill();
   g.fillStyle='#284e88';for(const dx of [-9,9])g.fillRect(dx-2,-8,4,6);
   g.strokeStyle='#284e88';g.lineWidth=2;g.beginPath();g.arc(0,hurt?3:-3,4,0,Math.PI,!!hurt);g.stroke();g.restore();
   for(const p of labels){
     g.save();g.textAlign='center';g.font='bold 21px Segoe UI, sans-serif';
     g.globalAlpha=Math.min(1,p.life*4);g.fillStyle=p.color;g.shadowBlur=8;g.shadowColor='#0b102b';
     g.fillText(p.text,p.x,base-56-(quiet.matches?0:(.8-p.life)*64));g.restore();
   }
 }
 function hud(){
   ui('starScore').textContent=score+' очков · ×'+Math.min(4,1+Math.floor(combo/5));
   ui('starLives').textContent='♥'.repeat(life)+'♡'.repeat(3-life);
   ui('starTime').textContent=Math.ceil(45-elapsed)+' с';
 }
 function reset(){
   labels=[];tilt=bounce=hurt=0;ui('starTime').classList.remove('ending');score=combo=elapsed=0;life=3;next=.25;objects=[];sparks=[];x=target=300;left=right=false;hud();draw();
 }
 function stop(mode,title){
   cancelAnimationFrame(frame);state=mode;left=right=false;
   cover.hidden=false;pause.disabled=true;
   ui('starTitle').textContent=title;
   ui('starBest').textContent=(mode==='end'?score+' очков · ':'')+'Рекорд '+best;
   action.textContent=mode==='paused'?'Продолжить':mode==='end'?'Ещё раз':'Начать';
   if(modal.open)action.focus({preventScroll:true});
 }
 function loop(now){
   const dt=Math.min(.05,(now-last)/1000);last=now;elapsed=Math.min(45,elapsed+dt);
   const seconds=Math.ceil(45-elapsed);
   if(seconds<=5&&seconds>0&&ui('starTime').textContent!==seconds+' с'){
     ui('starTime').classList.add('ending');sound('tick');pulse('starTime');
   }
   labels=labels.filter(p=>(p.life-=dt)>0);
   bounce=Math.max(0,bounce-dt*3.7);hurt=Math.max(0,hurt-dt);
   const before=x;
   if(left||right)target=x+(Number(right)-Number(left))*dt*530;
   target=Math.min(w-40,Math.max(40,target));x+=Math.max(-dt*1100,Math.min(dt*1100,target-x));
   tilt+=(Math.max(-.18,Math.min(.18,(x-before)*.016))-tilt)*Math.min(1,dt*12);
   if(elapsed>=next){
     const bad=elapsed>3&&Math.random()<.24;
     objects.push({x:44+Math.random()*512,y:-15,bad,v:142+elapsed*3.4});
     next+=.74-elapsed*.008;
   }
   sparks=sparks.filter(p=>(p.age-=dt)>0);
   for(const p of sparks){p.x+=p.vx*dt;p.y+=p.vy*dt;p.vy+=430*dt}
   objects=objects.filter(o=>{
     o.y+=dt*o.v;
     if(o.y>=base-34&&o.y<=base+17&&Math.abs(o.x-x)<46){
       const gain=10*Math.min(4,1+Math.floor(combo/5));
       bounce=1;
       if(o.bad){life--;combo=0;hurt=.32;sound('hit');pulse('starLives')}
       else{score+=gain;combo++;sound(combo%5===0&&combo<=15?'bonus':'catch',combo-1);pulse('starScore')}
       const bonus=!o.bad&&combo%5===0&&combo<=15;
       labels.push({x:Math.max(70,Math.min(530,x)),life:.8,color:o.bad?'#ffc1cd':'#fff2ad',
         text:o.bad?'−1 ♥':'+'+gain+(bonus?'  ×'+(1+combo/5):'')});
       if(!quiet.matches)
       for(let i=0;i<9;i++)sparks.push({x:o.x,y:o.y,vx:Math.sin(i*4)*120,vy:-50-Math.random()*155,age:.48,color:o.bad?'#ff799d':'#fff2ad'});
       return false;
     }
     if(o.y>base+17){if(!o.bad)combo=0;return false}
     return true;
   });
   hud();draw();
   if(!life||elapsed>=45){
     const record=score>best;
     if(record){best=score;try{localStorage.setItem('fw.starBest',best)}catch{}}
     sound(record?'record':life?'finish':'lost');
     stop('end',record?'Новый рекорд!':life?'Время вышло':'Облако устало');return;
   }
   frame=requestAnimationFrame(loop);
 }
 document.querySelector('#starOpen').onclick=()=>{modal.showModal();reset();stop('ready','Звездопад')};
 ui('starExit').onclick=()=>modal.close();
 modal.addEventListener('close',()=>sound('exit'));
 modal.onclose=()=>{if(!modal.open){cancelAnimationFrame(frame);state='closed'}};
 action.onclick=()=>{
   if(state==='running')return;
   sound(state==='paused'?'resume':'start');
   if(state!=='paused')reset();
   state='running';cover.hidden=true;pause.disabled=false;field.focus();last=performance.now();frame=requestAnimationFrame(loop);
 };
 function freeze(){if(state==='running'){sound('pause');stop('paused','Пауза')}}
 pause.onclick=freeze;window.addEventListener('blur',freeze);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)freeze()});
 modal.onkeydown=e=>{
   if(state!=='running')return;
   if(e.key==='ArrowLeft')left=true;
   else if(e.key==='ArrowRight')right=true;
   else if(e.code==='Space'&&e.target===field)freeze();
   else return;
   e.preventDefault();
 };
 modal.onkeyup=e=>{if(e.key==='ArrowLeft')left=false;if(e.key==='ArrowRight')right=false};
 field.onpointerdown=field.onpointermove=e=>{
   if(state!=='running')return;
   const r=field.getBoundingClientRect();target=(e.clientX-r.left)*w/r.width;
 };
})();