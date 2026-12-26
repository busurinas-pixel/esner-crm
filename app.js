'use strict';
// CRM проекта «Эснер». В этом файле нет данных клиентов: они лежат в базе за входом.
const CFG = window.KANBAN_CONFIG;
const PROJECT = 'dfeb802d-2a4e-4d13-926f-bebbb07ec099';
const LINK_TYPE = ((location.hash || '').match(/type=(invite|recovery)/) || [])[1] || '';
const INVITE = ((location.hash || '').match(/^#vhod=([\w-]+)$/) || [])[1] || '';
const LINK_ERR = decodeURIComponent(((location.hash || '').match(/error_description=([^&]+)/) || [])[1] || '').replace(/\+/g, ' ');
const sb = supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);

const svg = (d, n = 13) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const STAGES = [
  ['new', 'Новая заявка', svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', 16)],
  ['wait', 'Написали, ждём ответ', svg('<path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/>', 16)],
  ['think', 'Думает', svg('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 114 2c-.9.7-1.5 1.2-1.5 2.2M12 17v.01"/>', 16)],
  ['terms', 'Обсуждаем рассрочку', svg('<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h4"/>', 16)],
  ['booked', 'Бронь внесена', svg('<path d="M6 3h12v18l-6-4-6 4z"/>', 16)],
  ['paid', 'Оплачено', svg('<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-5"/>', 16)],
  ['lost', 'Отказ', svg('<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>', 16)],
];
const SNAME = Object.fromEntries(STAGES.map(s => [s[0], s[1]]));
const TARIFFS = { 'Самостоятельный': 15000, 'Базовый': 39900, 'Персональный': 99000 };
const IC = {
  cal: svg('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'),
  msg: svg('<path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/>'),
};

const S = { me: null, owner: false, list: [], tab: 'all', q: '', view: 'board', lost: false, open: null };
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rub = n => Number(n || 0).toLocaleString('ru-RU').replace(/\s/g, '\u00a0') + '\u00a0₽';
const nb = s => esc(s).replace(/(\d) (?=\d{3}(?!\d))/g, '$1\u00a0').replace(/(\d) ₽/g, '$1\u00a0₽');
const initials = n => (n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const AV = ['#b0476a', '#3d6f9e', '#7458a8', '#2f7d57', '#b3561f', '#8a6410', '#2b7a85', '#a03c8c'];
const avatar = c => `<span class="av" style="--av:${AV[c.id % AV.length]}">${esc(initials(c.name))}</span>`;
const paidOf = c => (c.crm_payments || []).reduce((s, p) => s + p.amount, 0);
const leftOf = c => Math.max(0, c.price - paidOf(c));
const plural = (n, a, b, c) => { const m = n % 100, k = n % 10; return m > 10 && m < 15 ? c : k === 1 ? a : k > 1 && k < 5 ? b : c; };

function toast(t, ms = 2600) { const el = $('toast'); el.textContent = t; el.classList.remove('hidden'); clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.add('hidden'), ms); }
function fail(e) {
  console.error(e);
  const net = /fetch|network|load failed/i.test((e && e.message) || '');
  toast(net ? 'Нет связи с базой. Проверьте интернет или VPN' : 'Не получилось: ' + ((e && e.message) || e), 5500);
}
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => iso(new Date());
const plusDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
function dayName(v) {
  if (!v) return '';
  if (v === today()) return 'сегодня'; if (v === plusDays(1)) return 'завтра'; if (v === plusDays(-1)) return 'вчера';
  const d = new Date(v + 'T00:00'); return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }).replace(' г.', '');
}
// время заявок и оплат показываем по Москве, как в кассе
const msk = v => v ? new Date(v).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' мск' : '';
const active = c => c.stage !== 'paid' && c.stage !== 'lost';
const due = c => active(c) && c.next_date && c.next_date <= today();

