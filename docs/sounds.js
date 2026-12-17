(()=>{
  const control=document.querySelector('#uiSound');
  let enabled=true,ctx;
  try{enabled=localStorage.getItem('flowway.sound')!=='off'}catch{}
  function render(){
    control.checked=enabled;
    if(control.tagName==='BUTTON'){
      control.setAttribute('aria-pressed',String(enabled));
      control.title=enabled?'Выключить звук':'Включить звук';
    }
  }
  render();
  control.addEventListener('click',()=>{
    enabled=!enabled;
    try{localStorage.setItem('flowway.sound',enabled?'on':'off')}catch{}
    render();
  });
  const web=control.tagName==='BUTTON';
  const clickable='button,summary,a,input[type=checkbox],[role=button]';
  let lastHover=-Infinity,lastMove=-Infinity,lastStep=-1;
  function tone(hz,to,duration,level,delay=0){
    const osc=ctx.createOscillator(),gain=ctx.createGain(),t=ctx.currentTime+delay;
    osc.type=web?'sine':'triangle';
    osc.frequency.setValueAtTime(hz,t);
    osc.frequency.exponentialRampToValueAtTime(to,t+duration*.65);
    gain.gain.setValueAtTime(.00001,t);
    gain.gain.linearRampToValueAtTime(level,t+.006);
    gain.gain.exponentialRampToValueAtTime(.00001,t+duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);osc.stop(t+duration+.005);
  }
  const tunes={
    start:[392,523,784],resume:[523,784],pause:[587,392],
    bonus:[659,988,1319],finish:[784,659,523],record:[523,659,784,1047,1319],
    lost:[349,294,196],exit:[330,247]
  };
  window.starSound=(event,combo=0)=>{
    if(!enabled)return;
    try{
      ctx??=new AudioContext();
      if(ctx.state==='suspended')ctx.resume().catch(()=>{});
      if(event==='hit'){
        tone(205,64,.25,.054);tone(139,80,.17,.031,.05);return;
      }
      if(event==='tick')return tone(690,510,.068,.017);
      if(event==='catch'){
        const f=[523,587,659,784,880][combo%5];
        tone(f*.95,f,.25,.038);tone(f*2.01,f*2,.14,.012,.009);return;
      }
      tunes[event]?.forEach((f,i)=>{
        tone(f*.99,f,.29,.028,i*.073);
        tone(f*2,f*2,.15,.008,i*.073);
      });
    }catch{}
  };
  function play(kind,n=0){
    if(!enabled)return;
    try{
      if(!ctx&&!navigator.userActivation?.hasBeenActive)return;
      ctx??=new AudioContext();
      if(ctx.state==='suspended')ctx.resume().catch(()=>{});
      const base=web?523.25:392;
      const note=(i,d=.14,v=.025,delay=0)=>{
        const f=base*2**(i/12);
        tone(f*1.025,f,d,v,delay);
      };
      if(kind==='hover')return note(web?12:7,.066,.007);
      if(kind==='slide')return note([0,2,4,7,9,12,14,16,19][n],.085,.015);
      if(kind==='switch'){note(n?0:7);note(n?7:0,.14,.022,.046);return}
      if(kind==='nav'){note(web?4:0,.115);note(web?12:5,.15,.016,.038);return}
      if(kind==='theme'){note(n*2);note(n*2+7,.2,.016,.05);return}
      if(kind==='chat'){note(0);note(7,.18,.02,.055);note(12,.23,.013,.11);return}
      if(kind==='main')return tone(280,660,.25,.035);
      if(kind==='close')return tone(web?710:490,255,.105,.022);
      if(web){note(7,.16);note(19,.09,.009,.014)}
      else tone(580,310,.075,.034);
    }catch{}
  }
  document.addEventListener('pointerover',e=>{
    if(!enabled||!e.isTrusted||e.pointerType!=='mouse'||e.buttons)return;
    const el=e.target.closest(clickable+',.sw');
    if(!el||el.disabled||el.contains(e.relatedTarget)||performance.now()-lastHover<160)return;
    lastHover=performance.now();play('hover');
  });
  document.addEventListener('pointerdown',()=>{lastStep=-1},{passive:true});
  document.addEventListener('input',e=>{
    const el=e.target;
    if(!enabled||!e.isTrusted||el.type!=='range')return;
    const lo=Number(el.min),step=Math.round(8*(el.valueAsNumber-lo)/(Number(el.max||100)-lo));
    if(step===lastStep||performance.now()-lastMove<85)return;
    lastStep=step;lastMove=performance.now();play('slide',step);
  });
  document.addEventListener('click',e=>{
    const el=e.target.closest(clickable);
    if(!e.isTrusted||!el||el.disabled||el.closest('#starGame'))return;
    if(el===control||el.type==='checkbox')return play('switch',el.checked);
    if(el.id==='helpOpen')return play(el.getAttribute('aria-expanded')==='true'?'chat':'close');
    if(el.id==='mainBtn')return play('main');
    if(el.matches('.aClose,.helpTop button,.lights button,#aManage'))return play('close');
    if(el.matches('.themes button,.terms button,.aTerms button,.aPresets button'))
      return play('theme',Array.from(el.parentElement.children).indexOf(el));
    if(el.matches('summary,a,#nav button,.aTabs button,#tariff'))return play('nav');
    play('tap');
  },false);
})();
