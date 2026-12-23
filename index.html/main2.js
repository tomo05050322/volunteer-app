'use strict';

/* ===== 設定（コードを触るのはここだけ） ===== */
const CONFIG = {
  // GASのウェブアプリURL（末尾が /exec）。空のままだとデモモードで動きます。
  GAS_URL: '',
  // true: 開催日を過ぎた案件を自動で隠す
  HIDE_PAST: true,
};

const PRESET_TAGS = ['初心者歓迎', '午前のみ', '午後から', '単発OK', '子ども', '環境', '交通費支給'];
const CACHE_KEY = 'volunteer-items-v1';
const DEMO = !CONFIG.GAS_URL;

/* ===== デモ用データ（架空の案件。日付は今日を基準に自動で作る） ===== */
function daysLater(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}
const DEMO_FORM = 'https://docs.google.com/forms/';
const DUMMY = [
  { id: 'd1', title: 'サンポート高松 海辺の清掃活動', date: daysLater(4), time: '9:00〜11:30', place: 'サンポート高松', items: '軍手、飲み物、汚れてもいい靴', tags: '初心者歓迎,午前のみ,環境', formUrl: DEMO_FORM, description: '高松港周辺のごみ拾いです。ごみ袋とトングはこちらで用意します。\n雨天の場合は中止し、前日の夜に連絡します。' },
  { id: 'd2', title: 'こども食堂の調理・配膳サポート', date: daysLater(9), time: '15:00〜19:00', place: '瓦町駅周辺の公民館', items: 'エプロン、三角巾、マスク', tags: '子ども,午後から', formUrl: DEMO_FORM, description: '夕食づくりと配膳、食後の遊び相手をお願いします。料理が苦手でも大丈夫です。' },
  { id: 'd3', title: '栗林公園周辺の観光案内ボランティア', date: daysLater(12), time: '10:00〜15:00', place: '栗林公園 東門前', items: '歩きやすい靴、飲み物', tags: '単発OK,交通費支給', formUrl: DEMO_FORM, description: '観光客への道案内とパンフレット配布です。簡単な英語を使う場面があります。' },
  { id: 'd4', title: '女木島ビーチクリーン', date: daysLater(18), time: '8:30〜12:00', place: '高松港フェリー乗り場集合', items: '軍手、帽子、タオル、飲み物', tags: '初心者歓迎,環境,交通費支給', formUrl: DEMO_FORM, description: 'フェリーで女木島へ渡り、海岸の漂着ごみを回収します。集合時間に遅れるとフェリーに乗れないので注意してください。' },
];

/* ===== 小道具 ===== */
const $ = (s) => document.querySelector(s);
function el(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text) n.textContent = text;   // textContentを使うので入力値がHTMLとして実行されない
  return n;
}
const splitTags = (s) => [...new Set(String(s || '').split(/[,、，]/).map((t) => t.trim()).filter(Boolean))];
const safeUrl = (u) => (/^https:\/\//i.test(String(u || '').trim()) ? String(u).trim() : '');

// "2026/1/5" "2026-01-05" "1/5" "1月5日" に対応。読めない書き方は null
function parseDate(value) {
  const s = String(value || '').trim();
  let m = s.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (m) return new Date(+m[1], m[2] - 1, +m[3]);
  m = s.match(/^(\d{1,2})[/月](\d{1,2})/);
  if (!m) return null;
  const now = new Date();
  const d = new Date(now.getFullYear(), m[1] - 1, +m[2]);
  const HALF_YEAR = 183 * 86400000;
  if (now - d > HALF_YEAR) d.setFullYear(d.getFullYear() + 1);   // 年末に書いた「1/10」は翌年
  if (d - now > HALF_YEAR) d.setFullYear(d.getFullYear() - 1);
  return d;
}
function dateNode(value) {
  const wrap = el('span', 'date');
  const d = parseDate(value);
  if (!d) {
    wrap.append(el('b', '', value || '日程調整中'));
    return wrap;
  }
  const week = '日月火水木金土'[d.getDay()];
  const year = d.getFullYear() !== new Date().getFullYear() ? `${d.getFullYear()}年` : '';
  wrap.append(el('b', '', `${d.getMonth() + 1}/${d.getDate()}`), el('small', '', `${year}（${week}）`));
  return wrap;
}
const tagNodes = (tags) => splitTags(tags).map((t) => el('span', 'tag', t));

/* ===== 状態 ===== */
let items = [];
let activeTag = 'すべて';
let adminPass = '';          // 画面を閉じるまでメモリに持つだけ（保存しない）
let requestId = '';          // 二重投稿の防止用

function visibleItems() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const time = (it) => parseDate(it.date)?.getTime() ?? Infinity;
  return items
    .filter((it) => !CONFIG.HIDE_PAST || time(it) >= today.getTime())
    .sort((a, b) => time(a) - time(b));
}