/* ---------- ссылки для связи ---------- */
const digits = p => (p || '').replace(/\D/g, '');
function tgLink(c) {
  const t = (c.tg || '').trim();
  if (!t) return digits(c.phone) ? 'https://t.me/+' + digits(c.phone) : '';
  const m = t.match(/^(?:https?:\/\/)?(?:t\.me\/|@)?(\+?\w+)$/i);
  return m ? 'https://t.me/' + m[1] : '';
}
function contacts(c) {
  const a = [];
  if (tgLink(c)) a.push(`<a class="cbtn" href="${esc(tgLink(c))}" target="_blank" rel="noopener">Телеграм</a>`);
  if (digits(c.phone)) a.push(`<a class="cbtn" href="tel:+${digits(c.phone)}">Позвонить</a>`);
  if (c.email) a.push(`<a class="cbtn" href="mailto:${esc(c.email)}">Письмо</a>`);
  return a.join('');
}

/* ---------- вход ---------- */
function show(v) { ['authView', 'inviteView', 'pwView', 'appView'].forEach(x => $(x).classList.toggle('hidden', x !== v)); }
$('loginForm').onsubmit = async e => {
  e.preventDefault(); $('lErr').textContent = '';
  const { error } = await sb.auth.signInWithPassword({ email: $('lEmail').value.trim(), password: $('lPass').value });
  if (error) $('lErr').textContent = /invalid/i.test(error.message) ? 'Неверная почта или пароль' : 'Нет связи с базой. Проверьте интернет или VPN';
};
$('pwForm').onsubmit = async e => {
  e.preventDefault(); $('pwErr').textContent = '';
  if ($('pw1').value !== $('pw2').value) { $('pwErr').textContent = 'Пароли не совпадают'; return; }
  const { error } = await sb.auth.updateUser({ password: $('pw1').value, data: { password_set: true } });
  if (error) { $('pwErr').textContent = 'Не сохранилось: ' + error.message; return; }
  history.replaceState(null, '', location.pathname); start._pw = true; start();
};
// личная ссылка срабатывает по кнопке, чтобы предпросмотр в мессенджере её не потратил
$('ivBtn').onclick = async () => {
  $('ivErr').textContent = ''; $('ivBtn').disabled = true;
  const { error } = await sb.auth.verifyOtp({ token_hash: INVITE, type: 'magiclink' });
  $('ivBtn').disabled = false;
  if (error) { $('ivErr').textContent = /expired|invalid/i.test(error.message) ? 'Ссылка уже использована или устарела. Попросите у Софии новую.' : 'Нет связи с базой. Проверьте интернет или VPN'; return; }
  start._inv = true; S.me = null; history.replaceState(null, '', location.pathname); start();
};
$('outBtn').onclick = async () => { await sb.auth.signOut(); };

let wired = false;
async function start() {
  if (INVITE && !start._inv) { show('inviteView'); return; }
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { show('authView'); if (LINK_ERR) $('lErr').textContent = 'Ссылка не сработала. Попросите новую.'; return; }
  if ((LINK_TYPE || (session.user.user_metadata || {}).password_set === false) && !start._pw) { $('pwMail').textContent = $('pwUser').value = session.user.email; show('pwView'); return; }
  const [{ data: own, error }, { data: guest }] = await Promise.all([
    sb.from('board_owners').select('user_id').eq('user_id', session.user.id),
    sb.from('project_guests').select('project_id').eq('user_id', session.user.id).eq('project_id', PROJECT)]);
  if (error) { show('appView'); return fail(error); }
  S.owner = !!(own && own.length);
  if (!S.owner && !(guest && guest.length)) { await sb.auth.signOut(); show('authView'); $('lErr').textContent = 'У этого входа нет доступа к клиентам. Напишите Софии.'; return; }
  S.me = session.user; const { data: who } = await sb.rpc('crm_who'); $('meName').textContent = who || '';
  show('appView');
  if (!wired) { wired = true; wire(); subscribe(); }
  await load();
  openFromHash();
}
sb.auth.onAuthStateChange((ev, s) => {
  if (ev === 'SIGNED_OUT') { S.me = null; S.list = []; $('main').innerHTML = ''; $('kpis').innerHTML = ''; closeModal(true); show('authView'); }
  if (ev === 'SIGNED_IN' && s && !S.me && (!INVITE || start._inv)) setTimeout(start, 0);
});

