'use strict';
const $ = (s) => document.querySelector(s), dialog = $('dialog'), content = $('#content');
const hex = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (v) => v.toString(16).padStart(2, '0')).join('');
const fmtDate = (t) => new Date(t).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
const STORE_KEY = 'flowway.orders.v1';
const prices = { 1: '149 ₽', 6: '749 ₽', 12: '1 299 ₽' };
const termNames = { 1: 'Месяц', 6: 'Полгода', 12: 'Год' };
let months = [1, 6, 12].includes(Number(new URLSearchParams(location.search).get('m'))) ? Number(new URLSearchParams(location.search).get('m')) : 1;
let timer = null, pollId = null, activeDiscount = null;

function el(tag, text, cls = '') {
  const e = document.createElement(tag);
  e.textContent = text;
  if (cls) e.className = cls;
  return e;
}

// Unified Flowway UI sound feedback (synced with main site and admin via flowway.sound)
const motion = matchMedia('(prefers-reduced-motion: reduce)');
let soundOn = true, audio = null, lastHover = 0;
try { soundOn = localStorage.getItem('flowway.sound') !== 'off'; } catch {}
const soundBtn = el('button', '', 'ghost');
soundBtn.type = 'button';
soundBtn.id = 'sound';
$('header').append(soundBtn);
function syncSoundBtn() {
  soundBtn.setAttribute('aria-pressed', String(soundOn));
  soundBtn.setAttribute('aria-label', soundOn ? 'Выключить звук' : 'Включить звук');
  soundBtn.textContent = soundOn ? 'Звук вкл' : 'Звук выкл';
}
syncSoundBtn();
window.addEventListener('storage', (e) => {
  if (e.key === 'flowway.sound') { soundOn = e.newValue !== 'off'; syncSoundBtn(); }
});
function play(kind) {
  if (!soundOn || (!audio && kind === 'hover')) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') audio.resume().catch(() => {});
    const notes = { hover: [610], tap: [350, 690], pick: [440, 659], open: [392, 587], done: [392, 494, 587, 784], error: [330, 247], close: [415, 311] }[kind];
    const short = kind === 'tap' || kind === 'hover';
    notes.forEach((hz, i) => {
      const osc = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * (short ? 0.009 : 0.068);
      const end = t + (short ? 0.095 : kind === 'done' ? 0.52 : 0.29);
      osc.frequency.setValueAtTime(hz * 1.016, t);
      osc.frequency.exponentialRampToValueAtTime(hz, t + 0.042);
      g.gain.setValueAtTime(0.00001, t);
      g.gain.linearRampToValueAtTime(kind === 'hover' ? 0.008 : short ? 0.018 : 0.031, t + 0.009);
      g.gain.exponentialRampToValueAtTime(0.00001, end);
      osc.connect(g).connect(audio.destination);
      osc.start(t); osc.stop(end);
    });
  } catch {}
}
soundBtn.onclick = () => {
  soundOn = !soundOn; syncSoundBtn();
  try { localStorage.setItem('flowway.sound', soundOn ? 'on' : 'off'); } catch {}
  play('pick');
};
document.addEventListener('pointerover', (e) => {
  const b = e.target.closest('button,summary,.brand,a.cta');
  if (e.pointerType === 'mouse' && b && !b.contains(e.relatedTarget) && performance.now() - lastHover > 190) {
    lastHover = performance.now(); play('hover');
  }
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('button,summary');
  if (b && b !== soundBtn && !b.closest('dialog form')) play(b.matches('[data-m],summary,.tabs button') ? 'pick' : 'tap');
}, true);
function dismissDialog() {
  if (motion.matches || !dialog.animate) { dialog.close(); return; }
  const anim = dialog.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(8px) scale(.97)' }], 145);
  anim.onfinish = () => { if (dialog.open) dialog.close(); };
}
dialog.addEventListener('cancel', (e) => { e.preventDefault(); dismissDialog(); });
$('dialog form').onsubmit = (e) => { e.preventDefault(); dismissDialog(); };
dialog.addEventListener('close', () => { play('close'); });
function loadSaved() {
  try {
    const a = JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
    return Array.isArray(a) ? a.filter((x) => x && ((/^[a-f0-9]{64}$/.test(x.secret)) || (x.gift && typeof x.token === 'string'))) : [];
  } catch { return []; }
}
function saveOrder(entry) {
  const idOf = (x) => x.gift ? 'gift:' + (x.code || '') + ':' + x.token : x.secret;
  const key = idOf(entry);
  const list = loadSaved().filter((x) => idOf(x) !== key);
  list.unshift({ ...entry, updated: Date.now() });
  try { localStorage.setItem(STORE_KEY, JSON.stringify(list.slice(0, 50))); } catch {}
}
function notice(text, isErr = false) {
  const n = $('#notice');
  (dialog.open ? dialog : document.body).append(n);
  if (!motion.matches) n.animate?.([{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0' }], 230);
  if (isErr) play('error');
  n.textContent = text; n.hidden = false;
  clearTimeout(timer); timer = setTimeout(() => { n.hidden = true; }, 3800);
}
function button(text, fn, cls = 'ghost') {
  const b = el('button', text, cls);
  b.type = 'button';
  b.onclick = async () => {
    if (b.disabled) return;
    b.disabled = true;
    try { await fn(); } catch (e) { notice(e.message || String(e), true); }
    finally { b.disabled = false; }
  };
  return b;
}
function modal(...children) {
  content.replaceChildren(...children);
  if (!dialog.open) {
    dialog.showModal();
    play(children.some((c) => c.querySelector?.('code')) ? 'done' : 'open');
  }
}
function copyBox(value, title) {
  const box = el('div', '');
  box.append(el('code', value), button(title, async () => {
    try { await navigator.clipboard.writeText(value); notice('Скопировано'); }
    catch { notice('Выделите код и скопируйте вручную'); }
  }));
  return box;
}
async function post(path, body = {}) {
  const r = await fetch('/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000)
  });
  if (!r.ok) {
    let msg = '';
    try { msg = (await r.json())?.error || ''; } catch {}
    throw Error(msg || ({ 400: 'Проверьте код установки (32 символа 0–9, a–f)', 404: 'Не найдено', 409: 'Данные изменились или промокод уже использован', 503: 'Сервис оплаты временно не настроен' })[r.status] || 'Не удалось связаться с сервером оплаты');
  }
  return r.json();
}

// Term selector
function setMonths(m) {
  months = m;
  for (const t of document.querySelectorAll('[data-m]')) t.setAttribute('aria-pressed', String(Number(t.dataset.m) === m));
  const base = Number(prices[m].replace(/[^\d]/g, ''));
  if (activeDiscount) {
    const disc = Math.max(10, Math.round(base * (100 - activeDiscount.percent)) / 100);
    $('#price').textContent = disc.toLocaleString('ru-RU', { minimumFractionDigits: disc % 1 ? 2 : 0, maximumFractionDigits: 2 }) + ' ₽ (скидка -' + activeDiscount.percent + '%)';
  } else {
    $('#price').textContent = prices[m];
  }
}
for (const b of document.querySelectorAll('[data-m]')) b.onclick = () => setMonths(Number(b.dataset.m));
setMonths(months);

$('#promoIn').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); $('#promoBtn').click(); }
});
$('#promoIn').addEventListener('input', () => {
  if (!$('#promoIn').value.trim() && activeDiscount) {
    activeDiscount = null;
    $('#promoInfo').textContent = '';
    setMonths(months);
  }
});

