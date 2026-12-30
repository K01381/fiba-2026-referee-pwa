import { RULES, RULE_CATEGORIES, RULE_META, CHANGES_2026 } from './data/rules.js';
import { DECISIONS, DECISION_CATEGORIES } from './data/decisions.js';
import { store, local } from './lib/db.js';
import { uid, escapeHtml, fmtClock, fmtTime, downloadBlob, blobToDataUrl, tone, vibrate, debounce } from './lib/utils.js';
import { CameraController, Annotator } from './camera.js';
import * as auth from './lib/auth.js';

const $ = sel => document.querySelector(sel);
const $$ = sel => [...document.querySelectorAll(sel)];

const DEFAULT_GAME = {
  teamA: 'A 队', teamB: 'B 队', scoreA: 0, scoreB: 0, quarter: 1,
  gameClock: 600, gameRunning: false, shotClock: 24, shotRunning: false,
  foulsA: 0, foulsB: 0, toA: 5, toB: 5, playerFouls: [],
};

const state = {
  view: 'home',
  game: { ...DEFAULT_GAME, ...local.get('game', {}) },
  media: [],
  events: [],
  settings: local.get('settings', { visionUrl: '', visionKey: '', visionModel: '' }),
  user: auth.getSession(),
  pendingAvatar: null,
  pendingOtp: null,
  authTab: 'login', authMode: 'otp',
  authDraft: { phone: '', wechatId: '', password: '', code: '', name: '', avatar: '🏀' },
  decisionCat: 'all', decisionQuery: '',
  ruleCat: 'all', ruleQuery: '',
  homeChannel: 'rules-detail', homeQuery: '',
  mediaFilter: 'all',
  helpers: { 8: { left: 8, running: false }, 5: { left: 5, running: false }, 3: { left: 3, running: false } },
  activeDecision: null,
  decisionStep: null,
  decisionPath: [],
  lastTick: Date.now(),
};

const urlCache = new Map();
const cam = new CameraController($('#cameraVideo'), $('#overlayCanvas'));
let activeMediaId = null;

function mediaUrl(id, blob) {
  if (!urlCache.has(id)) urlCache.set(id, URL.createObjectURL(blob));
  return urlCache.get(id);
}

function replaceMediaBlob(m, blob) {
  if (urlCache.has(m.id)) { URL.revokeObjectURL(urlCache.get(m.id)); urlCache.delete(m.id); }
  m.blob = blob;
  m.mime = blob.type;
}

function snapshot() {
  const g = state.game;
  return {
    quarter: g.quarter, gameClock: fmtClock(g.gameClock), shotClock: g.shotClock,
    scoreA: g.scoreA, scoreB: g.scoreB, teamA: g.teamA, teamB: g.teamB,
  };
}

function quarterName(q) {
  if (q <= 4) return `第 ${q} 节`;
  return `加时 ${q - 4}`;
}

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, 2400);
}

function saveGame() { local.set('game', state.game); }

/* ---------------- 导航与 HUD ---------------- */
function switchView(view) {
  state.view = view;
  $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + view));
  $$('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.view === view));
  cam.resizeOverlay();
  if (view === 'decisions') renderDecisionList();
  if (view === 'home') renderRuleList();
}

