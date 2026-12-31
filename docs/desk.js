'use strict';
const $=s=>document.querySelector(s),dialog=$('dialog'),content=$('#content');
const hex=n=>Array.from(crypto.getRandomValues(new Uint8Array(n)),v=>v.toString(16).padStart(2,'0')).join('');
const date=t=>new Date(t).toLocaleString('ru-RU',{dateStyle:'medium',timeStyle:'short'});
let admin='',timer;
function el(tag,text,cls=''){
  const e=document.createElement(tag);e.textContent=text;e.className=cls;return e;
}
const motion=matchMedia('(prefers-reduced-motion: reduce)');
const sound=button('Звук',()=>{});
sound.id='sound';
$('header').append(sound);
let enabled=true,audio,lastHover=0;
try{enabled=localStorage.getItem('flowway.sound')!=='off'}catch{}
function soundState(){
  sound.setAttribute('aria-pressed',String(enabled));
  sound.setAttribute('aria-label',enabled?'Выключить звук':'Включить звук');
  sound.textContent=enabled?'Звук вкл':'Звук выкл';
}
soundState();
window.addEventListener('storage',e=>{
  if(e.key==='flowway.sound'){enabled=e.newValue!=='off';soundState()}
});
function play(kind){
  if(!enabled||(!audio&&kind==='hover'))return;
  try{
    audio??=new AudioContext();
    if(audio.state==='suspended')audio.resume().catch(()=>{});
    const notes={hover:[610],tap:[350,690],pick:[440,659],open:[392,587],done:[392,494,587,784],error:[330,247],close:[415,311]}[kind];
    const short=kind==='tap'||kind==='hover';
    notes.forEach((hz,i)=>{
      const osc=audio.createOscillator(),g=audio.createGain(),t=audio.currentTime+i*(short?.009:.068);
      const end=t+(short?.095:kind==='done'?.52:.29);
      osc.frequency.setValueAtTime(hz*1.016,t);
      osc.frequency.exponentialRampToValueAtTime(hz,t+.042);
      g.gain.setValueAtTime(.00001,t);
      g.gain.linearRampToValueAtTime(kind==='hover'?.008:short?.018:.031,t+.009);
      g.gain.exponentialRampToValueAtTime(.00001,end);
      osc.connect(g).connect(audio.destination);osc.start(t);osc.stop(end);
    });
  }catch{}
}
sound.onclick=()=>{
  enabled=!enabled;soundState();
  try{localStorage.setItem('flowway.sound',enabled?'on':'off')}catch{}
  play('pick');
};
document.addEventListener('pointerover',e=>{
  const b=e.target.closest('button,summary,.units label,.brand');
  if(e.pointerType==='mouse'&&b&&!b.contains(e.relatedTarget)&&performance.now()-lastHover>190){
    lastHover=performance.now();play('hover');
  }
});
document.addEventListener('click',e=>{
  const b=e.target.closest('button,summary');
  if(b&&b!==sound&&!b.closest('dialog form'))play(b.matches('[data-m],summary')?'pick':'tap');
},true);
function clearHint(input){
  input.removeAttribute('aria-invalid');
  input.removeAttribute('aria-describedby');
  document.getElementById(input.id+'Hint')?.remove();
}
function hint(input,text){
  clearHint(input);
  const msg=el('div',text,'hint');msg.id=input.id+'Hint';msg.role='alert';
  (input.id==='qty'?input.closest('.line'):input).after(msg);
  input.setAttribute('aria-invalid','true');input.setAttribute('aria-describedby',msg.id);
  input.focus();play('error');
}
for(const form of document.querySelectorAll('form:not([method="dialog"])')){
  form.noValidate=true;
  form.addEventListener('input',e=>{if(e.target.required)clearHint(e.target)});
  form.addEventListener('submit',e=>{
    for(const input of form.querySelectorAll('input[required]')){
      if(input.type!=='number')input.value=input.value.trim();
      if(input.validity.valid)continue;
      e.preventDefault();e.stopImmediatePropagation();
      const messages={device:'Введите код установки из 32 символов (0–9, A–F).',receipt:'Вставьте код заказа из 64 символов (0–9, a–f).',password:'Введите код из окна запуска сервера.',qty:'Укажите целое число от 1 до 9 999.',pCode:'Код: 3–24 латинских буквы, цифры, _ или -.',pVal:'Укажите срок (напр. 3d, 1m) или скидку 5–90.'};
      hint(input,messages[input.id]);break;
    }
  },true);
}
function confirmRevoke(device){
  return new Promise(resolve=>{
    const yes=button('Отозвать доступ',()=>dialog.close('revoke'),'red');
    dialog.returnValue='';
    dialog.addEventListener('close',()=>resolve(dialog.returnValue==='revoke'),{once:true});
    modal(el('h2','Отозвать доступ?'),el('p','Все ключи этой установки перестанут действовать. VPN отключится. Отменить действие нельзя.'),el('code',device),yes);
    $('dialog form button').focus();
  });
}
function dismiss(){
  if(motion.matches||!dialog.animate)return dialog.close('');
  const anim=dialog.animate([{opacity:1},{opacity:0,transform:'translateY(8px) scale(.97)'}],145);
  anim.onfinish=()=>{if(dialog.open)dialog.close('')};
}
dialog.addEventListener('cancel',e=>{e.preventDefault();dismiss()});
$('dialog form').onsubmit=e=>{e.preventDefault();dismiss()};
dialog.addEventListener('close',()=>{if(!dialog.open&&!$('#result:not([hidden])'))play('close')});