$('#promoBtn').onclick = async () => {
  const code = $('#promoIn').value.trim().toUpperCase();
  const device = $('#device').value.trim().toLowerCase();
  if (!/^[A-Z0-9_-]{3,24}$/.test(code)) { notice('Введите промокод (латиница/цифры, 3–24 символа)', true); $('#promoIn').focus(); return; }
  if (!/^[0-9a-f]{32}$/.test(device)) { notice('Сначала введите код установки из Flowway (32 символа)', true); $('#device').focus(); return; }
  const btn = $('#promoBtn'); btn.disabled = true;
  try {
    const res = await post('promo', { code, device, months });
    if (res.kind === 'discount') {
      activeDiscount = res;
      setMonths(months);
      $('#promoInfo').textContent = 'Промокод ' + res.code + ' применён: скидка -' + res.percent + '%';
      play('done'); notice('Скидка -' + res.percent + '% применена');
    } else if (res.kind === 'gift' && res.token) {
      activeDiscount = null;
      $('#promoIn').value = ''; $('#promoInfo').textContent = '';
      showResult({ state: 'paid', test: false, gift: true, code: res.code, term: res.term, device, months: 0, amount: '0', token: res.token, exp: res.exp }, null);
    }
  } catch (err) {
    activeDiscount = null; setMonths(months); $('#promoInfo').textContent = '';
    notice(err.message || String(err), true);
  } finally { btn.disabled = false; }
};