function openHomeChannel(channel) {
  switchView('home');
  switchHomeChannel(channel);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderHud() {
  const g = state.game;
  $('#hudClock').textContent = `${fmtClock(g.gameClock)} / ${Math.ceil(g.shotClock)}`;
  $('#camStatus').textContent = cam.stream
    ? `取景中 · ${cam.facing === 'environment' ? '后置' : '前置'} · 参考线仅作辅助`
    : '待机 · 视觉参考线仅作辅助';
}

/* ---------------- 时钟循环 ---------------- */
function tick() {
  const now = Date.now();
  const dt = Math.min((now - state.lastTick) / 1000, 1);
  state.lastTick = now;
  let changed = false;
  const g = state.game;

  if (g.gameRunning) {
    g.gameClock = Math.max(0, g.gameClock - dt);
    changed = true;
    if (g.gameClock <= 0) {
      g.gameRunning = false;
      tone(520, 0.35); vibrate(120);
      toast('本节比赛时间到');
    }
  }
  if (g.shotRunning) {
    g.shotClock = Math.max(0, g.shotClock - dt);
    changed = true;
    if (g.shotClock <= 0) {
      g.shotRunning = false;
      tone(660, 0.35); vibrate(120);
      toast('24 秒进攻时间到');
    }
  }
  for (const sec of [8, 5, 3]) {
    const h = state.helpers[sec];
    if (h.running) {
      h.left = Math.max(0, h.left - dt);
      changed = true;
      if (h.left <= 0) {
        h.running = false;
        tone(760, 0.25); vibrate(80);
        toast(`${sec} 秒辅助计时结束`);
      }
    }
  }
  if (changed) { renderClocks(); renderHud(); }
}
setInterval(tick, 100);

function renderClocks() {
  const g = state.game;
  $('#gameClock').textContent = fmtClock(g.gameClock);
  $('#shotClock').textContent = String(Math.ceil(g.shotClock));
  $('#gameClock').classList.toggle('urgent', g.gameClock > 0 && g.gameClock <= 60 && g.gameRunning);
  $('#shotClock').classList.toggle('urgent', g.shotClock > 0 && g.shotClock <= 5 && g.shotRunning);
  for (const sec of [8, 5, 3]) {
    const h = state.helpers[sec];
    $('#helper' + sec).textContent = Math.ceil(h.left);
    $(`.helper-btn[data-sec="${sec}"]`).classList.toggle('running', h.running);
  }
}

function renderGame() {
  const g = state.game;
  $('#teamAName').value = g.teamA;
  $('#teamBName').value = g.teamB;
  $('#scoreA').textContent = g.scoreA;
  $('#scoreB').textContent = g.scoreB;
  $('#quarterLabel').textContent = quarterName(g.quarter);
  $$('#quarterRow button').forEach(b => b.classList.toggle('active', +b.dataset.q === g.quarter));
  $('#btnGameToggle').textContent = g.gameRunning ? '暂停' : '开始';
  $('#btnShotToggle').textContent = g.shotRunning ? '暂停' : '开始';
  $('#foulTeamA').textContent = g.teamA;
  $('#foulTeamB').textContent = g.teamB;
  $('#bonusA').textContent = `${g.foulsA}犯`;
  $('#bonusB').textContent = `${g.foulsB}犯`;
  $('#teamFoulsA').textContent = g.foulsA;
  $('#teamFoulsB').textContent = g.foulsB;
  $('#bonusBadgeA').textContent = g.foulsA >= 4 ? '罚球状态' : '未罚球';
  $('#bonusBadgeB').textContent = g.foulsB >= 4 ? '罚球状态' : '未罚球';
  $('#bonusBadgeA').classList.toggle('on', g.foulsA >= 4);
  $('#bonusBadgeB').classList.toggle('on', g.foulsB >= 4);
  $('#toA').textContent = g.toA;
  $('#toB').textContent = g.toB;
  $('#pfTeam option[value="A"]').textContent = g.teamA;
  $('#pfTeam option[value="B"]').textContent = g.teamB;
  renderClocks();
  renderPlayerFouls();
}

function renderPlayerFouls() {
  const g = state.game;
  const box = $('#pfList');
  if (!g.playerFouls.length) {
    box.innerHTML = '<div class="empty" style="padding:12px">暂无队员犯规记录</div>';
    return;
  }
  const counts = {};
  for (const f of g.playerFouls) {
    const k = `${f.team}#${f.number}`;
    counts[k] ??= { team: f.team, number: f.number, P: 0, C1: 0, C2: 0, DI: 0, FL: 0, GD: 0 };
    counts[k][f.type] = (counts[k][f.type] || 0) + 1;
  }
  box.innerHTML = Object.values(counts).reverse().map(c => {
    const total = c.P + c.C1 + c.C2 + c.DI + c.FL + c.GD;
    const reasons = [];
    if (total >= 5) reasons.push('5 犯离场');
    if (c.C1 >= 2) reasons.push('2×C1 驱逐');
    if (c.FL >= 2) reasons.push('2×FL 驱逐');
    if (c.C1 >= 1 && c.FL >= 1) reasons.push('C1+FL 驱逐');
    if (c.GD >= 1) reasons.push('GD 驱逐');
    const teamName = c.team === 'A' ? g.teamA : g.teamB;
    return `<div class="pf-item">
      <span><b>${escapeHtml(teamName)} #${c.number}</b></span>
      <span>P${c.P} · C1:${c.C1} · C2:${c.C2} · DI:${c.DI} · FL:${c.FL}</span>
      ${reasons.length ? `<span class="pf-eject">⚠ ${reasons.join(' / ')}</span>` : '<span style="margin-left:auto;color:var(--muted)">共 ' + total + ' 犯</span>'}
    </div>`;
  }).join('');
}

/* ---------------- 事件与媒体 ---------------- */
async function addEvent({ title, article = '', detail = '', mediaId = null, type = 'info' }) {
  const ev = {
    id: uid('log'), createdAt: Date.now(), quarter: state.game.quarter,
    gameClock: fmtClock(state.game.gameClock), title, article, detail, mediaId, type,
  };
  state.events.unshift(ev);
  await store.putEvent(ev);
  renderEvents();
  return ev;
}

function renderFilmstrip() {
  $('#mediaCount').textContent = state.media.length;
  const box = $('#filmstrip');
  if (!state.media.length) {
    box.innerHTML = '<div class="empty" style="padding:12px">尚无抓拍或录像，点击快门开始取证</div>';
    return;
  }
  box.innerHTML = state.media.slice(0, 12).map(m => `
    <div class="strip-item" data-media="${m.id}">
      ${m.type === 'image'
        ? `<img src="${mediaUrl(m.id, m.blob)}" alt="抓拍" />`
        : `<video src="${mediaUrl(m.id, m.blob)}" muted preload="metadata"></video>`}
      <span class="strip-badge">${m.type === 'image' ? '📷' : '▶'} ${fmtTime(m.createdAt)}</span>
    </div>`).join('');
}

function renderReplay() {
  renderMediaGrid();
  renderEvents();
}

function renderMediaGrid() {
  const f = state.mediaFilter;
  const list = state.media.filter(m => f === 'all' || m.type === f);
  const box = $('#mediaGrid');
  if (f === 'event') {
    box.innerHTML = '';
    return;
  }
  if (!list.length) {
    box.innerHTML = '<div class="empty">暂无匹配的取证素材</div>';
    return;
  }
  box.innerHTML = list.map(m => `
    <div class="media-tile" data-media="${m.id}">
      <div class="thumb">
        ${m.type === 'image'
          ? `<img src="${mediaUrl(m.id, m.blob)}" alt="取证画面" />`
          : `<video src="${mediaUrl(m.id, m.blob)}" muted preload="metadata"></video><span class="play-badge">▶ 慢放</span>`}
      </div>
      <div class="meta">
        <b>${escapeHtml(m.title || (m.type === 'image' ? '现场抓拍' : '现场录像'))}</b>
        Q${m.quarter} · ${m.gameClock} · ${fmtTime(m.createdAt)}
      </div>
    </div>`).join('');
}

function renderEvents() {
  $('#eventCount').textContent = state.events.length;
  const box = $('#eventList');
  if (!state.events.length) {
    box.innerHTML = '<div class="empty">暂无判罚记录；在「判罚」页完成决策后可一键记录</div>';
    return;
  }
  box.innerHTML = state.events.map(e => `
    <div class="event-item">
      <span class="ev-time">${fmtTime(e.createdAt)}</span>
      <div class="ev-body">
        <b>${escapeHtml(e.title)} ${e.mediaId ? '📎' : ''}</b>
        <small>Q${e.quarter} · 比赛钟 ${e.gameClock}${e.article ? ' · ' + escapeHtml(e.article) : ''}${e.detail ? ' · ' + escapeHtml(e.detail) : ''}</small>
      </div>
      ${e.mediaId ? `<button class="mini-btn" data-open-media="${e.mediaId}">查看</button>` : ''}
    </div>`).join('');
}

async function saveMedia(blob, type, title = '') {
  if (!blob || !blob.size) { toast('未获取到媒体数据'); return null; }
  const rec = {
    id: uid('ev'), type, blob, mime: blob.type, name: title || (type === 'image' ? 'capture' : 'clip'),
    createdAt: Date.now(), title, ...snapshot(),
  };
  state.media.unshift(rec);
  await store.putMedia(rec);
  renderFilmstrip();
  renderMediaGrid();
  return rec;
}

function drawWatermark(ctx, w, h) {
  const s = snapshot();
  const text = `FIBA 2026 · Q${s.quarter} ${s.gameClock} · ${s.teamA} ${s.scoreA}:${s.scoreB} ${s.teamB} · ${fmtTime(Date.now())}`;
  ctx.save();
  const size = Math.max(14, Math.round(w * 0.017));
  ctx.font = `600 ${size}px system-ui, sans-serif`;
  const tw = ctx.measureText(text).width;
  ctx.fillStyle = 'rgba(0,0,0,0.62)';
  ctx.fillRect(12, h - size - 24, tw + 20, size + 14);
  ctx.fillStyle = '#ffd2ae';
  ctx.fillText(text, 22, h - 18);
  ctx.restore();
}

/* ---------------- 摄像头操作 ---------------- */
cam.onStatus = info => {
  if (info.active !== undefined) $('#camEmpty').hidden = info.active;
  if (info.recording !== undefined) {
    $('#btnRecord').classList.toggle('rec-on', !!info.recording);
    $('#btnRecord').textContent = info.recording ? '⏹' : '⏺';
    $('#hudRec').hidden = !info.recording;
    if (!info.recording) $('#hudRecTime').textContent = '00:00';
  }
  if (info.torch !== undefined) $('#btnTorch').classList.toggle('on', !!info.torch);
  renderHud();
};
cam.onRecTick = sec => { $('#hudRecTime').textContent = fmtClock(sec); };

async function startCamera() {
  try {
    await cam.start();
    toast('摄像头已开启');
  } catch (e) {
    toast('无法开启摄像头：' + (e.message || '请检查权限或 HTTPS'));
    $('#camEmpty').hidden = false;
  }
}

$('#btnStartCam').addEventListener('click', startCamera);
$('#btnSwitchCam').addEventListener('click', async () => {
  cam.facing = cam.facing === 'environment' ? 'user' : 'environment';
  if (cam.stream) await startCamera();
  else toast('已切换目标镜头，开启摄像头后生效');
});
$('#btnTorch').addEventListener('click', async () => {
  try {
    const on = await cam.toggleTorch();
    if (!on) toast('当前设备不支持手电筒控制');
  } catch { toast('手电筒切换失败'); }
});
$('#btnCapture').addEventListener('click', async () => {
  const blob = await new Promise(resolve => {
    const w = cam.video.videoWidth || 1280, h = cam.video.videoHeight || 720;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    if (cam.stream && cam.video.readyState >= 2) ctx.drawImage(cam.video, 0, 0, w, h);
    else { ctx.fillStyle = '#0d1422'; ctx.fillRect(0, 0, w, h); }
    cam.drawOverlay(ctx, w, h);
    drawWatermark(ctx, w, h);
    c.toBlob(resolve, 'image/jpeg', 0.92);
  });
  const rec = await saveMedia(blob, 'image', '现场抓拍');
  if (rec) { tone(980, 0.07); vibrate(20); toast('已抓拍并保存，可点击缩略图标注'); }
});
$('#btnRecord').addEventListener('click', async () => {
  if (cam.recorder && cam.recorder.state !== 'inactive') {
    const blob = await cam.stopRecording();
    const rec = await saveMedia(blob, 'video', '现场回放片段');
    if (rec) toast('录像已保存，可在回放页慢放核查');
  } else {
    if (!cam.stream) return toast('请先开启摄像头，或导入视频文件');
    try { cam.startRecording(); toast('开始录制回放片段'); }
    catch (e) { toast('录制失败：' + e.message); }
  }
});

function triggerImport() { $('#fileImport').click(); }
$('#btnImportMedia').addEventListener('click', triggerImport);
$('#btnImportMediaEmpty').addEventListener('click', triggerImport);
$('#fileImport').addEventListener('change', async e => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  if (file.size > 150 * 1024 * 1024) return toast('文件超过 150MB，请裁剪后再导入');
  const type = file.type.startsWith('video') ? 'video' : file.type.startsWith('image') ? 'image' : null;
  if (!type) return toast('请选择图片或视频文件');
  const rec = await saveMedia(file, type, file.name.replace(/\.[^.]+$/, '').slice(0, 40));
  if (rec) {
    if (type === 'image') {
      const img = new Image(); img.onload = () => {
        const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
        const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0); drawWatermark(ctx, c.width, c.height);
        c.toBlob(async b => { replaceMediaBlob(rec, b); await store.putMedia(rec); renderFilmstrip(); renderMediaGrid(); }, 'image/jpeg', 0.92);
      };
      img.src = mediaUrl(rec.id, file);
    }
    toast('已导入取证素材');
  }
});