function notice(text){
  const n=$('#notice');(dialog.open?dialog:document.body).append(n);
  if(!motion.matches)n.animate?.([{opacity:0,translate:'0 8px'},{opacity:1,translate:'0 0'}],230);
  n.textContent=text;n.hidden=false;clearTimeout(timer);timer=setTimeout(()=>n.hidden=true,3600);
}
function task(button,fn){
  return async event=>{
    event?.preventDefault();if(button.disabled)return;
    button.disabled=true;
    try{await fn()}catch(e){if(button.closest('#login')&&e.message==='Проверьте код входа')hint($('#password'),'Код не подошёл. Скопируйте текущий код из консоли.');else{play('error');notice(e.message)}}finally{button.disabled=false}
  };
}
function button(text,fn,cls='ghost'){
  const b=el('button',text,cls);b.type='button';b.onclick=task(b,fn);return b;
}
function modal(...children){content.replaceChildren(...children);if(!dialog.open){dialog.showModal();play(children.some(c=>c.querySelector('code'))?'done':'open')}}
function copy(value,title){
  const box=el('div','');box.append(el('code',value),button(title,async()=>{
    try{await navigator.clipboard.writeText(value);notice('Скопировано')}catch{notice('Выделите код и скопируйте вручную')}
  }));return box;
}
async function post(path,body={}){
  const headers={'Content-Type':'application/json'};
  if(admin)headers.Authorization='Bearer '+admin;
  let r;
  try{r=await fetch('/'+path,{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(10000)})}
  catch{throw Error('Сервер недоступен. Повторите запрос.')}
  if(!r.ok)throw Error(({401:'Проверьте код входа',404:'Заказ не найден',409:'Данные изменились. Обновите список.',400:'Проверьте код и срок подписки'})[r.status]||'Не удалось выполнить запрос');
  return r.json();
}
if($('#order')){
  let months=1;
  const prices={1:'149 ₽',6:'749 ₽',12:'1 299 ₽'};
  for(const b of document.querySelectorAll('[data-m]'))b.onclick=()=>{
    months=Number(b.dataset.m);
    for(const t of document.querySelectorAll('[data-m]'))t.setAttribute('aria-pressed',String(t===b));
    $('#price').textContent=prices[months];
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches)$('#price').animate([{opacity:.2,transform:'translateY(5px)'},{opacity:1,transform:'none'}],220);
  };
  $('#sample').onclick=()=>{clearHint($('#device'));$('#device').value=hex(16)};
  $('#receipt').value=sessionStorage.getItem('receipt')||'';
  const library=$('#purchases'),shop=$('#shop'),out=$('#result'),list=$('#items');
  const restore=$('#restore').closest('details');
  async function loadOrders(){
    list.replaceChildren(el('p','Проверяем заказы…'));
    $('#forget').hidden=true;
    try{
      const {rows}=await post('desk/purchases');
      list.replaceChildren();
      if(!rows.length)list.append(el('p','В этом браузере покупок пока нет. Купите тестовую Аврору или восстановите заказ по коду.'));
      $('#forget').hidden=!rows.length;
      for(const row of rows){
        const card=el('article','','ticket'),active=row.state==='paid'&&row.exp>Date.now();
        const status=row.state!=='paid'?'Отозван':active?'Действует':'Срок истёк';
        const head=el('div','','line');
        head.append(el('b','Аврора ✦ '+({1:'Месяц',6:'Полгода',12:'Год'})[row.months]),el('small',status,active?'':'danger'));
        card.append(head,el('strong',Number(row.amount).toLocaleString('ru-RU')+' ₽'),el('p','Установка · …'+row.device.slice(-8)+'\nСрок ключа до '+date(row.exp)));
        if(active)card.append(button('Показать ключ',async()=>{
          try{
            const item=await post('desk/purchases',{action:'key',id:row.id});
            if(!library.hidden)modal(el('h2','Аврора ✦'),el('p','До '+date(item.exp)),el('small','Код установки'),el('code',item.device),copy(item.token,'Скопировать ключ'));
          }catch(e){await loadOrders();throw e}
        }));
        list.append(card);
      }
    }catch{list.replaceChildren(el('p','Не удалось загрузить покупки. Проверьте сервер и разрешите cookie для этого сайта.'),button('Повторить',loadOrders))}
  }
  function showTab(){
    const historyOpen=location.hash==='#purchases';
    if(dialog.open)dialog.close('');
    library.hidden=!historyOpen;shop.hidden=historyOpen;out.hidden=true;
    out.replaceChildren();content.replaceChildren();
    $('#buyTab').setAttribute('aria-pressed',String(!historyOpen));
    $('#ownedTab').setAttribute('aria-pressed',String(historyOpen));
    (historyOpen?$('#recoverHere'):shop).append(restore);
    if(historyOpen)loadOrders();
  }
  $('#ownedTab').onclick=()=>location.hash==='#purchases'?showTab():location.hash='purchases';
  $('#buyTab').onclick=()=>location.hash?location.hash='':showTab();
  window.addEventListener('hashchange',showTab);
  window.addEventListener('pageshow',e=>{if(e.persisted)showTab()});
  $('#forget').onclick=()=>modal(el('h2','Очистить историю?'),el('p','Ключи продолжат работать. Для восстановления понадобятся коды заказов. Убедитесь, что сохранили их.'),
    button('Убрать из этого браузера',async()=>{
      await post('desk/purchases',{action:'forget'});
      sessionStorage.removeItem('receipt');$('#receipt').value='';dialog.close();await loadOrders();
    },'red'));
  showTab();
  function result(data,secret,device){
    dialog.close();
    if(!data.token||data.state!=='paid')throw Error('Заказ неактивен или доступ отозван');
    library.hidden=true;$('#shop').hidden=true;const box=$('#result');box.hidden=false;play('done');
    box.replaceChildren(el('span','✧ ✦ ✧','spark'),el('h2','Тестовый ключ готов'),el('p','Аврора до '+date(data.exp)),
      copy(data.token,'Скопировать ключ'),button('Проверить активацию',async()=>{
        const r=await post('access',{token:data.token,device});
        notice(r.active?'Ключ действует до '+date(r.exp):'Срок истёк или доступ отозван');
      },''),el('h3','Код заказа'),el('p','Сохраните код для восстановления. Не передавайте его другим.'),
      copy(secret,'Скопировать код заказа'),data.saved===false?el('p','Cookie отключены. Сохраните код заказа.'):button('Мои покупки',()=>$('#ownedTab').click(),''),button('Новый заказ',()=>{
        $('#device').value=device;$('#buyTab').click();
      }));
  }
  $('#restore').onsubmit=task($('#restore button'),async()=>{
    const secret=$('#receipt').value.trim(),data=await post('desk/purchases',{action:'restore',secret});
    result(data,secret,data.device);
  });
  $('#order').onsubmit=e=>{
    e.preventDefault();
    const device=$('#device').value.toLowerCase(),id=device+':'+months;
    const secret=sessionStorage.getItem(id)||hex(32);
    modal(el('h2','Аврора · '+months+' мес.'),el('code',device),el('p','Стоимость по тарифу '+prices[months]+'. Списаний не будет. Повторная покупка продлевает срок.'),
      button('Подтвердить тестовую покупку',async()=>{
        sessionStorage.setItem(id,secret);sessionStorage.setItem('receipt',secret);$('#receipt').value=secret;
        const data=await post('desk/confirm',{secret,device,months});
        sessionStorage.removeItem(id);result(data,secret,device);
      },''));
  };
}else{
  const labels={pause:'Приостановить VPN',resume:'Возобновить VPN',sync:'Синхронизация VPN',recover:'Получить ключ',revoke:'Отозвать доступ',issue:'Выдать ключ',unlink:'Отвязать',iphone:'Ссылка iPhone',pair:'Привязка устройства',bonus:'Массовый бонус',promo_new:'Создан промокод',promo_del:'Удалён промокод',promo_use:'Активирован промокод'};
  let data,nonce,previous,activeFilter='all';
  $('.units').onchange=()=>play('pick');
  if($('#filters')){
    $('#filters').addEventListener('click',e=>{
      const b=e.target.closest('[data-flt]');
      if(!b)return;
      activeFilter=b.dataset.flt;
      for(const btn of $('#filters').querySelectorAll('[data-flt]'))btn.setAttribute('aria-pressed',String(btn===b));
      play('pick');
      render();
    });
  }
  function confirmUnlink(device){
    return new Promise(resolve=>{
      const yes=button('Отвязать устройство',()=>dialog.close('unlink'),'red');
      dialog.returnValue='';
      dialog.addEventListener('close',()=>resolve(dialog.returnValue==='unlink'),{once:true});
      modal(el('h2','Отвязать парное устройство?'),el('p','Ключ этого второго устройства перестанет работать, а основная подписка останется активной и освободит слот привязки.'),el('code',device),yes);
      $('dialog form button').focus();
    });
  }
  function render(){
    const box=$('#rows');box.replaceChildren();
    const q=$('#search').value.trim().toLowerCase();
    const now=Date.now();
    const filtered=data.rows.filter(r=>{
      const matchText=!q||r.device.includes(q)||(r.parent&&r.parent.includes(q))||(r.linked||[]).some(id=>id.includes(q));
      if(!matchText)return false;
      if(activeFilter==='active')return r.exp>now&&!r.paused;
      if(activeFilter==='paused')return r.paused;
      if(activeFilter==='dirty')return !!(r.sync&&(r.sync.dirty||r.sync.list_err));
      if(activeFilter==='paired')return !!(r.parent||(r.linked&&r.linked.length));
      return true;
    });
    for(const row of filtered){
      const {device,exp,paused,sync,parent,linked}=row,card=el('article','');
      const vpn=paused?'на паузе':data.demo?'демо':!data.h1?'не подключён':!sync?'нет данных':sync.dirty?(sync.err?'ошибка ('+sync.err+')':'синхронизация'):sync.list_err?'ошибка списка ('+sync.list_err+')':'синхронизирован';
      const rel=parent?' · привязано к …'+parent.slice(-8):(linked&&linked.length?' · парных: '+linked.length+' ('+linked.map(x=>'…'+x.slice(-6)).join(', ')+')':'');
      card.append(el('b',device),el('p',(exp>now?'До ':'Истекла ')+date(exp)+' · VPN '+vpn+rel));
      const bar=el('div','','line');
      bar.append(button('Продлить',()=>{clearHint($('#device'));$('#device').value=parent||device;$('#qty').focus()}));
      if(exp>now||sync?.dirty){
        if(!data.demo&&data.h1){
          bar.append(button('Повторить VPN',async()=>{
            const r=await post('desk/sync',{device});
            notice(r.ok?('VPN синхронизирован'+(r.servers!==undefined?' · '+r.servers+' профилей':'')):'Ошибка VPN: '+(r.err||'проверьте панель'));
            await refresh();
          }));
        }
        if(!data.demo&&data.h1&&exp>now&&!paused){
          bar.append(button('iPhone',async()=>{
            const r=await post('desk/iphone',{device});
            modal(el('h2','Ссылка для iPhone'),el('p','Действует до '+date(r.exp)+'. Вставьте URL в VLESS-клиент на iPhone.'),copy(r.url,'Скопировать ссылку'));
          }));
        }
        if(parent){
          bar.append(button('Отвязать',async()=>{
            if(!(await confirmUnlink(device)))return;
            const r=await post('desk/unlink',{device});
            notice(r.pending?'Отвязано (повторите VPN-синхронизацию)':'Устройство отвязано');
            await refresh();
          },'ghost danger'));
        }
        for(const kind of exp>now?['recover',paused?'resume':'pause','revoke']:[]){
          if(!data.demo&&!data.h1&&['pause','resume'].includes(kind))continue;
          bar.append(button(labels[kind],async()=>{
            if(kind==='revoke'&&!(await confirmRevoke(device)))return;
            const r=await post('desk/'+kind,{device});
            if(r.token)showKey(r);await refresh();if(r.pending)notice('Изменение сохранено. Панель VPN не подтвердила синхронизацию. Повторите VPN.');
          },kind==='revoke'?'ghost danger':'ghost'));
        }
      }
      card.append(bar);box.append(card);
    }
    if(!box.childElementCount)box.append(el('p','Подписок пока нет или ничего не найдено по фильтру.'));
  }
  function showKey(r){modal(el('h2',data.demo?'Тестовый ключ':'Ключ Авроры'),el('p','До '+date(r.exp)),copy(r.token,'Скопировать ключ'))}
  async function refresh(){
    data=await post('desk/list');
    $('#mode').textContent=data.demo?'Демо · VPN симулируется':'Рабочая база';
    if(!$('#login').hidden)play('done');
    $('#login').hidden=true;$('#board').hidden=false;
    const now=Date.now();
    const activeCnt=data.rows.filter(r=>r.exp>now&&!r.paused).length;
    const dirtyCnt=data.rows.filter(r=>r.sync&&r.sync.dirty).length;
    const pausedCnt=data.rows.filter(r=>r.paused).length;
    $('#stats').replaceChildren();
    for(const [k,v] of [['Активны',activeCnt],['Пауза / Ошибки VPN',pausedCnt+' / '+dirtyCnt],['Покупки',data.stats.sales],['Сумма заказов',data.stats.total+' ₽']]){
      const card=el('div',k,'glass');card.append(el('strong',v));$('#stats').append(card);
    }
    const bulk=$('#bulkBar');
    if(bulk){
      bulk.replaceChildren();
      let hasBulk=false;
      const primaryActive=data.rows.filter(r=>!r.parent&&r.exp>now&&!r.paused).length;
      if(!data.demo&&!data.bonusDone&&primaryActive>0){
        hasBulk=true;
        bulk.append(button('🎁 Начислить +7 дней всем активным ('+primaryActive+')',async()=>{
          const ok=await new Promise(resolve=>{
            const yes=button('Начислить +7 дней',()=>dialog.close('bonus'));
            dialog.returnValue='';
            dialog.addEventListener('close',()=>resolve(dialog.returnValue==='bonus'),{once:true});
            modal(el('h2','Новогодний бонус +7 дней'),el('p','Продлит все действующие подписки ('+primaryActive+' осн. + парные устройства) на 7 дней и синхронизирует VPN-панель. Повторно начислить этот же бонус нельзя.'),yes);
          });
          if(!ok)return;
          const r=await post('desk/bonus',{term:'7d',bonusId:'ny2027_7d'});
          notice('Начислено +7 дней: '+r.credited+' подп. (парных: '+r.pairedUpdated+', VPN: '+r.synced+(r.dirty?' · ошибок: '+r.dirty:'')+')');
          await refresh();
        },''));
      }
      if(!data.demo&&data.h1&&dirtyCnt>0){
        hasBulk=true;
        bulk.append(button('Синхронизировать все ошибки VPN ('+dirtyCnt+')',async()=>{
          const r=await post('desk/sync_dirty');
          notice('Синхронизировано: '+r.fixed+(r.failed?' · осталось ошибок: '+r.failed:''));
          await refresh();
        },'ghost'));
      }
      bulk.hidden=!hasBulk;
    }
    $('#journal').replaceChildren(...data.actions.map(a=>el('article',date(a.at)+' · '+(labels[a.kind]||a.kind)+' · '+a.device)));
    renderPromos();
    render();
  }
  function renderPromos(){
    const box=$('#promoRows');if(!box)return;
    box.replaceChildren();
    const list=data.promos||[];
    if(!list.length){box.append(el('p','Промокодов пока нет.'));return}
    for(const p of list){
      const card=el('article','');
      const desc=p.kind==='gift'?'Подарок: '+p.term+' (Аврора + VPN)':'Скидка: -'+p.percent+'%';
      const lim=p.maxUses>0?p.uses+' / '+p.maxUses:p.uses+' / ∞';
      card.append(el('b',p.code),el('p',desc+' · Использовано: '+lim));
      const bar=el('div','','line');
      bar.append(button('Копировать',async()=>{try{await navigator.clipboard.writeText(p.code);notice('Промокод скопирован')}catch{notice(p.code)}}),
        button('Удалить',async()=>{await post('desk/promo',{action:'delete',code:p.code});notice('Промокод удалён');await refresh()},'ghost danger'));
      card.append(bar);box.append(card);
    }
  }
  if($('#pKind'))$('#pKind').onchange=()=>{
    clearHint($('#pVal'));
    const isDisc=$('#pKind').value==='discount';
    $('#pVal').placeholder=isDisc?'Процент скидки (5–90)':'Срок (напр. 3d, 7d, 1m)';
    $('#pVal').value=isDisc?'20':'3d';
  };
  if($('#promoForm'))$('#promoForm').onsubmit=task($('#promoForm button'),async()=>{
    const code=$('#pCode').value.trim().toUpperCase();
    const kind=$('#pKind').value;
    const raw=$('#pVal').value.trim();
    const maxUses=Number($('#pMax').value||0);
    const body=kind==='gift'?{action:'create',code,kind,term:raw,maxUses}:{action:'create',code,kind,percent:Number(raw),maxUses};
    await post('desk/promo',body);
    $('#pCode').value='';play('done');notice('Промокод '+code+' создан');await refresh();
  });
  $('#login').onsubmit=task($('#login button'),async()=>{admin=$('#password').value.trim();$('#password').value='';await refresh()});
  $('#logout').onclick=()=>location.reload();
  $('#reload').onclick=task($('#reload'),refresh);
  $('#search').oninput=render;
  $('#issue').onsubmit=task($('#issue button'),async()=>{
    const device=$('#device').value.toLowerCase(),term=$('#qty').value+$('#issue input:checked').value;
    if(!nonce||previous!==device+term){nonce=hex(16);previous=device+term}
    const r=await post('desk/issue',{device,nonce,term});nonce=null;showKey(r);await refresh();
  });
}