const library = $('#purchases'), shop = $('#shop'), out = $('#result'), list = $('#items');
const restoreDetails = $('#restore').closest('details');
const iosKeyDetails = $('#iosByKeyBox');

function stopPoll() { clearTimeout(pollId); pollId = null; }

function goTab(purchases) {
  const want = purchases ? '#purchases' : '';
  if (location.hash === want) showTab();
  else location.hash = purchases ? 'purchases' : '';
}

function showResult(data, secret) {
  stopPoll();
  if (dialog.open) dialog.close();
  saveOrder({ secret, device: data.device, months: data.months, amount: data.amount, state: data.state, exp: data.exp || 0, url: data.url || '', test: !!data.test, ...(data.gift ? { gift: true, code: data.code || '', term: data.term || '', token: data.token || '' } : {}) });
  library.hidden = true; shop.hidden = true; out.hidden = false;

  if (data.state === 'paid' && data.test) {
    out.replaceChildren(
      el('span', '✦', 'spark'),
      el('h2', 'Тестовая оплата прошла'),
      el('p', 'Сервер работает в тестовом режиме — списаний нет, рабочий ключ не выдаётся.'),
      el('h3', 'Код заказа'),
      copyBox(secret, 'Скопировать код заказа'),
      button('Мои покупки', () => goTab(true), ''),
      button('Назад', () => goTab(false))
    );
    return;
  }

  if (data.state === 'paid' && data.token) {
    play('done');
    const nodes = [
      el('span', '✧ ✦ ✧', 'spark'),
      el('h2', data.gift ? 'Подарочный ключ Авроры готов' : 'Ключ Авроры готов'),
      el('p', 'Действует до ' + fmtDate(data.exp) + '. Вставьте ключ в приложении: «Тариф → Ввести ключ».'),
      ...(secret && !data.test ? [iphoneLink(secret)] : (!data.test && data.token ? [iphoneLink(null, data.token)] : [])),
      copyBox(data.token, 'Скопировать ключ'),
      button('Проверить активацию', async () => {
        const r = await post('access', { token: data.token, device: data.device });
        notice(r.active ? 'Ключ активен до ' + fmtDate(r.exp) : 'Срок истёк или доступ отозван');
      }, '')
    ];
    if (!data.gift && secret) {
      nodes.push(
        el('h3', 'Код заказа'),
        el('p', 'Сохраните код заказа для восстановления ключа. Никому его не передавайте.'),
        copyBox(secret, 'Скопировать код заказа')
      );
    }
    nodes.push(
      button('Мои покупки', () => goTab(true), ''),
      button(data.gift ? 'Назад' : 'Новый заказ', () => { $('#device').value = data.device; goTab(false); })
    );
    out.replaceChildren(...nodes);
    return;
  }

  if (data.state === 'pending' && data.url) {
    const statusLine = el('p', 'Ожидаем подтверждение оплаты от RollyPay… Как только оплата пройдёт, ключ появится здесь автоматически.');
    const openLink = document.createElement('a');
    openLink.href = data.url; openLink.target = '_blank'; openLink.rel = 'noopener noreferrer';
    openLink.className = 'cta'; openLink.textContent = 'Открыть страницу оплаты ↗';
    openLink.style.cssText = 'display:inline-flex;justify-content:center;padding:12px 22px;border-radius:14px;text-decoration:none;font-weight:700';
    out.replaceChildren(
      el('h2', (data.test ? 'Тестовый заказ · ' : 'Оплата · ') + (termNames[data.months] || data.months + ' мес.')),
      el('p', 'Сумма: ' + Number(data.amount).toLocaleString('ru-RU') + ' ₽ · Установка …' + data.device.slice(-8)),
      openLink,
      statusLine,
      el('h3', 'Код заказа'),
      copyBox(secret, 'Скопировать код заказа'),
      button('Проверить сейчас', async () => {
        const fresh = await post('status', { secret });
        if (fresh.state !== 'pending') showResult(fresh, secret);
        else notice('Оплата пока не подтверждена');
      }),
      button('Мои покупки', () => goTab(true))
    );
    const poll = async () => {
      if (out.hidden) return;
      try {
        const fresh = await post('status', { secret });
        if (fresh.state !== 'pending') { showResult(fresh, secret); return; }
      } catch {}
      pollId = setTimeout(poll, 4000);
    };
    pollId = setTimeout(poll, 4000);
    return;
  }

  out.replaceChildren(
    el('h2', 'Заказ закрыт или возвращён'),
    el('p', 'Статус: ' + data.state + '. Вы можете оформить новый заказ.'),
    button('Оформить новый заказ', () => goTab(false), '')
  );
}