$$('#guideRow .chip').forEach(btn => btn.addEventListener('click', () => {
  $$('#guideRow .chip').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  cam.setGuide(btn.dataset.guide);
}));
$('#calScale').addEventListener('input', e => cam.setCalibration({ scale: +e.target.value }));
$('#calX').addEventListener('input', e => cam.setCalibration({ offsetX: +e.target.value }));
$('#calY').addEventListener('input', e => cam.setCalibration({ offsetY: +e.target.value }));

/* ---------------- 决策树 ---------------- */
function renderDecisionCats() {
  $('#decisionCats').innerHTML = DECISION_CATEGORIES.map(c =>
    `<button class="chip ${state.decisionCat === c.id ? 'active' : ''}" data-dcat="${c.id}">${c.label}</button>`).join('');
}
function renderDecisionList() {
  const q = state.decisionQuery.trim().toLowerCase();
  const list = DECISIONS.filter(d => {
    if (state.decisionCat !== 'all' && d.category !== state.decisionCat) return false;
    if (!q) return true;
    return (d.title + d.article + d.badge + d.hint + Object.values(d.outcomes).map(o => o.verdict).join(' ')).toLowerCase().includes(q);
  });
  $('#decisionList').innerHTML = list.length ? list.map(d => `
    <div class="decision-card" data-decision="${d.id}">
      <div class="decision-top">
        <span class="decision-title">${escapeHtml(d.title)}</span>
        <span class="badge article">${escapeHtml(d.article)}</span>
        ${d.changed ? '<span class="badge new">2026</span>' : ''}
      </div>
      <div class="decision-hint">${escapeHtml(d.hint)}${d.badge ? ' · ' + escapeHtml(d.badge) : ''}</div>
    </div>`).join('') : '<div class="empty">没有匹配的判罚情形</div>';
}
$('#decisionCats').addEventListener('click', e => {
  const b = e.target.closest('[data-dcat]');
  if (b) { state.decisionCat = b.dataset.dcat; renderDecisionCats(); renderDecisionList(); }
});
$('#decisionSearch').addEventListener('input', debounce(e => { state.decisionQuery = e.target.value; renderDecisionList(); }, 120));
$('#decisionList').addEventListener('click', e => {
  const c = e.target.closest('[data-decision]');
  if (c) openDecision(c.dataset.decision);
});

function openDecision(id) {
  const d = DECISIONS.find(x => x.id === id);
  if (!d) return;
  state.activeDecision = d;
  state.decisionStep = d.start;
  state.decisionPath = [];
  renderDecisionStep();
  openModal();
}

function renderDecisionStep() {
  const d = state.activeDecision;
  if (!d) return;
  const step = d.steps[state.decisionStep];
  if (!step) return showOutcome();
  const pct = Math.min(100, 20 + state.decisionPath.length * 25);
  $('#modalSheet').innerHTML = `
    <div class="modal-head">
      <h3>${escapeHtml(d.title)} <span class="badge article">${escapeHtml(d.article)}</span></h3>
      <button class="modal-close" data-close>×</button>
    </div>
    <div class="step-progress"><i style="width:${pct}%"></i></div>
    <div class="mini-label">第 ${state.decisionPath.length + 1} 步 · 依据 FIBA 2026 v1.1</div>
    <div class="step-q">${escapeHtml(step.q)}</div>
    <div>${step.options.map((o, i) => `
      <button class="option-btn" data-opt="${i}"><span>${escapeHtml(o.label)}</span><span class="arrow">›</span></button>`).join('')}
    </div>
    <div class="modal-actions">
      ${state.decisionPath.length ? '<button class="btn ghost" data-back>← 上一步</button>' : ''}
      <button class="btn ghost" data-close>关闭</button>
    </div>`;
}

function showOutcome() {
  const d = state.activeDecision;
  const key = state.decisionStep;
  const o = d.outcomes[key];
  if (!o) return;
  $('#modalSheet').innerHTML = `
    <div class="modal-head">
      <h3>判罚结论 <span class="badge article">${escapeHtml(d.title)}</span></h3>
      <button class="modal-close" data-close>×</button>
    </div>
    <div class="outcome verdict-${o.severity || 'info'}">
      <span class="badge ${d.changed ? 'new' : ''}">${escapeHtml(o.article)}</span>
      <h3>${escapeHtml(o.verdict)}</h3>
      <div class="outcome-row"><b>罚则</b><span>${escapeHtml(o.penalty)}</span></div>
      <div class="outcome-row"><b>进攻钟</b><span>${escapeHtml(o.shotClock || '按规则处理')}</span></div>
      ${o.note ? `<div class="outcome-note">${escapeHtml(o.note)}</div>` : ''}
    </div>
    <div class="modal-actions">
      <button class="btn primary" data-log-outcome>记录到日志</button>
      <button class="btn ghost" data-back>← 重新选择</button>
      <button class="btn ghost" data-close>关闭</button>
    </div>`;
}

$('#modalSheet').addEventListener('click', async e => {
  const opt = e.target.closest('[data-opt]');
  if (opt && state.activeDecision) {
    const d = state.activeDecision;
    const step = d.steps[state.decisionStep];
    const chosen = step.options[+opt.dataset.opt];
    state.decisionPath.push({ step: state.decisionStep, label: chosen.label });
    state.decisionStep = chosen.to.startsWith('@') ? chosen.to.slice(1) : chosen.to;
    renderDecisionStep();
    return;
  }
  if (e.target.closest('[data-back]')) {
    const last = state.decisionPath.pop();
    if (last) { state.decisionStep = last.step; renderDecisionStep(); }
    return;
  }
  if (e.target.closest('[data-log-outcome]')) {
    const d = state.activeDecision;
    const o = d.outcomes[state.decisionStep];
    const pathText = state.decisionPath.map(p => p.label).join(' → ');
    await addEvent({ title: o.verdict, article: o.article, detail: `${d.title}：${pathText}`, type: o.severity });
    toast('已记录到比赛事件日志');
    closeModal();
    return;
  }
  if (e.target.closest('[data-close]')) closeModal();
});

/* ---------------- 规则速查 ---------------- */
function renderRuleCats() {
  $('#ruleCats').innerHTML = RULE_CATEGORIES.map(c =>
    `<button class="chip ${state.ruleCat === c.id ? 'active' : ''}" data-rcat="${c.id}">${c.label}</button>`).join('');
}
function ruleCardHtml(r) {
  return `
    <div class="rule-card">
      <div class="rule-title">
        <span class="badge article">${escapeHtml(r.article)}</span>
        <span>${escapeHtml(r.title)}</span>
        ${r.changed ? '<span class="badge new">2026 变化</span>' : ''}
      </div>
      <p class="rule-summary">${escapeHtml(r.summary)}</p>
      <ul class="rule-points">${r.keyPoints.map(p => `<li>${escapeHtml(p)}</li>`).join('')}</ul>
    </div>`;
}
function renderRuleList() {
  const q = state.ruleQuery.trim().toLowerCase();
  const list = RULES.filter(r => {
    if (state.ruleCat === 'change2026' && !r.changed) return false;
    if (!['all', 'change2026'].includes(state.ruleCat) && r.category !== state.ruleCat) return false;
    if (!q) return true;
    return (r.article + r.title + r.summary + r.keyPoints.join(' ')).toLowerCase().includes(q);
  });
  $('#ruleList').innerHTML = list.length ? list.map(ruleCardHtml).join('') : '<div class="empty">没有匹配的条款</div>';
}
$('#changesBanner').innerHTML = `
  <h3>⚡ FIBA 2026 核心变化（2026-10-01 生效）</h3>
  ${CHANGES_2026.map(c => `<div class="change-item"><b>[${escapeHtml(c.tag)}] ${escapeHtml(c.title)}</b><p>${escapeHtml(c.detail)} <span style="color:var(--accent-2)">${escapeHtml(c.ref)}</span></p></div>`).join('')}`;