/* ---------- данные ---------- */
async function load() {
  const { data, error } = await sb.from('crm_clients').select('*, crm_payments(*), crm_events(count)').order('applied_at', { ascending: false, nullsFirst: true }).limit(2000);
  if (error) return fail(error);
  const sig = JSON.stringify(data); if (sig === load._sig) return; load._sig = sig;
  S.list = data; render();
}
let rt = null;
function reload() { clearTimeout(rt); rt = setTimeout(async () => { await load(); if (S.open) { renderPays(); loadEvents(); } }, 400); }
function subscribe() {
  const ch = sb.channel('crm'); ['crm_clients', 'crm_payments', 'crm_events'].forEach(t => ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, reload)); ch.subscribe();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.me) reload(); });
}
async function patch(id, body, okText) {
  const { data, error } = await sb.from('crm_clients').update(body).eq('id', id).select('id');
  if (error || !data.length) { fail(error || new Error('нет доступа')); return false; }
  const c = S.list.find(x => x.id === id); if (c) Object.assign(c, body);
  load._sig = ''; render(); if (okText) toast(okText); reload(); return true;
}

/* ---------- фильтры и итоги ---------- */
const TABS = [
  ['all', 'Все', () => true],
  ['due', 'Связаться сегодня', due],
  ['owe', 'Ждём оплату', active],
  ['paid', 'Оплатили', c => c.stage === 'paid'],
];
const norm = s => String(s || '').toLowerCase().replace(/ё/g, 'е');
function filtered() {
  const f = TABS.find(t => t[0] === S.tab)[2], q = norm(S.q).trim(), qd = digits(q);
  return S.list.filter(c => f(c) && (S.lost || q || c.stage !== 'lost') && (!q
    || norm([c.name, c.email, c.tg, c.orders, c.tariff, c.feedback, c.next_step].join(' ')).includes(q)
    || (qd.length > 3 && digits(c.phone).includes(qd))));
}
function renderKpis() {
  const live = S.list.filter(c => c.stage !== 'lost'), sum = live.reduce((s, c) => s + c.price, 0);
  const got = S.list.reduce((s, c) => s + paidOf(c), 0), left = live.reduce((s, c) => s + leftOf(c), 0);
  const pd = S.list.filter(c => c.stage === 'paid').length, bk = S.list.filter(c => c.stage === 'booked').length;
  const k = (t, v, n, cls = '') => `<div class="kpi ${cls}"><span>${t}</span><b>${v}</b><i>${n}</i></div>`;
  $('kpis').innerHTML = k('Клиентов', S.list.length, `${pd} ${plural(pd, 'оплатил', 'оплатили', 'оплатили')}, ${bk} с бронью`)
    + k('Сумма заявок', rub(sum), 'без отказов') + k('Получено', rub(got), sum ? Math.round(got / sum * 100) + '% от суммы' : ' ', 'ok') + k('Осталось получить', rub(left), 'с бронями и рассрочками', 'warn');
}
function render() {
  renderKpis();
  $('tabs').innerHTML = TABS.map(([k, n, f]) => `<button class="tab ${S.tab === k ? 'on' : ''}" aria-pressed="${S.tab === k}" data-tab="${k}">${n}<span class="n">${S.list.filter(c => f(c) && c.stage !== 'lost').length}</span></button>`).join('');
  document.querySelectorAll('#fView [data-view]').forEach(b => { b.classList.toggle('on', b.dataset.view === S.view); b.setAttribute('aria-pressed', b.dataset.view === S.view); });
  const items = filtered(), main = $('main');
  if (!S.list.length) { main.innerHTML = '<div class="empty">Клиентов пока нет. Нажмите «+ Клиент».</div>'; return; }
  if (!items.length) { main.innerHTML = '<div class="empty">Никого не нашлось.</div>'; return; }
  const st = STAGES.filter(s => s[0] !== 'lost' || S.lost || items.some(c => c.stage === 'lost'));
  const byNext = (a, b) => (a.next_date || '9999').localeCompare(b.next_date || '9999') || b.price - a.price || a.id - b.id;
  const head = (s, its) => `<div class="hd"><span class="ic">${s[2]}</span><span class="hn">${s[1]}</span><span class="cnt">${its.length}</span></div>`;
  if (S.view === 'board') {
    const old = main.querySelector('.board'), x = old ? old.scrollLeft : 0;
    main.innerHTML = `<div class="board" style="--n:${st.length}">` + st.map(s => {
      const its = items.filter(c => c.stage === s[0]).sort(byNext), sum = its.reduce((n, c) => n + c.price, 0);
      return `<section class="col k-${s[0]}${its.length ? '' : ' void'}" data-col="${s[0]}" aria-label="${s[1]}">${head(s, its)}<div class="sum">${its.length ? rub(sum) : ''}</div><div class="cb">${its.map(cardHtml).join('') || '<div class="nocard">Пусто</div>'}</div></section>`;
    }).join('') + '</div>';
    main.querySelector('.board').scrollLeft = x; wireBoard(); return;
  }
  main.innerHTML = st.map(s => { const its = items.filter(c => c.stage === s[0]).sort(byNext); return its.length ? `<section class="sect k-${s[0]}">${head(s, its)}${its.map(rowHtml).join('')}</section>` : ''; }).join('');
}
function dl(c) {
  if (!c.next_date || c.stage === 'lost') return '';
  return `<span class="dl ${c.next_date < today() ? 'late' : c.next_date === today() ? 'today' : ''}">${IC.cal}${dayName(c.next_date)}</span>`;
}
const money = c => { const p = paidOf(c); return p >= c.price && c.price ? `<span class="okc">оплачено ${rub(p)}</span>` : p ? `<span>внесено ${rub(p)}<br>осталось ${rub(leftOf(c))}</span>` : ''; };
function cardHtml(c) {
  const p = paidOf(c), d = dl(c);
  return `<div class="card ${due(c) ? 'hot' : ''}" draggable="true" tabindex="0" role="button" data-id="${c.id}">
    <div class="who">${avatar(c)}<span class="tt">${esc(c.name)}</span></div>
    <div class="top"><span>${esc(c.tariff || 'Тариф не указан')}</span><b>${rub(c.price)}</b></div>
    ${p ? `<div class="bar2"><b style="width:${Math.min(100, Math.round(p / (c.price || p) * 100))}%"></b></div><div class="mon">${money(c)}</div>` : ''}
    ${c.next_step && c.stage !== 'lost' ? `<div class="nx">${nb(c.next_step)}</div>` : ''}
    ${d ? `<div class="bot">${d}</div>` : ''}</div>`;
}
function rowHtml(c) {
  return `<div class="row ${due(c) ? 'hot' : ''}" tabindex="0" role="button" data-id="${c.id}">${avatar(c)}<div class="t"><div class="tt">${esc(c.name)}</div>
    <div class="meta"><span>${esc(c.tariff || '')}</span>${money(c)}${dl(c)}${c.next_step ? `<span>${nb(c.next_step)}</span>` : ''}</div></div><b class="pr">${rub(c.price)}</b></div>`;
}
function wireBoard() {
  document.querySelectorAll('.card').forEach(el => {
    el.ondragstart = e => { e.dataTransfer.setData('text/plain', el.dataset.id); e.dataTransfer.effectAllowed = 'move'; el.classList.add('drag'); };
    el.ondragend = () => el.classList.remove('drag');
  });
  document.querySelectorAll('.col').forEach(col => {
    col.ondragover = e => { e.preventDefault(); col.classList.add('drop'); };
    col.ondragleave = e => { if (!col.contains(e.relatedTarget)) col.classList.remove('drop'); };
    col.ondrop = e => {
      e.preventDefault(); col.classList.remove('drop');
      const c = S.list.find(x => x.id === +e.dataTransfer.getData('text/plain'));
      if (c && c.stage !== col.dataset.col) setStage(c, col.dataset.col);
    };
  });
}
function setStage(c, st) {
  const note = st === 'paid' && leftOf(c) ? `Этап: Оплачено. В оплатах не хватает ${rub(leftOf(c))}` : 'Этап: ' + SNAME[st];
  return patch(c.id, { stage: st }, note);
}
function wire() {
  $('tabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) { S.tab = b.dataset.tab; render(); } };
  $('q').oninput = e => { S.q = e.target.value; render(); };
  $('fView').onclick = e => { const b = e.target.closest('[data-view]'); if (b) { S.view = b.dataset.view; localStorage.setItem('crm-view', S.view); render(); } };
  $('fLost').onchange = e => { S.lost = e.target.checked; render(); };
  S.view = localStorage.getItem('crm-view') || (innerWidth < 700 ? 'list' : 'board');
  $('main').onclick = e => { const r = e.target.closest('[data-id]'); if (r) openClient(+r.dataset.id); };
  $('main').onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.id) { e.preventDefault(); openClient(+e.target.dataset.id); } };
  $('newBtn').onclick = newClient;
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('ov').classList.contains('hidden')) closeModal(); });
  $('ov').onmousedown = e => { if (e.target === $('ov')) closeModal(); };
  window.addEventListener('hashchange', openFromHash);
}
function openFromHash() { const m = location.hash.match(/client=(\d+)/); if (m && S.open !== +m[1]) openClient(+m[1]); }