async function loadOrders() {
  stopPoll();
  const saved = loadSaved();
  list.replaceChildren();
  $('#forget').hidden = !saved.length;
  if (!saved.length) {
    list.append(el('p', 'В этом браузере покупок пока нет. Оформите Аврору во вкладке «Покупка» или восстановите заказ по коду ниже.'));
    return;
  }
  list.append(el('p', 'Обновляем статусы заказов…'));
  const resolved = await Promise.all(saved.map(async (item) => {
    if (item.gift) {
      if (item.token && item.device) {
        try {
          const acc = await post('access', { device: item.device, token: item.token });
          const merged = { ...item, state: acc.revoked ? 'revoked' : item.state, exp: acc.exp || item.exp };
          saveOrder(merged);
          return merged;
        } catch {}
      }
      return item;
    }
    try {
      const fresh = await post('status', { secret: item.secret });
      const merged = { ...item, ...fresh };
      saveOrder({ ...merged, secret: item.secret });
      return merged;
    } catch { return item; }
  }));
  const cards = [];
  for (const row of resolved) {
    const card = el('article', '', 'ticket');
    const active = row.state === 'paid' && !row.test && row.exp > Date.now();
    const statusText = row.state === 'pending' ? 'Ожидает оплаты'
      : row.test && row.state === 'paid' ? 'Тестовая оплата'
      : row.state !== 'paid' ? 'Закрыт / возврат'
      : active ? 'Действует' : 'Срок истёк';
    const head = el('div', '', 'line');
    const title = row.gift ? ('Аврора ✦ Подарок' + (row.code ? ' · ' + row.code : '')) : ('Аврора ✦ ' + (termNames[row.months] || row.months + ' мес.'));
    head.append(el('b', title), el('small', statusText, active || row.state === 'pending' ? '' : 'danger'));
    const info = row.exp ? 'Установка · …' + row.device.slice(-8) + '\nСрок ключа до ' + fmtDate(row.exp) : 'Установка · …' + (row.device || '').slice(-8);
    card.append(head, el('strong', Number(row.amount || 0).toLocaleString('ru-RU') + ' ₽'), el('p', info));
    if (active && (row.secret || row.token)) card.append(iphoneLink(row.secret || null, row.token || null));
    if (active && row.token) {
      card.append(button('Показать ключ', () => {
        const extra = row.secret ? [el('small', 'Код заказа'), copyBox(row.secret, 'Скопировать код заказа')] : [];
        modal(el('h2', 'Аврора ✦'), el('p', 'До ' + fmtDate(row.exp)), el('small', 'Код установки'), el('code', row.device), copyBox(row.token, 'Скопировать ключ'), ...extra);
      }, ''));
    } else if (row.state === 'pending' && row.url) {
      card.append(button('Продолжить оплату', () => showResult(row, row.secret), ''));
    }
    cards.push(card);
  }
  list.replaceChildren(...cards);
}