/* ===== 描画 ===== */
function render() {
  const all = visibleItems();
  const tags = [...new Set(all.flatMap((it) => splitTags(it.tags)))];
  if (!tags.includes(activeTag)) activeTag = 'すべて';

  const filters = $('#filters');
  const scroll = filters.scrollLeft;
  filters.replaceChildren(...['すべて', ...tags].map((t) => {
    const b = el('button', 'chip', t);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(t === activeTag));
    b.onclick = () => { activeTag = t; render(); };
    return b;
  }));
  filters.scrollLeft = scroll;

  const shown = activeTag === 'すべて' ? all : all.filter((it) => splitTags(it.tags).includes(activeTag));
  $('#count').textContent = `${shown.length}件の募集`;

  if (!shown.length) {
    $('#list').replaceChildren(el('p', 'empty', 'いま募集中の案件はありません'));
    return;
  }
  $('#list').replaceChildren(...shown.map((it) => {
    const card = el('button', 'card');
    card.type = 'button';
    const tagWrap = el('span', 'tags');
    tagWrap.style.display = 'flex';
    tagWrap.append(...tagNodes(it.tags));
    card.append(
      dateNode(it.date),
      el('span', 'title', it.title),
      el('span', 'meta', [it.time, it.place].filter(Boolean).join('　・　')),
      tagWrap,
    );
    card.onclick = () => openDetail(it);
    return card;
  }));
}

/* ===== シート（モーダル） ===== */
// 端末の「戻る」操作でページではなくシートだけが閉じるようにする
function openSheet(dialog) {
  dialog.showModal();
  document.body.classList.add('locked');
  history.pushState({ sheet: true }, '');
}
function closeSheet() {
  if (history.state?.sheet) history.back();
  else document.querySelectorAll('dialog[open]').forEach((d) => d.close());
}
window.addEventListener('popstate', () => {
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
});
document.querySelectorAll('dialog').forEach((d) => {
  d.addEventListener('close', () => document.body.classList.remove('locked'));
  d.addEventListener('cancel', (e) => { e.preventDefault(); closeSheet(); });
  // 背景タップで閉じる（入力中の投稿フォームは誤操作防止のため閉じない）
  d.addEventListener('click', (e) => { if (e.target === d && d.id === 'detail') closeSheet(); });
  d.querySelector('[data-close]').onclick = closeSheet;
});

function openDetail(it) {
  $('#dDate').replaceChildren(...dateNode(it.date).childNodes);
  $('#dTitle').textContent = it.title;
  const rows = [['時間', it.time], ['場所', it.place], ['持ち物', it.items], ['詳しい説明', it.description]];
  $('#dInfo').replaceChildren(...rows.filter(([, v]) => v).map(([k, v]) => {
    const row = el('div');
    row.append(el('dt', '', k), el('dd', '', v));
    return row;
  }));
  $('#dTags').replaceChildren(...tagNodes(it.tags));

  const apply = $('#dApply');
  const url = safeUrl(it.formUrl);
  if (url) {
    apply.href = url;
    apply.removeAttribute('aria-disabled');
    apply.textContent = 'このボランティアに応募する';
  } else {
    apply.removeAttribute('href');
    apply.setAttribute('aria-disabled', 'true');
    apply.textContent = '応募フォーム準備中';
  }
  openSheet($('#detail'));
  $('#detail .sheet-body').scrollTop = 0;
  $('#dTitle').focus();
}

/* ===== 通信 ===== */
async function request(options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const url = options ? CONFIG.GAS_URL : `${CONFIG.GAS_URL}?t=${Date.now()}`;
    const res = await fetch(url, { ...options, signal: controller.signal });
    const data = await res.json();
    if (!data.ok) throw Object.assign(new Error(data.error || 'エラーが発生しました'), { fromServer: true });
    return data;
  } finally {
    clearTimeout(timer);
  }
}
// text/plain で送るとプリフライト(OPTIONS)が起きず、GASでもCORSエラーにならない
const post = (body) => request({
  method: 'POST',
  headers: { 'Content-Type': 'text/plain;charset=utf-8' },
  body: JSON.stringify(body),
});
const errorText = (e) => (e.fromServer ? e.message : '通信に失敗しました。電波を確認してもう一度お試しください。');