/* ---------- окно клиента ---------- */
function closeModal(force) {
  if (!force && $('ov').dataset.dirty === '1' && !confirm('Есть несохранённые изменения. Закрыть без сохранения?')) return;
  const id = S.open; $('ov').classList.add('hidden'); $('ov').innerHTML = ''; $('ov').dataset.dirty = ''; S.open = null;
  if (location.hash) history.replaceState(null, '', location.pathname);
  const el = id && document.querySelector(`[data-id="${id}"]`); if (el) el.focus({ preventScroll: true });
}
const fld = (l, id, v, type = 'text', extra = '') => `<div class="fld"><label for="${id}">${l}</label><input class="in" id="${id}" type="${type}" value="${esc(v)}" ${extra}></div>`;
const tariffSel = v => { const o = Object.keys(TARIFFS); if (v && !o.includes(v)) o.push(v); return `<option value="">Не выбран</option>` + o.map(t => `<option ${t === v ? 'selected' : ''}>${esc(t)}</option>`).join(''); };
function fieldsHtml(c) {
  return `<div class="grid">
      ${fld('Телефон', 'cPhone', c.phone, 'tel')}${fld('Телеграм', 'cTg', c.tg, 'text', 'placeholder="@ник"')}${fld('Почта', 'cEmail', c.email, 'email')}
      <div class="fld"><label for="cTariff">Тариф</label><select class="in" id="cTariff">${tariffSel(c.tariff)}</select></div>
      ${fld('Стоимость, ₽', 'cPrice', c.price || '', 'number', 'min="0" step="1" inputmode="numeric"')}${fld('Откуда пришёл', 'cSource', c.source)}
    </div>
    <div class="grid g2"><div class="fld"><label for="cNext">Следующий шаг</label><textarea class="in one" id="cNext" rows="1" placeholder="Что сделать">${esc(c.next_step)}</textarea></div>
      ${fld('Когда', 'cDate', c.next_date, 'date')}</div>
    <div class="fld"><label for="cFb">Обратная связь Димы</label><textarea class="in" id="cFb">${esc(c.feedback)}</textarea></div>`;
}
const readFields = () => {
  const v = id => $(id).value.trim() || null;
  return { name: $('cName').value.trim(), phone: v('cPhone'), tg: v('cTg'), email: v('cEmail'), tariff: v('cTariff'), price: Math.max(0, Math.round(+$('cPrice').value || 0)), source: v('cSource'), next_step: v('cNext'), next_date: v('cDate'), feedback: v('cFb') };
};
const grow = el => { el.style.height = 'auto'; el.style.height = el.scrollHeight + 2 + 'px'; };
function wireFields() {
  $('ov').querySelectorAll('.main-f textarea').forEach(el => { grow(el); el.addEventListener('input', () => grow(el)); });
  $('cTariff').onchange = () => { const p = TARIFFS[$('cTariff').value]; if (p) $('cPrice').value = p; };
  $('ov').querySelectorAll('.main-f input,.main-f select,.main-f textarea,.ttl').forEach(el => el.addEventListener('input', () => { $('ov').dataset.dirty = '1'; }));
}
function openClient(id) {
  const c = S.list.find(x => x.id === id); if (!c) return;
  if (S.open && S.open !== id) { closeModal(); if (S.open) return; }
  S.open = id; history.replaceState(null, '', '#client=' + id);
  const ov = $('ov');
  ov.innerHTML = `<div class="modal k-${c.stage}" role="dialog" aria-modal="true" aria-label="${esc(c.name)}"><div class="mh">${avatar(c)}<input class="ttl" id="cName" value="${esc(c.name)}" aria-label="Имя"><button class="x" id="mx" aria-label="Закрыть">×</button></div>
  <div class="mb">
    <div class="actions"><select class="sel" id="cStage" aria-label="Этап">${STAGES.map(s => `<option value="${s[0]}" ${s[0] === c.stage ? 'selected' : ''}>${s[1]}</option>`).join('')}</select>${contacts(c)}</div>
    <div class="main-f">${fieldsHtml(c)}</div>
    <div class="actions" style="margin-top:12px"><button class="primary" id="cSave">Сохранить</button>${S.owner ? '<button class="ghost danger" id="cDel">Удалить клиента</button>' : ''}</div>
    <p class="muted small">Заявка: ${msk(c.applied_at) || 'дата не указана'}${c.orders ? ' · заказ ' + esc(c.orders) : ''}</p>
    <div class="sec"><h4>Оплаты</h4><div id="pays"></div>
      <form class="payf" id="payForm"><input class="in" id="pSum" type="number" min="1" step="1" inputmode="numeric" placeholder="Сумма, ₽" aria-label="Сумма оплаты" required>
        <select class="in" id="pKind" aria-label="Вид оплаты"><option>Бронь</option><option>Оплата</option><option>Платёж по рассрочке</option></select>
        <input class="in" id="pDate" type="date" value="${today()}" max="${today()}" aria-label="Дата оплаты" required><button class="ghost" type="submit">Добавить оплату</button></form></div>
    <div class="sec"><h4>История</h4><form class="compose" id="cmForm"><textarea class="in" id="cmText" placeholder="О чём поговорили, что решили" aria-label="Комментарий" required></textarea><div><button class="ghost" type="submit">Добавить запись</button></div></form><div id="evs" class="muted small">Загружаю…</div></div>
  </div></div>`;
  ov.classList.remove('hidden'); ov.dataset.dirty = ''; ov.scrollTop = 0; wireFields(); $('mx').onclick = () => closeModal(); $('mx').focus();
  $('cStage').onchange = async e => { const x = S.list.find(z => z.id === id), v = e.target.value; if (await setStage(x, v)) ov.querySelector('.modal').className = 'modal k-' + v; else e.target.value = x.stage; };
  $('cSave').onclick = async () => {
    const b = readFields(); if (!b.name) return toast('Напишите имя');
    $('cSave').disabled = true; const ok = await patch(id, b, 'Сохранено'); $('cSave').disabled = false; if (ok) { ov.dataset.dirty = ''; renderPays(); }
  };
  if (S.owner) $('cDel').onclick = async () => {
    if (!confirm(`Удалить клиента «${c.name}» вместе с оплатами и историей? Вернуть будет нельзя.`)) return;
    const { error } = await sb.from('crm_clients').delete().eq('id', id); if (error) return fail(error); closeModal(true); load._sig = ''; await load(); toast('Клиент удалён');
  };
  $('payForm').onsubmit = async e => {
    e.preventDefault(); const amount = Math.round(+$('pSum').value), d = $('pDate').value; if (!(amount > 0)) return;
    const btn = e.target.querySelector('button'); btn.disabled = true;
    const { error } = await sb.from('crm_payments').insert({ client_id: id, amount, kind: $('pKind').value, paid_at: d === today() ? new Date().toISOString() : new Date(d + 'T12:00').toISOString() });
    btn.disabled = false; if (error) return fail(error);
    $('pSum').value = ''; toast('Оплата добавлена'); load._sig = ''; await load(); renderPays(); loadEvents();
    const n = S.list.find(x => x.id === id); if (n && S.open === id) { $('cStage').value = n.stage; ov.querySelector('.modal').className = 'modal k-' + n.stage; }
  };
  $('cmForm').onsubmit = async e => {
    e.preventDefault(); const body = $('cmText').value.trim(); if (!body) return;
    const { error } = await sb.from('crm_events').insert({ client_id: id, body }); if (error) return fail(error);
    $('cmText').value = ''; loadEvents();
  };
  renderPays(); loadEvents();
}
function renderPays() {
  const c = S.list.find(x => x.id === S.open); if (!c || !$('pays')) return;
  const ps = [...(c.crm_payments || [])].sort((a, b) => a.paid_at.localeCompare(b.paid_at));
  $('pays').innerHTML = `<div class="paysum"><span>Стоимость <b>${rub(c.price)}</b></span><span>Внесено <b>${rub(paidOf(c))}</b></span><span>Осталось <b>${rub(leftOf(c))}</b></span></div>`
    + ps.map(p => `<div class="pay"><b>${rub(p.amount)}</b><span>${esc(p.kind)}, ${msk(p.paid_at)}${p.note ? ' · ' + esc(p.note) : ''}</span>${S.owner ? `<button class="x" data-dp="${p.id}" aria-label="Удалить оплату">×</button>` : ''}</div>`).join('');
  $('pays').querySelectorAll('[data-dp]').forEach(b => b.onclick = async () => {
    if (!confirm('Удалить эту оплату из карточки? Деньги клиенту при этом не возвращаются.')) return;
    const { error } = await sb.from('crm_payments').delete().eq('id', +b.dataset.dp); if (error) return fail(error);
    load._sig = ''; await load(); renderPays(); toast('Оплата удалена. Проверьте этап');
  });
}
async function loadEvents() {
  const id = S.open; if (!id) return;
  const { data, error } = await sb.from('crm_events').select('*').eq('client_id', id).order('at', { ascending: false }).order('id', { ascending: false }).limit(300);
  if (S.open !== id || !$('evs')) return; if (error) return fail(error);
  $('evs').className = '';
  $('evs').innerHTML = data.map(e => e.kind === 'comment'
    ? `<div class="cm"><div class="h"><b>${esc(e.author)}</b> · ${msk(e.at)}</div><div class="tx">${esc(e.body)}</div></div>`
    : `<div class="hist">${msk(e.at)} · ${esc(e.body)}${e.author ? ' · ' + esc(e.author) : ''}</div>`).join('') || '<p class="muted small">Записей пока нет.</p>';
}
function newClient() {
  const ov = $('ov'); S.open = null;
  ov.innerHTML = `<div class="modal k-new" role="dialog" aria-modal="true" aria-label="Новый клиент"><div class="mh"><input class="ttl" id="cName" placeholder="Имя клиента" aria-label="Имя"><button class="x" id="mx" aria-label="Закрыть">×</button></div>
    <div class="mb"><div class="main-f">${fieldsHtml({ tariff: 'Базовый', price: TARIFFS['Базовый'] })}</div>
    <div class="actions" style="margin-top:12px"><button class="primary" id="cSave">Добавить клиента</button></div></div></div>`;
  ov.classList.remove('hidden'); ov.dataset.dirty = ''; wireFields(); $('mx').onclick = () => closeModal(); $('cName').focus();
  $('cSave').onclick = async () => {
    const b = readFields(); if (!b.name) return toast('Напишите имя');
    $('cSave').disabled = true; const { error } = await sb.from('crm_clients').insert({ ...b, applied_at: new Date().toISOString() }); $('cSave').disabled = false;
    if (error) return fail(error); closeModal(true); load._sig = ''; await load(); toast('Клиент добавлен');
  };
}

start();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