function showIphoneModal(url) {
  modal(
    el('h2', 'Аврора на iPhone'),
    el('p', 'В VPN-клиенте с поддержкой VLESS выберите добавление подписки по URL. Вставьте ссылку, обновите список и выберите сервер.'),
    copyBox(url, 'Скопировать ссылку'),
    el('small', 'Ссылка даёт доступ к VPN. Не пересылайте её другим людям. Действует лимит устройств подписки.')
  );
}
function iphoneLink(secret, token = null){
  return button('Получить ссылку для iPhone',async()=>{
    const payload = secret ? { secret } : { token };
    const result=await post('iphone', payload);
    showIphoneModal(result.url);
  },'');
}
function showTab() {
  stopPoll();
  const historyOpen = location.hash === '#purchases';
  if (dialog.open) dialog.close();
  library.hidden = !historyOpen; shop.hidden = historyOpen; out.hidden = true;
  out.replaceChildren();
  $('#buyTab').setAttribute('aria-pressed', String(!historyOpen));
  $('#ownedTab').setAttribute('aria-pressed', String(historyOpen));
  (historyOpen ? $('#recoverHere') : shop).append(restoreDetails, iosKeyDetails);
  if (historyOpen) loadOrders();
}

if(new URLSearchParams(location.search).get('platform')==='iphone'){
  const input=$('#device');
  input.value=localStorage.getItem('flowway.ios.device')||hex(16);
  localStorage.setItem('flowway.ios.device',input.value);
  input.closest('label').hidden=true;
  const box=el('article','','ticket');
  box.append(
    el('h2','Аврора для iPhone'),
    el('p','После оплаты откройте «Мои покупки» и скопируйте ссылку в VPN-клиент с поддержкой подписок VLESS. Если подписка уже куплена в приложении ПК или Android — нажмите «Получить по ключу fw-…» ниже.'),
    button('Уже оплатил · Мои покупки',()=>goTab(true)),
    button('Получить по ключу fw-…',()=>{ iosKeyDetails.open=true; iosKeyDetails.scrollIntoView({behavior:'smooth',block:'center'}); $('#iosToken')?.focus(); })
  );
  shop.prepend(box);
  iosKeyDetails.open = true;
}
$('#ownedTab').onclick = () => goTab(true);
$('#buyTab').onclick = () => goTab(false);
window.addEventListener('hashchange', showTab);
window.addEventListener('pageshow', (e) => { if (e.persisted) showTab(); });

$('#forget').onclick = () => modal(
  el('h2', 'Очистить историю?'),
  el('p', 'Оплаченные ключи продолжат работать. Для восстановления на этом сайте понадобятся коды заказов.'),
  button('Очистить историю', () => {
    localStorage.removeItem(STORE_KEY);
    dialog.close();
    loadOrders();
  }, 'red')
);

$('#order').onsubmit = async (e) => {
  e.preventDefault();
  const device = $('#device').value.trim().toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(device)) { notice('Введите код установки из 32 символов (0–9, a–f)', true); $('#device').focus(); return; }
  const btn = $('#payBtn');
  btn.disabled = true;
  try {
    const secret = hex(32);
    const data = await post('order', { secret, device, months, ...(activeDiscount ? { promo: activeDiscount.code } : {}) });
    if (!data.url || new URL(data.url).origin !== 'https://pay.rollypay.io') throw Error('Неизвестная платёжная ссылка');
    showResult(data, secret);
    window.open(data.url, '_blank', 'noopener,noreferrer');
  } catch (err) {
    notice(err.message || String(err), true);
  } finally {
    btn.disabled = false;
  }
};

$('#restore').onsubmit = async (e) => {
  e.preventDefault();
  const secret = $('#receipt').value.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(secret)) { notice('Введите код заказа из 64 символов', true); $('#receipt').focus(); return; }
  const btn = $('#restore button');
  btn.disabled = true;
  try {
    const data = await post('status', { secret });
    $('#receipt').value = '';
    showResult(data, secret);
  } catch (err) {
    notice(err.message || String(err), true);
  } finally {
    btn.disabled = false;
  }
};

$('#iosByKey').onsubmit = async (e) => {
  e.preventDefault();
  const token = $('#iosToken').value.trim();
  if (!/^fw-[A-Za-z0-9_-]{128}$/.test(token)) {
    notice('Вставьте полный ключ Авроры (начинается с fw-, 131 символ)', true);
    $('#iosToken').focus();
    return;
  }
  const btn = $('#iosByKey button');
  btn.disabled = true;
  try {
    const res = await post('iphone', { token });
    $('#iosToken').value = '';
    showIphoneModal(res.url);
  } catch (err) {
    notice(err.message || String(err), true);
  } finally {
    btn.disabled = false;
  }
};

showTab();