function notice(text) {
  $('#notice').textContent = text;
  $('#notice').hidden = !text;
}

async function load() {
  if (DEMO) {
    items = DUMMY.slice();
    notice('デモ表示中です（案件は架空のものです）');
    render();
    return;
  }
  // 前回の内容をすぐ表示してから、最新を取りに行く
  let cached = null;
  try { cached = JSON.parse(localStorage.getItem(CACHE_KEY)); } catch { /* 使えなくても問題なし */ }
  if (Array.isArray(cached)) { items = cached; render(); }
  else $('#list').replaceChildren(el('div', 'skeleton'), el('div', 'skeleton'));

  try {
    await refresh();
  } catch {
    if (Array.isArray(cached)) {
      notice('最新の情報を取得できませんでした。前回の内容を表示しています。');
      return;
    }
    const box = el('p', 'empty', '読み込めませんでした');
    const retry = el('button', '', 'もう一度読み込む');
    retry.onclick = load;
    box.append(retry);
    $('#count').textContent = '';
    $('#list').replaceChildren(box);
  }
}
async function refresh() {
  items = (await request()).items;
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(items)); } catch { /* 同上 */ }
  notice('');
  render();
}

/* ===== 幹部用 ===== */
function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2600);
}
async function busy(form, label, task) {
  const button = form.querySelector('[type="submit"]');
  const original = button.textContent;
  button.disabled = true;
  button.textContent = label;
  try { await task(); }
  finally { button.disabled = false; button.textContent = original; }
}
function showPostForm(show) {
  $('#loginForm').hidden = show;
  $('#postForm').hidden = !show;
}
function buildTagChecks() {
  const checked = new Set([...document.querySelectorAll('#tagChecks input:checked')].map((i) => i.value));
  const tags = [...new Set([...PRESET_TAGS, ...items.flatMap((it) => splitTags(it.tags))])];
  $('#tagChecks').replaceChildren(...tags.map((t) => {
    const label = el('label');
    const input = el('input');
    input.type = 'checkbox';
    input.name = 'tag';
    input.value = t;
    input.checked = checked.has(t);
    label.append(input, el('span', '', t));
    return label;
  }));
}

$('#adminOpen').onclick = () => {
  showPostForm(Boolean(adminPass));
  $('#loginMsg').textContent = DEMO ? 'デモモード：好きな文字を入力してください' : '';
  buildTagChecks();
  openSheet($('#admin'));
};

$('#loginForm').onsubmit = (e) => {
  e.preventDefault();
  const form = e.target;
  const pass = form.elements.pass.value;
  busy(form, '確認中…', async () => {
    try {
      if (!DEMO) await post({ action: 'auth', password: pass });
      adminPass = pass;
      form.reset();
      showPostForm(true);
    } catch (err) {
      $('#loginMsg').textContent = errorText(err);
    }
  });
};

$('#postForm').onsubmit = (e) => {
  e.preventDefault();
  const form = e.target;
  const f = new FormData(form);
  const get = (k) => String(f.get(k) || '').trim();
  const msg = $('#postMsg');
  msg.textContent = '';

  if (!get('title') || !get('place')) { msg.textContent = 'タイトルと場所を入力してください'; return; }
  if (get('formUrl') && !safeUrl(get('formUrl'))) { msg.textContent = '応募フォームURLは https:// から始めてください'; return; }
  if (get('end') && get('end') <= get('start')) { msg.textContent = '終了は開始より後の時刻にしてください'; return; }

  requestId = requestId || `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const item = {
    id: requestId,
    title: get('title'),
    date: get('date').replace(/-/g, '/'),
    time: `${get('start')}〜${get('end')}`,
    place: get('place'),
    items: get('items'),
    tags: splitTags([...f.getAll('tag'), get('extraTags')].join(',')).join(','),
    formUrl: get('formUrl'),
    description: get('description'),
  };

  busy(form, '投稿中…', async () => {
    try {
      if (DEMO) items.push(item);
      else await post({ action: 'create', password: adminPass, item });
    } catch (err) {
      msg.textContent = errorText(err);
      if (err.fromServer && err.message.includes('合言葉')) { adminPass = ''; showPostForm(false); $('#loginMsg').textContent = err.message; }
      return;
    }
    requestId = '';
    form.reset();
    closeSheet();
    activeTag = 'すべて';
    toast('投稿しました！');
    if (DEMO) { render(); return; }
    try { await refresh(); }
    catch { notice('投稿は完了しました。一覧はページを再読み込みすると更新されます。'); }
  });
};

load();