$('#ruleCats').addEventListener('click', e => {
  const b = e.target.closest('[data-rcat]');
  if (b) { state.ruleCat = b.dataset.rcat; renderRuleCats(); renderRuleList(); }
});

/* ---------------- 全应用搜索栏与首页栏目 ---------------- */
const APP_SEARCH_ITEMS = [
  { icon: '📖', title: '规则详解', desc: '28 条 FIBA 2026 条款、分类与官方文件', kw: '规则 详解 速查 条款 fiba 2026 官方文件 判罚依据', view: 'home', channel: 'rules-detail' },
  { icon: '⚡', title: 'FIBA 2026 核心变化', desc: 'DI/FL、C1/C2 分级、投篮动作与回放范围更新', kw: '新闻 资讯 公告 更新 核心变化 2026 新规', view: 'home', channel: 'rules-detail', anchor: '#changesBanner' },
  { icon: '📋', title: '判罚日志', desc: '比赛事件与判罚记录、报告导出', kw: '判罚日志 事件日志 判罚记录 比赛事件 记录 报告 导出', view: 'home', channel: 'log', anchor: '#eventList' },
  { icon: '🎞️', title: '取证回放', desc: 'IRS 核查 · 抓拍录像慢放标注 · 媒体库', kw: '取证 回放 慢放 标注 媒体库 抓拍 录像 irs', view: 'home', channel: 'replay' },
  { icon: '📊', title: '比赛控制台', desc: '记分、节次、球队名称与重置', kw: '赛况 比赛 记分 比分 得分 加分 球队 重置', view: 'game' },
  { icon: '⏱️', title: '比赛计时钟', desc: '单节 10:00，开始 / 暂停 / 复位', kw: '比赛钟 比赛计时 10:00 节次 q1 q2 q3 q4 加时', view: 'game', anchor: '#gameClock' },
  { icon: '⏱️', title: '24 / 14 秒进攻计时钟', desc: 'Art. 29 进攻计时，顶栏同步显示', kw: '24秒 14秒 进攻钟 进攻计时 进攻时间 shot clock', view: 'game', anchor: '#shotClock' },
  { icon: '⏲️', title: '8 / 5 / 3 秒辅助计时', desc: '过中线、紧逼/罚球、限制区', kw: '8秒 5秒 3秒 辅助计时 过中线 紧逼 罚球 限制区', view: 'game', anchor: '#helper8' },
  { icon: '📋', title: '全队犯规与罚球状态', desc: '单节第 5 次起 2 罚、暂停次数', kw: '全队犯规 罚球状态 bonus 暂停 第5次', view: 'game', anchor: '#teamFoulsA' },
  { icon: '👤', title: '队员犯规登记', desc: '5 犯 / 2×C1 / 2×FL / C1+FL 驱逐预警', kw: '队员犯规 登记 驱逐 5犯 c1 c2 di fl gd', view: 'game', anchor: '#pfList' },
  { icon: '📷', title: '摄像头取证与参考线', desc: '取景、前后摄、手电筒、参考线、抓拍录像', kw: '镜头 摄像头 取景 抓拍 录像 参考线 三分线 限制区 中线 全场 手电筒 前后摄 导入', view: 'decisions', anchor: '#cameraFrame' },
  { icon: '⚖️', title: '判罚决策助手', desc: '按现场观察逐步选择，输出条款与罚则', kw: '判罚 决策树 情形 违例 犯规 决策助手', view: 'decisions', anchor: '#decisionList' },
  { icon: '📑', title: 'IRS 即时回放核查清单', desc: 'Appendix F.3 / F.4 可回放情形与教练挑战', kw: 'irs 即时回放 核查清单 教练挑战 appendix f 干扰球', view: 'home', channel: 'replay', anchor: '#channel-replay .irs-card' },
  { icon: '🛍️', title: '商城', desc: 'FIBA 认可执裁装备与资料（筹备中）', kw: '商城 商品 装备 哨子 篮球 购物 器材', view: 'shop' },
  { icon: '🔑', title: '登录 / 注册账号', desc: '手机号验证码、密码、微信号登录注册与随机账号', kw: '登录 注册 账号 手机号 验证码 密码 微信号 头像 昵称 用户 个人资料', view: 'me' },
  { icon: '⚙️', title: '我的 · 个人中心与设置', desc: '个人资料、设置、视觉 API 与本地存储说明', kw: '我的 个人中心 设置 视觉 api 本地存储 隐私', view: 'me' },
];

function switchHomeChannel(channel) {
  state.homeChannel = channel;
  $$('#homeTabs .home-tab').forEach(t => {
    const on = t.dataset.channel === channel;
    t.classList.toggle('active', on);
    t.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  $$('.channel-pane').forEach(p => p.classList.toggle('active', p.id === 'channel-' + channel));
  if (channel === 'log' || channel === 'replay') renderReplay();
}

function renderHomeSearch() {
  const q = state.homeQuery.trim().toLowerCase();
  const results = $('#homeSearchResults');
  const channels = $('#homeChannels');
  $('#homeSearchClear').hidden = !q;
  if (!q) {
    results.hidden = true;
    channels.hidden = false;
    return;
  }
  results.hidden = false;
  channels.hidden = true;
  const rules = RULES.filter(r =>
    (r.article + r.title + r.summary + r.keyPoints.join(' ')).toLowerCase().includes(q));
  const decisions = DECISIONS.filter(d =>
    (d.title + d.article + d.badge + d.hint + Object.values(d.outcomes).map(o => o.verdict).join(' ')).toLowerCase().includes(q));
  const features = APP_SEARCH_ITEMS.filter(f =>
    (f.title + ' ' + f.desc + ' ' + f.kw).toLowerCase().includes(q));
  $('#homeSearchCount').textContent = `${rules.length} 条规则 · ${decisions.length} 个判罚情形 · ${features.length} 个功能入口`;
  $('#sgRules').hidden = !rules.length;
  $('#sgDecisions').hidden = !decisions.length;
  $('#sgFeatures').hidden = !features.length;
  $('#searchEmpty').hidden = !!(rules.length || decisions.length || features.length);
  $('#searchRuleList').innerHTML = rules.map(ruleCardHtml).join('');
  $('#searchDecisionList').innerHTML = decisions.map(d => `
    <div class="decision-card" data-decision="${d.id}">
      <div class="decision-top">
        <span class="decision-title">${escapeHtml(d.title)}</span>
        <span class="badge article">${escapeHtml(d.article)}</span>
        ${d.changed ? '<span class="badge new">2026</span>' : ''}
      </div>
      <div class="decision-hint">${escapeHtml(d.hint)}${d.badge ? ' · ' + escapeHtml(d.badge) : ''}</div>
    </div>`).join('');
  $('#searchFeatureList').innerHTML = features.map(f => `
    <button class="feature-item" data-feature="${APP_SEARCH_ITEMS.indexOf(f)}">
      <span class="feature-icon">${f.icon}</span>
      <span class="feature-text"><b>${escapeHtml(f.title)}</b><small>${escapeHtml(f.desc)}</small></span>
      <span class="feature-arrow">›</span>
    </button>`).join('');
}
function clearHomeSearch() {
  state.homeQuery = '';
  $('#homeSearch').value = '';
  renderHomeSearch();
}
$('#homeSearch').addEventListener('input', debounce(e => { state.homeQuery = e.target.value; renderHomeSearch(); }, 120));
$('#homeSearchClear').addEventListener('click', () => { clearHomeSearch(); $('#homeSearch').focus(); });
$('#btnHomeSearchClose').addEventListener('click', clearHomeSearch);
$('#searchDecisionList').addEventListener('click', e => {
  const c = e.target.closest('[data-decision]');
  if (c) openDecision(c.dataset.decision);
});
$('#searchFeatureList').addEventListener('click', e => {
  const b = e.target.closest('[data-feature]');
  if (!b) return;
  const f = APP_SEARCH_ITEMS[+b.dataset.feature];
  if (!f) return;
  clearHomeSearch();
  if (f.channel) switchHomeChannel(f.channel);
  switchView(f.view);
  if (f.anchor) setTimeout(() => $(f.anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
});
$('#homeTabs').addEventListener('click', e => {
  const b = e.target.closest('[data-channel]');
  if (b) {
    switchHomeChannel(b.dataset.channel);
    if (state.homeQuery) clearHomeSearch();
  }
});
$('#homeChannels').addEventListener('click', e => {
  const c = e.target.closest('[data-go-channel]');
  if (c) { switchHomeChannel(c.dataset.goChannel); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  const b = e.target.closest('[data-jump]');
  if (b) switchView(b.dataset.jump);
});
$('#linkOfficialPdf').href = RULE_META.officialPdf;
$('#linkInterpPdf').href = RULE_META.interpretationsPdf;
$('#linkChanges').href = RULE_META.changesPage;

/* ---------------- 赛况交互 ---------------- */
$$('.score-btns button').forEach(b => b.addEventListener('click', () => {
  const k = b.dataset.team === 'A' ? 'scoreA' : 'scoreB';
  state.game[k] = Math.max(0, state.game[k] + +b.dataset.pts);
  saveGame(); renderGame(); renderHud();
}));
$('#teamAName').addEventListener('input', e => { state.game.teamA = e.target.value; saveGame(); renderPlayerFouls(); });
$('#teamBName').addEventListener('input', e => { state.game.teamB = e.target.value; saveGame(); renderPlayerFouls(); });
$('#quarterRow').addEventListener('click', e => {
  const b = e.target.closest('[data-q]');
  if (!b) return;
  state.game.quarter = +b.dataset.q;
  state.game.gameClock = 600; state.game.gameRunning = false;
  state.game.shotClock = 24; state.game.shotRunning = false;
  state.game.foulsA = 0; state.game.foulsB = 0; // 全队犯规每节归零（Art. 42）
  saveGame(); renderGame(); renderHud();
  toast(`已切换至 ${quarterName(state.game.quarter)}，全队犯规归零`);
});
$('#btnGameToggle').addEventListener('click', () => {
  state.game.gameRunning = !state.game.gameRunning; state.lastTick = Date.now();
  saveGame(); renderGame();
});
$('#btnGameReset').addEventListener('click', () => {
  state.game.gameClock = 600; state.game.gameRunning = false;
  state.game.shotClock = 24; state.game.shotRunning = false;
  saveGame(); renderGame(); renderHud();
});
$('#btnShotToggle').addEventListener('click', () => {
  state.game.shotRunning = !state.game.shotRunning; state.lastTick = Date.now();
  saveGame(); renderGame();
});
$$('[data-shot]').forEach(b => b.addEventListener('click', () => {
  state.game.shotClock = +b.dataset.shot;
  state.game.shotRunning = false;
  saveGame(); renderGame(); renderHud();
  toast(`进攻钟设为 ${b.dataset.shot} 秒`);
}));
$$('.helper-btn').forEach(b => b.addEventListener('click', () => {
  const sec = +b.dataset.sec;
  const h = state.helpers[sec];
  if (h.running) { h.running = false; }
  else { h.left = sec; h.running = true; }
  renderGame();
}));
$$('[data-foul-team]').forEach(b => b.addEventListener('click', () => {
  const k = b.dataset.foulTeam === 'A' ? 'foulsA' : 'foulsB';
  state.game[k] = Math.max(0, Math.min(99, state.game[k] + +b.dataset.foulDelta));
  saveGame(); renderGame();
}));
$$('[data-to]').forEach(b => b.addEventListener('click', () => {
  const k = b.dataset.to === 'A' ? 'toA' : 'toB';
  state.game[k] = Math.max(0, state.game[k] + +b.dataset.delta);
  saveGame(); renderGame();
}));
$('#btnAddPlayerFoul').addEventListener('click', async () => {
  const team = $('#pfTeam').value;
  const number = Math.max(1, Math.min(99, +$('#pfNumber').value || 0));
  const type = $('#pfType').value;
  if (!number) return toast('请输入队员号码');
  state.game.playerFouls.push({ id: uid('pf'), team, number, type, ts: Date.now() });
  saveGame(); renderPlayerFouls();
  const list = state.game.playerFouls.filter(f => f.team === team && f.number === number);
  const total = list.length;
  const c1 = list.filter(f => f.type === 'C1').length;
  const fl = list.filter(f => f.type === 'FL').length;
  const gd = list.filter(f => f.type === 'GD').length;
  const eject = total >= 5 || c1 >= 2 || fl >= 2 || (c1 && fl) || gd;
  const teamName = team === 'A' ? state.game.teamA : state.game.teamB;
  const label = { P: '侵人犯规', C1: '1 类技术犯规', C2: '2 类技术犯规', DI: '阻断犯规 DI', FL: '恶意犯规 FL', GD: '取消比赛资格' }[type];
  await addEvent({
    title: `${teamName} #${number} ${label}`,
    article: { P: 'Art. 34', C1: 'Art. 36.2', C2: 'Art. 36.3', DI: 'Art. 37', FL: 'Art. 38', GD: 'Art. 39' }[type],
    detail: eject ? '⚠ 触发取消比赛资格' : `个人累计 ${total} 犯`,
    type: eject ? 'eject' : 'personal',
  });
  if (eject) { tone(300, 0.4); toast(`⚠ ${teamName} #${number} 已触发取消比赛资格`); }
  else toast(`已登记 ${teamName} #${number} ${label}`);
});
$('#btnResetGame').addEventListener('click', () => {
  if (!confirm('重置比分、计时与犯规记录？取证媒体和事件日志会保留。')) return;
  state.game = { ...DEFAULT_GAME };
  saveGame(); renderGame(); renderHud(); toast('比赛控制台已重置');
});

/* ---------------- 回放与媒体详情 ---------------- */
$('#btnGoReplay').addEventListener('click', () => openHomeChannel('replay'));
$('#mediaFilter').addEventListener('click', e => {
  const b = e.target.closest('[data-filter]');
  if (b) {
    state.mediaFilter = b.dataset.filter;
    $$('#mediaFilter .chip').forEach(c => c.classList.toggle('active', c === b));
    renderMediaGrid();
  }
});
$('#filmstrip').addEventListener('click', e => {
  const item = e.target.closest('[data-media]');
  if (item) openMediaModal(item.dataset.media);
});
$('#mediaGrid').addEventListener('click', e => {
  const item = e.target.closest('[data-media]');
  if (item) openMediaModal(item.dataset.media);
});
$('#eventList').addEventListener('click', e => {
  const b = e.target.closest('[data-open-media]');
  if (b) openMediaModal(b.dataset.openMedia);
});

function openModal() { $('#modal').hidden = false; }
function closeModal() { $('#modal').hidden = true; $('#modalSheet').innerHTML = ''; }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });

async function openMediaModal(id) {
  const m = state.media.find(x => x.id === id);
  if (!m) return toast('媒体已不存在');
  activeMediaId = id;
  openModal();
  const src = mediaUrl(m.id, m.blob);
  if (m.type === 'image') {
    $('#modalSheet').innerHTML = `
      <div class="modal-head"><h3>抓拍标注 · Q${m.quarter} ${m.gameClock}</h3><button class="modal-close" data-close>×</button></div>
      <div class="annotate-tools">
        <button data-tool="circle" class="active">⭕ 圈注</button>
        <button data-tool="arrow">➡ 箭头</button>
        <button data-tool="pen">✏️ 画笔</button>
        <button data-undo>↩ 撤销</button>
        <button data-clear>🗑 清空</button>
      </div>
      <canvas id="annotateCanvas"></canvas>
      <div class="field" style="margin-top:10px"><label>判罚标签 / 备注</label><input id="mediaLabel" value="${escapeHtml(m.title || '')}" placeholder="如：走步违例 Art. 25" /></div>
      <div class="modal-actions">
        <button class="btn primary" data-save-annot>保存标注</button>
        <button class="btn ghost" data-download-media>下载图片</button>
        <button class="btn ghost" data-vision>视觉辅助分析</button>
        <button class="btn danger" data-delete-media>删除</button>
      </div>
      <p class="disclaimer-sm">视觉辅助分析为可选扩展接口，需在设置中配置多模态视觉 API；结果仅供参考，不构成自动判罚。</p>`;
    const img = new Image();
    img.onload = () => { window._annotator = new Annotator($('#annotateCanvas'), img); };
    img.src = src;
  } else {
    $('#modalSheet').innerHTML = `
      <div class="modal-head"><h3>回放核查 · Q${m.quarter} ${m.gameClock}</h3><button class="modal-close" data-close>×</button></div>
      <video class="media-viewer-video" id="replayVideo" src="${src}" controls playsinline></video>
      <div class="speed-row">
        <span class="mini-label">慢放倍速</span>
        <button class="active" data-rate="1">1×</button>
        <button data-rate="0.5">0.5×</button>
        <button data-rate="0.25">0.25×</button>
        <button data-rate="0.1">0.1×</button>
      </div>
      <div class="field"><label>判罚标签 / 备注</label><input id="mediaLabel" value="${escapeHtml(m.title || '')}" placeholder="如：末节 2 分钟发球犯规" /></div>
      <div class="modal-actions">
        <button class="btn primary" data-save-label>保存标签</button>
        <button class="btn ghost" data-log-media>记为判罚事件</button>
        <button class="btn ghost" data-download-media>下载视频</button>
        <button class="btn danger" data-delete-media>删除</button>
      </div>`;
  }
}

$('#modalSheet').addEventListener('click', async e => {
  if (e.target.closest('[data-close]')) return closeModal();
  const tool = e.target.closest('[data-tool]');
  if (tool) {
    $$('#modalSheet [data-tool]').forEach(b => b.classList.toggle('active', b === tool));
    window._annotator?.setTool(tool.dataset.tool);
    return;
  }
  if (e.target.closest('[data-undo]')) return window._annotator?.undo();
  if (e.target.closest('[data-clear]')) return window._annotator?.clear();
  const rate = e.target.closest('[data-rate]');
  if (rate) {
    const v = $('#replayVideo'); if (!v) return;
    v.playbackRate = +rate.dataset.rate;
    $$('#modalSheet [data-rate]').forEach(b => b.classList.toggle('active', b === rate));
    return;
  }
  const m = state.media.find(x => x.id === activeMediaId);
  if (!m) return;

  if (e.target.closest('[data-save-annot]')) {
    const blob = await window._annotator?.toBlob();
    if (blob) { replaceMediaBlob(m, blob); await store.putMedia(m); toast('标注已保存'); closeModal(); renderFilmstrip(); renderMediaGrid(); }
  } else if (e.target.closest('[data-save-label]')) {
    m.title = $('#mediaLabel')?.value.trim() || m.title;
    await store.putMedia(m); renderMediaGrid(); toast('标签已保存'); closeModal();
  } else if (e.target.closest('[data-log-media]')) {
    const title = $('#mediaLabel')?.value.trim() || '现场回放判罚';
    await addEvent({ title, detail: '关联取证片段', mediaId: m.id });
    toast('已加入判罚日志'); closeModal();
  } else if (e.target.closest('[data-download-media]')) {
    const ext = m.type === 'image' ? 'jpg' : (m.mime.includes('mp4') ? 'mp4' : 'webm');
    downloadBlob(m.blob, `fiba2026-Q${m.quarter}-${Date.now()}.${ext}`);
  } else if (e.target.closest('[data-delete-media]')) {
    if (!confirm('删除这条取证素材？')) return;
    await store.deleteMedia(m.id);
    if (urlCache.has(m.id)) { URL.revokeObjectURL(urlCache.get(m.id)); urlCache.delete(m.id); }
    state.media = state.media.filter(x => x.id !== m.id);
    closeModal(); renderFilmstrip(); renderMediaGrid(); toast('已删除');
  } else if (e.target.closest('[data-vision]')) {
    await runVisionAnalysis(m);
  }
});

/* ---------------- 可选视觉分析接口 ---------------- */
async function runVisionAnalysis(m) {
  if (!state.settings.visionUrl) {
    toast('请先在设置中配置多模态视觉 API 地址');
    openSettingsModal();
    return;
  }
  const box = document.createElement('div');
  box.className = 'vision-box';
  box.textContent = '正在发送画面分析请求…';
  $('#modalSheet').appendChild(box);
  try {
    const dataUrl = await blobToDataUrl(m.blob);
    const prompt = `你是篮球裁判辅助分析助手。依据 FIBA Official Basketball Rules 2026 v1.1，观察这张现场画面，只描述可见事实（如脚步、持球、球与界线的位置、篮圈高度关系），并列出可能相关的 FIBA 条款号；明确说明无法确认的部分。不要断言最终判罚。`;
    const body = {
      model: state.settings.visionModel || 'gpt-4o-mini',
      messages: [{ role: 'user', content: [
        { type: 'text', text: prompt },
        { type: 'image_url', image_url: { url: dataUrl } },
      ] }],
    };
    const headers = { 'Content-Type': 'application/json' };
    if (state.settings.visionKey) headers.Authorization = 'Bearer ' + state.settings.visionKey;
    const res = await fetch(state.settings.visionUrl, { method: 'POST', headers, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    const text = json?.choices?.[0]?.message?.content || json?.output_text || JSON.stringify(json, null, 2);
    box.textContent = '【视觉辅助分析 · 仅供参考】\n' + text;
  } catch (err) {
    box.textContent = '分析请求失败：' + (err.message || '网络或接口不可用');
  }
}

/* ---------------- 登录与注册（本地账号） ---------------- */
const DEFAULT_AVATARS = ['🏀', '🧑‍⚖️', '👨‍⚖️', '👩‍⚖️', '🏆', '📋', '🛡️', '⭐'];
const AUTH_MODES = [
  { id: 'otp', label: '手机号+验证码' },
  { id: 'password', label: '手机号+密码' },
  { id: 'wechat', label: '微信号' },
];
let otpTimer = null;
let otpLeft = 0;

function avatarHtml(user, large = false) {
  const cls = `user-avatar${large ? ' large' : ''}${user?.avatarData ? '' : ' emoji'}`;
  return user?.avatarData
    ? `<span class="${cls}"><img src="${user.avatarData}" alt="头像"></span>`
    : `<span class="${cls}">${escapeHtml(user?.avatar || '🏀')}</span>`;
}

function renderAuth() {
  const u = state.user;
  $('#btnLogin').hidden = !!u;
  $('#btnUser').hidden = !u;
  if (u) {
    $('#userAvatar').className = `user-avatar${u.avatarData ? '' : ' emoji'}`;
    $('#userAvatar').innerHTML = u.avatarData ? `<img src="${u.avatarData}" alt="头像">` : escapeHtml(u.avatar || '🏀');
    $('#userName').textContent = u.name;
  } else {
    $('#userName').textContent = '';
    $('#userAvatar').textContent = '';
  }
  renderMeView();
}

function renderMeView() {
  const box = $('#meContent');
  const u = state.user;
  if (u) {
    const bind = u.phone ? `手机 ${auth.maskPhone(u.phone)}` : u.wechatId ? `微信 ${escapeHtml(u.wechatId)}` : '本地账号';
    box.innerHTML = `
      <div class="card me-card">
        ${avatarHtml(u, true)}
        <div class="me-card-body">
          <b>${escapeHtml(u.name)}</b>
          <small>${bind}</small>
          ${u.account ? `<div class="account-line">账号：${escapeHtml(u.account)} <button class="link-btn" data-copy-account="${escapeHtml(u.account)}">复制</button></div>` : ''}
        </div>
      </div>
      <div class="me-actions">
        <button class="btn ghost" data-edit-profile>编辑资料</button>
        <button class="btn ghost" data-open-settings>设置与说明</button>
        <button class="btn danger" data-logout>退出登录</button>
      </div>`;
  } else {
    box.innerHTML = `
      <div class="card placeholder-card">
        <div class="placeholder-icon">👤</div>
        <b>尚未登录</b>
        <p>点击右上角「登录」可使用手机号验证码、密码或微信号登录，也可注册新账号。</p>
      </div>
      <div class="me-actions">
        <button class="btn primary" data-open-login>登录 / 注册</button>
        <button class="btn ghost" data-open-settings>设置与说明</button>
      </div>`;
  }
}

function syncAuthDraft() {
  const d = state.authDraft;
  const val = id => $(`#authForm #${id}`)?.value;
  if (val('authPhone') !== undefined) d.phone = val('authPhone');
  if (val('authWechat') !== undefined) d.wechatId = val('authWechat');
  if (val('authPassword') !== undefined) d.password = val('authPassword');
  if (val('authCode') !== undefined) d.code = val('authCode');
  if (val('authName') !== undefined) d.name = val('authName');
  const av = $('#authForm .avatar-option.active')?.dataset.avatar;
  if (av) d.avatar = av;
}

function startOtpCooldown(reset = true) {
  if (reset) otpLeft = 60;
  clearInterval(otpTimer);
  const update = () => {
    const btn = $('#btnSendOtp');
    if (!btn) { clearInterval(otpTimer); return; }
    btn.textContent = otpLeft > 0 ? `${otpLeft}s 后重发` : '获取验证码';
    btn.disabled = otpLeft > 0;
    if (otpLeft <= 0) clearInterval(otpTimer);
  };
  update();
  if (otpLeft > 0) otpTimer = setInterval(() => { otpLeft--; update(); }, 1000);
}

function openAuthModal(tab = 'login') {
  openModal();
  state.authTab = tab;
  const d = state.authDraft;
  const isReg = tab === 'register';
  const mode = state.authMode;
  const phoneField = `
    <div class="field"><label>手机号</label>
      <input id="authPhone" type="tel" inputmode="numeric" maxlength="11" value="${escapeHtml(d.phone)}" placeholder="请输入 11 位手机号">
    </div>`;
  const otpFields = `
    ${phoneField}
    <div class="field"><label>验证码</label>
      <div class="otp-row">
        <input id="authCode" type="text" inputmode="numeric" maxlength="6" value="${escapeHtml(d.code)}" placeholder="6 位验证码">
        <button type="button" class="btn ghost tiny" id="btnSendOtp">获取验证码</button>
      </div>
      ${state.pendingOtp ? `<div class="otp-hint">本地演示验证码：${state.pendingOtp.code}（5 分钟内有效，未真实发送短信）</div>` : ''}
    </div>`;
  const passwordFields = `
    ${phoneField}
    <div class="field"><label>${isReg ? '设置登录密码（至少 6 位）' : '登录密码'}</label>
      <input id="authPassword" type="password" value="${escapeHtml(d.password)}" placeholder="${isReg ? '至少 6 位' : '请输入密码'}">
    </div>`;
  const wechatFields = `
    <div class="field"><label>微信号</label>
      <input id="authWechat" value="${escapeHtml(d.wechatId)}" placeholder="6–20 位，字母开头">
    </div>`;
  const fields = mode === 'otp' ? otpFields : mode === 'password' ? passwordFields : wechatFields;
  const profileFields = isReg ? `
    <div class="field"><label>选择头像</label>
      <div class="avatar-picker" id="avatarPicker">
        ${DEFAULT_AVATARS.map(a => `<button type="button" class="avatar-option${d.avatar === a && !state.pendingAvatar ? ' active' : ''}" data-avatar="${a}">${a}</button>`).join('')}
        <button type="button" class="avatar-option upload" data-avatar-upload title="上传图片">＋</button>
      </div>
      <input type="file" id="avatarFile" accept="image/*" hidden>
    </div>
    <div class="field"><label>昵称</label>
      <input id="authName" maxlength="12" value="${escapeHtml(d.name || state.user?.name || '')}" placeholder="输入昵称，如 张裁判">
    </div>` : '';
  $('#modalSheet').innerHTML = `
    <div class="modal-head"><h3>${isReg ? '注册篮裁助手账号' : '登录篮裁助手'}</h3><button class="modal-close" data-close>×</button></div>
    <div class="auth-tabs">
      <button type="button" class="auth-tab${!isReg ? ' active' : ''}" data-auth-tab="login">登录</button>
      <button type="button" class="auth-tab${isReg ? ' active' : ''}" data-auth-tab="register">注册</button>
    </div>
    <div class="auth-methods">
      ${AUTH_MODES.map(m => `<button type="button" class="auth-method${mode === m.id ? ' active' : ''}" data-auth-mode="${m.id}">${m.label}</button>`).join('')}
    </div>
    <div id="authForm">${fields}${profileFields}</div>
    <div class="modal-actions">
      <button class="btn primary" data-auth-submit>${isReg ? '注册并生成账号' : '登录'}</button>
      <button class="btn ghost" data-close>取消</button>
    </div>
    <p class="disclaimer-sm">本地账号模式：验证码在本机生成展示，未真实发送短信；微信号为本机绑定，未接入微信官方授权。账号与资料仅保存在当前浏览器，不跨设备同步。</p>`;
  startOtpCooldown(false);
}

function showRegisterSuccess(user) {
  clearTimeout(toast._t); $('#toast').hidden = true;
  openModal();
  $('#modalSheet').innerHTML = `
    <div class="modal-head"><h3>注册成功</h3><button class="modal-close" data-close>×</button></div>
    <p class="disclaimer-sm" style="margin:0">已为你随机生成区分大小写的字母数字账号，请妥善保存：</p>
    <div class="account-box"><b>${escapeHtml(user.account)}</b></div>
    <div class="modal-actions">
      <button class="btn ghost" data-copy-account="${escapeHtml(user.account)}">复制账号</button>
      <button class="btn primary" data-close>开始使用</button>
    </div>`;
}

async function compressAvatar(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const ctx = c.getContext('2d');
    const side = Math.min(img.width, img.height);
    ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 96, 96);
    return c.toDataURL('image/jpeg', 0.82);
  } finally { URL.revokeObjectURL(url); }
}

function openProfileModal() {
  openModal();
  const u = state.user || { name: '', avatar: '🏀', avatarData: '' };
  state.pendingAvatar = u.avatarData || null;
  $('#modalSheet').innerHTML = `
    <div class="modal-head"><h3>编辑个人资料</h3><button class="modal-close" data-close>×</button></div>
    <div class="field">
      <label>选择头像</label>
      <div class="avatar-picker" id="profilePicker">
        ${DEFAULT_AVATARS.map(a => `<button type="button" class="avatar-option${!u.avatarData && u.avatar === a ? ' active' : ''}" data-avatar="${a}">${a}</button>`).join('')}
        <button type="button" class="avatar-option upload" data-avatar-upload title="上传图片">＋</button>
      </div>
      <input type="file" id="avatarFile" accept="image/*" hidden>
    </div>
    <div class="field"><label>昵称</label><input id="profileName" maxlength="12" value="${escapeHtml(u.name)}" placeholder="输入昵称"></div>
    <div class="modal-actions">
      <button class="btn primary" data-profile-submit>保存资料</button>
      <button class="btn ghost" data-close>取消</button>
    </div>`;
}

function openUserMenu() {
  openModal();
  const u = state.user;
  const bind = u.phone ? `手机 ${auth.maskPhone(u.phone)}` : u.wechatId ? `微信 ${escapeHtml(u.wechatId)}` : '本地账号';
  $('#modalSheet').innerHTML = `
    <div class="user-menu-head">
      ${avatarHtml(u, true)}
      <div>
        <b>${escapeHtml(u.name)}</b>
        <small>${bind}${u.account ? ` · 账号 ${escapeHtml(u.account)}` : ''} · 篮裁助手 v1.0.1</small>
      </div>
    </div>
    <div class="modal-actions">
      <button class="btn ghost" data-edit-profile>编辑资料</button>
      <button class="btn ghost" data-open-settings>设置与说明</button>
      <button class="btn danger" data-logout>退出登录</button>
    </div>`;
}

$('#btnLogin').addEventListener('click', () => openAuthModal('login'));
$('#btnUser').addEventListener('click', openUserMenu);
$('#modalSheet').addEventListener('change', async e => {
  if (e.target.id !== 'avatarFile' || !e.target.files?.[0]) return;
  try { state.pendingAvatar = await compressAvatar(e.target.files[0]); toast('头像已载入'); }
  catch { toast('图片读取失败'); }
});
document.addEventListener('click', async e => {
  const avatarBtn = e.target.closest('[data-avatar]');
  if (avatarBtn) {
    state.pendingAvatar = null;
    $$('#modalSheet .avatar-option[data-avatar]').forEach(b => b.classList.toggle('active', b === avatarBtn));
    return;
  }
  if (e.target.closest('[data-avatar-upload]')) { $('#avatarFile')?.click(); return; }
  if (e.target.closest('[data-auth-tab]')) {
    syncAuthDraft();
    openAuthModal(e.target.closest('[data-auth-tab]').dataset.authTab);
    return;
  }
  if (e.target.closest('[data-auth-mode]')) {
    syncAuthDraft();
    state.authMode = e.target.closest('[data-auth-mode]').dataset.authMode;
    openAuthModal(state.authTab);
    return;
  }
  if (e.target.closest('#btnSendOtp')) {
    const phone = $('#authPhone').value.trim();
    if (!auth.validPhone(phone)) { toast('请输入正确的 11 位手机号'); return; }
    const code = auth.randomPhoneCode();
    state.pendingOtp = { phone, code, expiresAt: Date.now() + 5 * 60 * 1000 };
    state.authDraft.phone = phone;
    startOtpCooldown();
    syncAuthDraft();
    openAuthModal(state.authTab);
    toast(`演示验证码：${code}（未真实发送短信）`);
    return;
  }
  if (e.target.closest('[data-copy-account]')) {
    const acc = e.target.closest('[data-copy-account]').dataset.copyAccount;
    try { await navigator.clipboard.writeText(acc); toast('账号已复制'); }
    catch { toast(`请手动复制账号：${acc}`); }
    return;
  }
  if (e.target.closest('[data-auth-submit]')) {
    syncAuthDraft();
    const d = state.authDraft;
    const isReg = state.authTab === 'register';
    const mode = state.authMode;
    try {
      if (isReg) {
        if (!d.name.trim()) { toast('请输入昵称'); $('#authName')?.focus(); return; }
        const user = await auth.registerAccount({
          mode, phone: d.phone.trim(), wechatId: d.wechatId.trim(), password: d.password,
          name: d.name.trim(), avatar: d.avatar || '🏀', avatarData: state.pendingAvatar || '',
        });
        state.user = user;
        state.pendingAvatar = null; state.pendingOtp = null;
        otpLeft = 0; clearInterval(otpTimer);
        renderAuth();
        showRegisterSuccess(user);
      } else {
        let user;
        if (mode === 'otp') user = auth.loginByPhoneOtp(d.phone.trim(), d.code.trim(), state.pendingOtp);
        else if (mode === 'password') user = await auth.loginByPhonePassword(d.phone.trim(), d.password);
        else user = auth.loginByWechat(d.wechatId.trim());
        state.user = user;
        state.pendingOtp = null; otpLeft = 0; clearInterval(otpTimer);
        closeModal(); renderAuth();
        toast(`欢迎回来，${user.name}`);
      }
    } catch (err) { toast(err.message || '操作失败'); }
    return;
  }
  if (e.target.closest('[data-profile-submit]')) {
    const name = $('#profileName').value.trim();
    if (!name) { toast('请输入昵称'); $('#profileName').focus(); return; }
    const avatar = $('#profilePicker .avatar-option.active')?.dataset.avatar || '🏀';
    state.user = auth.updateProfile({ name, avatar, avatarData: state.pendingAvatar || '' }) || state.user;
    state.pendingAvatar = null;
    closeModal(); renderAuth(); toast('个人资料已更新');
    return;
  }
  if (e.target.closest('[data-open-login]')) { openAuthModal('login'); return; }
  if (e.target.closest('[data-edit-profile]')) { openProfileModal(); return; }
  if (e.target.closest('[data-open-settings]')) { openSettingsModal(); return; }
  if (e.target.closest('[data-logout]')) {
    auth.clearSession(); state.user = null; state.pendingOtp = null;
    otpLeft = 0; clearInterval(otpTimer);
    closeModal(); renderAuth(); toast('已退出登录');
  }
});

/* ---------------- 设置 ---------------- */
function openSettingsModal() {
  openModal();
  const s = state.settings;
  $('#modalSheet').innerHTML = `
    <div class="modal-head"><h3>设置与说明</h3><button class="modal-close" data-close>×</button></div>
    <div class="field">
      <label>视觉辅助分析 API 地址（可选，OpenAI 兼容多模态接口）</label>
      <input id="setVisionUrl" value="${escapeHtml(s.visionUrl)}" placeholder="https://.../v1/chat/completions" />
    </div>
    <div class="field">
      <label>API Key（仅保存在本机浏览器）</label>
      <input id="setVisionKey" type="password" value="${escapeHtml(s.visionKey)}" placeholder="sk-..." />
    </div>
    <div class="field">
      <label>模型名称</label>
      <input id="setVisionModel" value="${escapeHtml(s.visionModel || '')}" placeholder="gpt-4o-mini" />
    </div>
    <div class="modal-actions">
      <button class="btn primary" data-save-settings>保存设置</button>
      <button class="btn danger" data-clear-all>清空本机数据</button>
      <button class="btn ghost" data-close>关闭</button>
    </div>
    <p class="disclaimer-sm">
      本应用不内置自动 AI 判罚：摄像头用于取景、抓拍、标注与慢放取证，判罚结论由裁判通过 FIBA 2026 决策树确认。
      可选视觉接口仅输出辅助观察，密钥与媒体均保存在本机。
      在手机上使用需通过 HTTPS 访问（例如启用 GitHub Pages）才能调用摄像头。
    </p>`;
}
$('#modalSheet').addEventListener('click', async e => {
  if (e.target.closest('[data-save-settings]')) {
    state.settings = {
      visionUrl: $('#setVisionUrl').value.trim(),
      visionKey: $('#setVisionKey').value.trim(),
      visionModel: $('#setVisionModel').value.trim(),
    };
    local.set('settings', state.settings);
    toast('设置已保存到本机'); closeModal();
  }
  if (e.target.closest('[data-clear-all]')) {
    if (!confirm('清空所有取证媒体、事件日志与比赛记录？此操作不可恢复。')) return;
    await store.clearAll();
    ['game', 'settings'].forEach(k => local.remove(k));
    auth.clearAllAuth();
    state.media = []; state.events = []; state.game = { ...DEFAULT_GAME }; state.user = null;
    renderFilmstrip(); renderMediaGrid(); renderEvents(); renderGame(); renderHud(); renderAuth();
    closeModal(); toast('本机数据已清空');
  }
});

/* ---------------- 导出报告 ---------------- */
$('#btnExportReport').addEventListener('click', () => {
  const report = {
    generatedAt: new Date().toISOString(),
    ruleEdition: RULE_META.edition,
    officialPdf: RULE_META.officialPdf,
    game: state.game,
    events: state.events,
    media: state.media.map(({ blob, ...rest }) => rest),
  };
  downloadBlob(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
    `fiba2026-report-${new Date().toISOString().slice(0, 10)}.json`);
  toast('已导出 JSON 报告（媒体文件可在回放页单独下载）');
});

/* ---------------- 导航与初始化 ---------------- */
$$('.nav-item').forEach(b => b.addEventListener('click', () => switchView(b.dataset.view)));
window.addEventListener('resize', () => cam.resizeOverlay());
document.addEventListener('visibilitychange', () => { state.lastTick = Date.now(); });

async function init() {
  renderDecisionCats(); renderDecisionList();
  renderRuleCats(); renderRuleList();
  renderGame(); renderHud(); renderAuth();
  state.media = await store.allMedia();
  state.events = await store.allEvents();
  renderFilmstrip(); renderMediaGrid(); renderEvents();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
init();
