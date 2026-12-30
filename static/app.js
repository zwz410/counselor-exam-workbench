/* 辅导员素质能力大赛备考工作台前端核心交互逻辑（防缓存 + 零外部依赖） */
const ROSTER_STORAGE_KEY = "fdy_workbench_roster_v1";
const THEME_STORAGE_KEY = "dlmu_workbench_theme_v1";
const STATIC_STATE_KEY = "fdy_workbench_state_v1";
const STATIC_EDITS_KEY = "fdy_workbench_card_edits_v1";
const PROFILE_STORAGE_KEY = "fdy_workbench_profile_v1";

const App = {
  staticMode: false,
  profile: { unit: "", owner: "" },
  tab: "cases",
  query: "",
  kb: { policies: [], cases: [], talks: [], questions: [] },
  state: {
    mastered_policies: [],
    wrong_questions: [],
    answered_questions: {},
    bookmarked_ids: [],
    checked_2027_tasks: [],
    custom_notes: []
  },
  caseCat: "全部",
  caseBlind: false,
  revealedCases: {},
  talkBlindId: null,
  revealedTalks: {},
  policyCat: "全部",
  policyMaskAll: true,
  unmaskedClozeKeys: {},
  docChapter: "全部",
  docId: "",
  docSearch: "",
  docOnlyMatches: false,
  calFilter: "全部",
  qFilter: "全部",
  multiDraft: {},
  roster: [],
  rosterMode: "quiz", // quiz | table
  quizReverse: false,
  quizIndex: 0,
  quizRevealed: false,
  quizKnownIds: {},
  a4Checks: { numbers: true, dlmu: true, y2027: true, starred: true, wrong: true, notes: true },
  timerSec: 360,
  timerRunning: false,
  timerHandle: null
};

function esc(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* 主题管理 */
function initTheme() {
  const saved = localStorage.getItem(THEME_STORAGE_KEY);
  const preferDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  applyTheme(saved || (preferDark ? "dark" : "light"));
}
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem(THEME_STORAGE_KEY, theme);
  const btn = document.getElementById("themeBtn");
  if (btn) btn.textContent = theme === "dark" ? "素白日读" : "玄青夜读";
}
function toggleTheme() {
  const cur = document.documentElement.getAttribute("data-theme") || "light";
  applyTheme(cur === "dark" ? "light" : "dark");
}

/* i 浮层开关 */
function toggleInfo(id, ev) {
  if (ev) ev.stopPropagation();
  const el = document.getElementById(id);
  if (!el) return;
  const wasOpen = el.classList.contains("open");
  document.querySelectorAll(".info-wrap.open").forEach(n => n.classList.remove("open"));
  if (!wasOpen) el.classList.add("open");
}
document.addEventListener("click", () => {
  document.querySelectorAll(".info-wrap.open").forEach(n => n.classList.remove("open"));
});

/* 实战倒计时器 */
function formatSec(s) {
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}
function updateTimerUI() {
  const rd = document.getElementById("timerReadout");
  const box = document.getElementById("timerBox");
  const btn = document.getElementById("timerToggleBtn");
  if (!rd || !box || !btn) return;
  rd.textContent = formatSec(App.timerSec);
  btn.textContent = App.timerRunning ? "暂停" : "开始";
  box.classList.toggle("warn", App.timerSec > 0 && App.timerSec <= 60);
  box.classList.toggle("done", App.timerSec === 0);
}
function toggleTimer() {
  if (App.timerRunning) {
    clearInterval(App.timerHandle);
    App.timerRunning = false;
  } else {
    if (App.timerSec <= 0) resetTimer();
    App.timerRunning = true;
    App.timerHandle = setInterval(() => {
      if (App.timerSec > 0) {
        App.timerSec -= 1;
        updateTimerUI();
      } else {
        clearInterval(App.timerHandle);
        App.timerRunning = false;
        updateTimerUI();
      }
    }, 1000);
  }
  updateTimerUI();
}
function resetTimer(customSec) {
  clearInterval(App.timerHandle);
  App.timerRunning = false;
  const preset = document.getElementById("timerPreset");
  if (customSec) {
    if (preset) preset.value = String(customSec);
    App.timerSec = customSec;
  } else {
    App.timerSec = preset ? parseInt(preset.value, 10) : 360;
  }
  updateTimerUI();
}

/* 双模自适应通信（本地 Python 服务 + 云端纯静态 GitHub Pages 自动切换） */
function isPureStaticHost() {
  const h = (location.hostname || "").toLowerCase();
  return location.protocol === "file:" || h.endsWith(".github.io") || h.endsWith(".pages.dev") || h.endsWith(".vercel.app") || h.endsWith(".netlify.app");
}

function persistStaticState() {
  try {
    localStorage.setItem(STATIC_STATE_KEY, JSON.stringify(App.state));
  } catch (_) {}
}

function getStoredCardEdits() {
  try {
    const raw = localStorage.getItem(STATIC_EDITS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (_) {
    return {};
  }
}

function applyStoredCardEdits() {
  const edits = getStoredCardEdits();
  const mapKind = { policy: "policies", case: "cases", talk: "talks" };
  Object.keys(mapKind).forEach(kind => {
    const bucket = App.kb[mapKind[kind]] || [];
    const patches = edits[kind] || {};
    bucket.forEach(item => {
      if (patches[item.id]) Object.assign(item, patches[item.id]);
    });
  });
}

function loadLocalProfile() {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    App.profile = raw ? JSON.parse(raw) : { unit: "", owner: "" };
  } catch (_) {
    App.profile = { unit: "", owner: "" };
  }
  updateProfileUI();
}

function getDisplayUnit() {
  return (App.profile && App.profile.unit) || App.kb.meta?.unit || "高校辅导员大赛 · 航海工科特色版";
}

function getDisplaySignature() {
  const u = getDisplayUnit();
  const o = (App.profile && App.profile.owner) !== "" ? App.profile.owner : (App.kb.meta?.owner || "");
  return o ? `${u} ${o}` : u;
}

function updateProfileUI() {
  const u = getDisplayUnit();
  const btn = document.getElementById("unitBadgeBtn");
  if (btn) btn.textContent = u;
  document.title = `辅导员素质能力大赛备考工作台 · ${u}`;
}

function openProfileModal() {
  document.getElementById("profUnit").value = App.profile.unit || App.kb.meta?.unit || "";
  document.getElementById("profOwner").value = App.profile.owner || App.kb.meta?.owner || "";
  document.getElementById("profileModal").classList.add("open");
}

function submitProfileForm(ev) {
  ev.preventDefault();
  App.profile = {
    unit: document.getElementById("profUnit").value.trim(),
    owner: document.getElementById("profOwner").value.trim()
  };
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(App.profile));
  } catch (_) {}
  updateProfileUI();
  closeModal("profileModal");
  renderCurrentTab();
}

function resetProfileLocal() {
  App.profile = { unit: "", owner: "" };
  try {
    localStorage.removeItem(PROFILE_STORAGE_KEY);
  } catch (_) {}
  updateProfileUI();
  closeModal("profileModal");
  renderCurrentTab();
}

async function loadAllData() {
  let loadedFromApi = false;
  if (!isPureStaticHost()) {
    try {
      const res = await fetch(`./api/kb?t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data && data.ok) {
          App.staticMode = false;
          App.kb = data.kb;
          App.state = Object.assign(App.state, data.state || {});
          persistStaticState();
          loadedFromApi = true;
        }
      }
    } catch (_) {}
  }

  if (!loadedFromApi) {
    App.staticMode = true;
    try {
      const res = await fetch(`./data/kb_data.json?v=20261230b`, { cache: "no-store" });
      App.kb = await res.json();
      applyStoredCardEdits();
    } catch (e) {
      console.error("加载静态知识库失败:", e);
    }
    try {
      const rawState = localStorage.getItem(STATIC_STATE_KEY);
      if (rawState) App.state = Object.assign(App.state, JSON.parse(rawState));
    } catch (_) {}
  }

  try {
    const rawRoster = localStorage.getItem(ROSTER_STORAGE_KEY);
    App.roster = rawRoster ? JSON.parse(rawRoster) : [];
  } catch (_) {
    App.roster = [];
  }
  loadLocalProfile();
  refreshKPIs();
  renderCurrentTab();
}

async function saveStatePatch(patch) {
  Object.assign(App.state, patch);
  persistStaticState();
  refreshKPIs();
  if (App.staticMode) return;
  try {
    await fetch(`./api/state?t=${Date.now()}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch)
    });
  } catch (e) {
    console.error("保存状态失败:", e);
  }
}

function exportProgressJson() {
  const payload = {
    version: 1,
    exported_at: new Date().toISOString(),
    state: App.state,
    card_edits: getStoredCardEdits(),
    profile: App.profile
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `辅导员大赛备考进度备份_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
}

function importProgressJson(files) {
  if (!files || !files[0]) return;
  const reader = new FileReader();
  reader.onload = async e => {
    try {
      const data = JSON.parse(e.target.result || "{}");
      if (data.state && typeof data.state === "object") {
        await saveStatePatch(data.state);
      }
      if (data.card_edits && typeof data.card_edits === "object") {
        localStorage.setItem(STATIC_EDITS_KEY, JSON.stringify(data.card_edits));
        applyStoredCardEdits();
      }
      if (data.profile && typeof data.profile === "object") {
        App.profile = data.profile;
        localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(App.profile));
        updateProfileUI();
      }
      refreshKPIs();
      renderCurrentTab();
    } catch (err) {
      console.error("导入进度文件失败:", err);
    } finally {
      const inp = document.getElementById("progressFileInput");
      if (inp) inp.value = "";
    }
  };
  reader.readAsText(files[0], "UTF-8");
}

function refreshKPIs() {
  const caseTalkTotal = (App.kb.cases?.length || 0) + (App.kb.talks?.length || 0);
  const polTotal = App.kb.policies?.length || 0;
  const polDone = (App.state.mastered_policies || []).length;
  const ansMap = App.state.answered_questions || {};
  const ansKeys = Object.keys(ansMap);
  const correctCnt = ansKeys.filter(k => ansMap[k]?.correct).length;
  const acc = ansKeys.length ? Math.round((correctCnt / ansKeys.length) * 100) : 0;
  const wrongCnt = (App.state.wrong_questions || []).length;

  document.getElementById("kpiCaseTalk").textContent = `${caseTalkTotal} 张`;
  document.getElementById("kpiPolicy").textContent = `${polDone} / ${polTotal}`;
  document.getElementById("kpiPolicyPct").textContent = `${polTotal ? Math.round((polDone / polTotal) * 100) : 0}%`;
  document.getElementById("kpiExam").textContent = ansKeys.length ? `${acc}% (${correctCnt}/${ansKeys.length})` : "待作答";
  document.getElementById("kpiWrong").textContent = `错题 ${wrongCnt}`;
  document.getElementById("kpiRoster").textContent = `${App.roster.length} 人`;

  document.getElementById("tabCountCases").textContent = App.kb.cases?.length || 0;
  document.getElementById("tabCountTalks").textContent = App.kb.talks?.length || 0;
  document.getElementById("tabCountPolicies").textContent = polTotal;
  const docCountEl = document.getElementById("tabCountDocs");
  if (docCountEl) docCountEl.textContent = App.kb.documents?.length || 0;
  const calCountEl = document.getElementById("tabCountCalendar");
  if (calCountEl) calCountEl.textContent = (App.kb.calendar_2027?.months || []).length || 12;
  document.getElementById("tabCountQuestions").textContent = App.kb.questions?.length || 0;
  document.getElementById("tabCountRoster").textContent = App.roster.length;
  document.getElementById("tabCountNotes").textContent = (App.state.custom_notes || []).length;
}

function switchTab(tab) {
  App.tab = tab;
  document.querySelectorAll(".tab-btn").forEach(b => {
    b.classList.toggle("active", b.getAttribute("data-tab") === tab);
  });
  renderCurrentTab();
}

function onGlobalSearch(val) {
  App.query = (val || "").trim().toLowerCase();
  renderCurrentTab();
}

function matchQuery(obj) {
  if (!App.query) return true;
  return JSON.stringify(obj).toLowerCase().includes(App.query);
}

function isStarred(id) {
  return (App.state.bookmarked_ids || []).includes(id);
}
function toggleStar(id) {
  const cur = new Set(App.state.bookmarked_ids || []);
  if (cur.has(id)) cur.delete(id); else cur.add(id);
  saveStatePatch({ bookmarked_ids: Array.from(cur) });
  renderCurrentTab();
}

function renderCurrentTab() {
  const root = document.getElementById("mainView");
  if (!root) return;
  if (App.tab === "cases") renderCases(root);
  else if (App.tab === "talks") renderTalks(root);
  else if (App.tab === "policies") renderPolicies(root);
  else if (App.tab === "docs") renderDocs(root);
  else if (App.tab === "calendar") renderCalendar(root);
  else if (App.tab === "questions") renderQuestions(root);
  else if (App.tab === "roster") renderRoster(root);
  else if (App.tab === "a4") renderA4AndNotes(root);
  renderPrintRoot();
}

/* ==================== 1. 案例研讨 AB角 ==================== */
function renderCases(root) {
  const cats = ["全部", ...Array.from(new Set((App.kb.cases || []).map(c => c.category)))];
  const list = (App.kb.cases || []).filter(c => (App.caseCat === "全部" || c.category === App.caseCat) && matchQuery(c));

  const pills = cats.map(cat =>
    `<button type="button" class="pill ${App.caseCat === cat ? "active" : ""}" onclick="App.caseCat='${esc(cat)}';renderCurrentTab()">${esc(cat)}</button>`
  ).join("");

  const cards = list.map((c, i) => {
    const hideDetail = App.caseBlind && !App.revealedCases[c.id];
    const starred = isStarred(c.id);
    return `
      <article class="card">
        <div class="card-head">
          <div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
              <span class="badge badge-brand">${esc(c.category)}</span>
              ${(c.tags || []).map(t => `<span class="badge">${esc(t)}</span>`).join("")}
            </div>
            <h3 class="card-title">${i + 1}. ${esc(c.title)}</h3>
          </div>
          <div class="card-actions">
            <button type="button" class="btn btn-sm" onclick="startCasePractice('${esc(c.id)}')">5分钟限时练</button>
            <button type="button" class="btn btn-sm" onclick="toggleStar('${esc(c.id)}')">${starred ? "★ 已入A4" : "☆ 入A4"}</button>
            <button type="button" class="btn btn-sm" onclick="openCardEditModal('case','${esc(c.id)}')">编辑</button>
          </div>
        </div>
        <div class="scenario-box"><strong>案情题干：</strong>${esc(c.scenario)}</div>
        ${hideDetail ? `
          <div style="margin-top:10px;">
            <button type="button" class="btn btn-primary btn-sm" onclick="App.revealedCases['${esc(c.id)}']=true;renderCurrentTab()">展开 AB角设问与四步拆解</button>
          </div>
        ` : `
          <div class="detail-grid">
            <div class="detail-block">
              <div class="block-label">一定性质（怎么看）</div>
              <div>${esc(c.nature)}</div>
            </div>
            <div class="detail-block">
              <div class="block-label">二引依据（法规政策锚点）</div>
              <div>${esc(c.legal_basis)}</div>
            </div>
            <div class="detail-block full">
              <div class="block-label">A角高分追问示范（有高度 · 有深度 · 有维度）</div>
              <ul class="detail-list">${(c.a_questions || []).map(q => `<li>${esc(q)}</li>`).join("")}</ul>
            </div>
            <div class="detail-block full">
              <div class="block-label">B角四步破局实招（怎么担）</div>
              <ul class="detail-list">${(c.b_solution || []).map(s => `<li>${esc(s)}</li>`).join("")}</ul>
            </div>
            <div class="detail-block full hook">
              <div class="block-label" style="color:var(--brand);">海大党代会与航海工科中队实战迁移亮点</div>
              <div>${esc(c.dlmu_hook)}</div>
            </div>
          </div>
        `}
      </article>
    `;
  }).join("");

  root.innerHTML = `
    <div class="section-bar">
      <div class="section-title-row">
        <h2 class="section-title">案例研讨（AB角对抗拆解）</h2>
        <span class="badge tabular-nums">${list.length} 个案例</span>
        <div class="info-wrap" id="caseInfoWrap">
          <button type="button" class="info-btn" aria-label="案例研讨评分规则" onclick="toggleInfo('caseInfoWrap', event)">i</button>
          <div class="info-popover">
            <strong>AB角评分要点</strong><br />
            1. A角提问紧扣文本核心矛盾，严禁脱离材料编造新设定。<br />
            2. B角按“定性质—引依据—分步实招—校本长效”作答，单次限时5分钟。
          </div>
        </div>
      </div>
      <div class="brand-group">
        <button type="button" class="btn btn-sm ${App.caseBlind ? "btn-primary" : ""}" onclick="App.caseBlind=!App.caseBlind;App.revealedCases={};renderCurrentTab()">
          ${App.caseBlind ? "盲练模式：开启" : "盲练模式：关闭"}
        </button>
      </div>
    </div>
    <div class="pill-row" style="margin-bottom:12px;">${pills}</div>
    <div class="cards-stack">${cards || `<div class="card">无匹配案例</div>`}</div>
  `;
}

function startCasePractice(caseId) {
  App.caseBlind = true;
  delete App.revealedCases[caseId];
  resetTimer(300);
  toggleTimer();
  renderCurrentTab();
}

/* ==================== 2. 谈心谈话情景模拟 ==================== */
function renderTalks(root) {
  let list = (App.kb.talks || []).filter(matchQuery);
  if (App.talkBlindId) {
    list = list.filter(t => t.id === App.talkBlindId);
  }

  const cards = list.map((t, idx) => {
    const blindHide = App.talkBlindId === t.id && !App.revealedTalks[t.id];
    const starred = isStarred(t.id);
    return `
      <article class="card">
        <div class="card-head">
          <div>
            <span class="badge badge-brand">${esc(t.category)}</span>
            <h3 class="card-title">${idx + 1}. ${esc(t.title)}</h3>
          </div>
          <div class="card-actions">
            <button type="button" class="btn btn-sm" onclick="startTalkDrill('${esc(t.id)}')">6分钟对练</button>
            <button type="button" class="btn btn-sm" onclick="toggleStar('${esc(t.id)}')">${starred ? "★ 已入A4" : "☆ 入A4"}</button>
            <button type="button" class="btn btn-sm" onclick="openCardEditModal('talk','${esc(t.id)}')">编辑</button>
          </div>
        </div>
        <div class="scenario-box"><strong>学生背景与隐藏心结：</strong>${esc(t.persona)}</div>
        <div class="detail-grid">
          <div class="detail-block">
            <div class="block-label" style="color:var(--warning);">情景演员高频阻抗台词</div>
            <ul class="detail-list">${(t.pushbacks || []).map(p => `<li>${esc(p)}</li>`).join("")}</ul>
          </div>
          <div class="detail-block">
            <div class="block-label" style="color:var(--danger);">赛场扣分禁语红线</div>
            <ul class="detail-list">${(t.taboos || []).map(x => `<li>${esc(x)}</li>`).join("")}</ul>
          </div>
          ${blindHide ? `
            <div class="detail-block full">
              <button type="button" class="btn btn-primary btn-sm" onclick="App.revealedTalks['${esc(t.id)}']=true;renderCurrentTab()">演练完毕 · 展开四阶破局话术与1分钟复盘稿</button>
            </div>
          ` : `
            <div class="detail-block full">
              <div class="block-label">6分钟四阶递进破局话术（0-1m破冰 → 1-3m诊断 → 3-5m重构 → 5-6m契约）</div>
              <ul class="detail-list">${(t.stages || []).map(s => `<li>${esc(s)}</li>`).join("")}</ul>
            </div>
            <div class="detail-block">
              <div class="block-label">赛后 1 分钟理论总结陈述模板</div>
              <div>${esc(t.summary_template)}</div>
            </div>
            <div class="detail-block hook">
              <div class="block-label" style="color:var(--brand);">海大与中队资源抓手</div>
              <div>${esc(t.dlmu_anchor)}</div>
            </div>
          `}
        </div>
      </article>
    `;
  }).join("");

  root.innerHTML = `
    <div class="section-bar">
      <div class="section-title-row">
        <h2 class="section-title">谈心谈话（6分钟情景模拟库）</h2>
        <span class="badge tabular-nums">${list.length} 类人设</span>
        <div class="info-wrap" id="talkInfoWrap">
          <button type="button" class="info-btn" aria-label="谈心谈话评分规则" onclick="toggleInfo('talkInfoWrap', event)">i</button>
          <div class="info-popover">
            <strong>谈心谈话流程与评分</strong><br />
            1. 现场谈话 6 分钟 + 赛后总结答辩 1—2 分钟。<br />
            2. 核心考察：政治立场坚定、快速破冰共情、剥离潜台词、达成具体行动契约。
          </div>
        </div>
      </div>
      <div class="brand-group">
        <button type="button" class="btn btn-primary btn-sm" onclick="randomBlindTalk()">随机盲抽一题并开启 6:00 计时</button>
        ${App.talkBlindId ? `<button type="button" class="btn btn-sm" onclick="App.talkBlindId=null;renderCurrentTab()">返回全部人设</button>` : ""}
      </div>
    </div>
    <div class="cards-stack">${cards}</div>
  `;
}

function startTalkDrill(id) {
  App.talkBlindId = id;
  delete App.revealedTalks[id];
  resetTimer(360);
  toggleTimer();
  renderCurrentTab();
}
function randomBlindTalk() {
  const arr = App.kb.talks || [];
  if (!arr.length) return;
  const pick = arr[Math.floor(Math.random() * arr.length)];
  startTalkDrill(pick.id);
}

/* ==================== 3. 政策挖空默背 ==================== */
function renderClozeHtml(policyId, text) {
  let idx = 0;
  return esc(text).replace(/\[\[(.+?)\]\]/g, (_, word) => {
    const key = `${policyId}_${idx++}`;
    const masked = App.policyMaskAll ? !App.unmaskedClozeKeys[key] : !!App.unmaskedClozeKeys[key];
    return `<span class="cloze ${masked ? "masked" : ""}" onclick="toggleCloze('${key}')" title="点击显隐关键词">${word}</span>`;
  });
}
function toggleCloze(key) {
  App.unmaskedClozeKeys[key] = !App.unmaskedClozeKeys[key];
  renderCurrentTab();
}
function togglePolicyMastered(pid) {
  const set = new Set(App.state.mastered_policies || []);
  if (set.has(pid)) set.delete(pid); else set.add(pid);
  saveStatePatch({ mastered_policies: Array.from(set) });
  renderCurrentTab();
}

function renderPolicies(root) {
  const cats = ["全部", ...Array.from(new Set((App.kb.policies || []).map(p => p.category)))];
  const list = (App.kb.policies || []).filter(p => (App.policyCat === "全部" || p.category === App.policyCat) && matchQuery(p));

  const pills = cats.map(cat =>
    `<button type="button" class="pill ${App.policyCat === cat ? "active" : ""}" onclick="App.policyCat='${esc(cat)}';renderCurrentTab()">${esc(cat)}</button>`
  ).join("");

  const cards = list.map(p => {
    const mastered = (App.state.mastered_policies || []).includes(p.id);
    const starred = isStarred(p.id);
    return `
      <article class="card">
        <div class="card-head">
          <div>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
              <span class="badge badge-brand">${esc(p.category)}</span>
              <span class="badge badge-warning">${esc(p.freq)}</span>
              <span class="badge">${esc(p.source)}</span>
            </div>
            <h3 class="card-title">${esc(p.title)}</h3>
          </div>
          <div class="card-actions">
            <button type="button" class="btn btn-sm ${mastered ? "btn-primary" : ""}" onclick="togglePolicyMastered('${esc(p.id)}')">${mastered ? "✓ 已背熟" : "标记背熟"}</button>
            <button type="button" class="btn btn-sm" onclick="toggleStar('${esc(p.id)}')">${starred ? "★ 已入A4" : "☆ 入A4"}</button>
            <button type="button" class="btn btn-sm" onclick="openCardEditModal('policy','${esc(p.id)}')">编辑</button>
          </div>
        </div>
        <div class="policy-body">${renderClozeHtml(p.id, p.content)}</div>
        <div class="detail-block hook" style="margin-top:10px;">
          <div class="block-label" style="color:var(--brand);">答题嵌入场景</div>
          <div>${esc(p.application)}</div>
        </div>
      </article>
    `;
  }).join("");

  root.innerHTML = `
    <div class="section-bar">
      <div class="section-title-row">
        <h2 class="section-title">核心政策法规与海大党代会挖空默背</h2>
        <span class="badge tabular-nums">${list.length} 张核心卡</span>
        <div class="info-wrap" id="polInfoWrap">
          <button type="button" class="info-btn" aria-label="挖空默背使用说明" onclick="toggleInfo('polInfoWrap', event)">i</button>
          <div class="info-popover">
            <strong>主动回忆背诵法</strong><br />
            1. 遮罩状态下点击任意色块可单独偷看核对，再次点击恢复遮罩。<br />
            2. 编辑卡片时用 <code>[[关键词]]</code> 包裹文字即可生成新的挖空点。
          </div>
        </div>
      </div>
      <div class="brand-group">
        <button type="button" class="btn btn-primary btn-sm" onclick="App.policyMaskAll=!App.policyMaskAll;App.unmaskedClozeKeys={};renderCurrentTab()">
          ${App.policyMaskAll ? "全部显示答案" : "一键遮罩关键词"}
        </button>
      </div>
    </div>
    <div class="pill-row" style="margin-bottom:12px;">${pills}</div>
    <div class="cards-stack">${cards}</div>
  `;
}

/* ==================== 3B. 国家权威法规逐条原文速查 ==================== */
function highlightKeyword(escapedHtml, kw) {
  if (!kw) return escapedHtml;
  const safeKw = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return escapedHtml.replace(new RegExp(safeKw, "gi"), m => `<mark class="hl">${m}</mark>`);
}

function formatDocParagraphs(bodyText, kw, onlyMatches) {
  const blocks = String(bodyText || "").split(/\n{2,}/).map(s => s.trim()).filter(Boolean);
  const out = [];
  for (const b of blocks) {
    if (onlyMatches && kw && !b.toLowerCase().includes(kw.toLowerCase())) {
      continue;
    }
    if (b.startsWith("### ")) {
      out.push(`<div class="doc-chapter">${highlightKeyword(esc(b.slice(4)), kw)}</div>`);
    } else if (b.startsWith("**第") && b.includes("条**")) {
      const htmlLine = esc(b).replace(/^\*\*(第[^*]+条)\*\*/, "<strong>$1</strong>");
      out.push(`<div class="doc-para article-line">${highlightKeyword(htmlLine, kw)}</div>`);
    } else {
      const htmlLine = esc(b).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
      out.push(`<div class="doc-para">${highlightKeyword(htmlLine, kw)}</div>`);
    }
  }
  return out;
}

function renderDocs(root) {
  const docs = App.kb.documents || [];
  const kw = (App.docSearch || App.query || "").trim();
  const chapters = [
    "全部",
    "第1章 辅导员的定义与工作职责",
    "第2章 思想理论教育和价值引领",
    "第3章 青年、教师、教育、科技、人才",
    "第4章 党团、班级和学风建设",
    "第5章 学生日常事务管理",
    "第6章 心理健康教育与咨询工作",
    "第7章 职业规划与就业创业指导",
    "第8章 拓展阅读"
  ];

  const sidebarHtml = chapters.map(ch => {
    const cnt = ch === "全部" ? docs.length : docs.filter(d => d.chapter === ch).length;
    const label = ch === "全部" ? "序章 · 全部八章" : ch;
    const active = App.docChapter === ch && App.docId !== "ALL";
    return `
      <button type="button" class="chapter-nav-btn ${active ? "active" : ""}" onclick="App.docChapter='${esc(ch)}';App.docId='';renderCurrentTab()">
        <span>${esc(label)}</span>
        <span class="badge tabular-nums">${cnt}</span>
      </button>
    `;
  }).join("");

  let mainHtml = "";
  if (App.docId === "ALL" || (kw && !App.docId)) {
    const pool = App.docChapter === "全部" ? docs : docs.filter(d => d.chapter === App.docChapter);
    const matchedCards = pool.map(d => {
      const paras = formatDocParagraphs(d.body, kw, Boolean(kw));
      if (!paras.length) return "";
      return `
        <article class="card" style="margin-bottom:12px;">
          <div class="card-head">
            <div>
              <div class="card-meta" style="margin-top:0;margin-bottom:4px;">
                <span class="badge badge-brand">${esc(d.chapter || "")}</span>
                <span class="badge badge-water">${esc(d.category)}</span>
                <span class="badge">${esc(d.doc_no)}</span>
              </div>
              <h3 class="card-title">${esc(d.title)}</h3>
            </div>
            <button type="button" class="btn btn-sm btn-primary" onclick="App.docId='${esc(d.id)}';App.docOnlyMatches=false;renderCurrentTab()">去学习</button>
          </div>
          <div class="doc-reader" style="margin-top:10px;">${kw ? paras.join("") : paras.slice(0, 3).join("")}</div>
        </article>
      `;
    }).filter(Boolean).join("");
    mainHtml = matchedCards || `<div class="empty-state">未检索到包含“${esc(kw)}”的条文内容</div>`;
  } else if (App.docId) {
    const cur = docs.find(d => d.id === App.docId) || docs[0];
    if (cur) {
      const paras = formatDocParagraphs(cur.body, kw, App.docOnlyMatches && Boolean(kw));
      mainHtml = `
        <article class="doc-article">
          <div class="card-head" style="margin-bottom:12px;">
            <div>
              <div class="card-meta" style="margin-top:0;margin-bottom:6px;">
                <span class="badge badge-brand">${esc(cur.chapter || "")}</span>
                <span class="badge badge-water">${esc(cur.category)}</span>
                <span class="badge">${esc(cur.doc_no)}</span>
                <span class="badge tabular-nums">${paras.length} 段</span>
              </div>
              <h3 class="card-title" style="font-size:17px;">${esc(cur.title)}</h3>
            </div>
            <button type="button" class="btn btn-sm" onclick="App.docId='';renderCurrentTab()">返回章回目录</button>
          </div>
          <div class="doc-reader">${paras.join("") || `<div class="empty-state">当前筛选下无匹配条文</div>`}</div>
        </article>
      `;
    }
  } else {
    const pool = App.docChapter === "全部" ? docs : docs.filter(d => d.chapter === App.docChapter);
    const grouped = (App.docChapter === "全部" ? chapters.slice(1) : [App.docChapter]).map(ch => {
      const items = pool.filter(d => d.chapter === ch);
      if (!items.length) return "";
      const rows = items.map(d => `
        <div class="chapter-doc-row">
          <div>
            <div class="card-title" style="font-size:14.5px;">${esc(d.title)}</div>
            <div class="card-meta">
              <span class="badge badge-water">${esc(d.category)}</span>
              <span class="badge">${esc(d.doc_no)}</span>
            </div>
          </div>
          <button type="button" class="btn btn-sm btn-primary" onclick="App.docId='${esc(d.id)}';App.docOnlyMatches=false;renderCurrentTab()">去学习</button>
        </div>
      `).join("");
      return `
        <section style="margin-bottom:16px;">
          <h3 class="section-title" style="margin:0 0 8px;color:var(--brand);">${esc(ch)}</h3>
          <div class="chapter-doc-list">${rows}</div>
        </section>
      `;
    }).join("");
    mainHtml = grouped || `<div class="empty-state">当前章节暂无文档</div>`;
  }

  root.innerHTML = `
    <div class="toolbar">
      <div class="brand-group">
        <h2 class="section-title">八大章全书库与国家权威原文</h2>
        <span class="badge badge-brand tabular-nums">${docs.length} 篇</span>
        <div class="info-wrap" id="docInfoWrap">
          <button type="button" class="info-btn" aria-label="八大章全书库说明" onclick="toggleInfo('docInfoWrap', event)">i</button>
          <div class="info-popover">
            <strong>八大章结构与官方全文</strong><br />
            1. 对齐辅导员备考八大章大纲，涵盖部令法条、中央讲话、党建学风、心理与就业专题。<br />
            2. 支持点击“去学习”逐条精读，或通过关键词跨 61 篇全文检索高亮。
          </div>
        </div>
      </div>
      <div class="brand-group">
        <input type="search" class="search-input" value="${esc(App.docSearch)}" placeholder="跨61篇搜条号或法条词（如：1:350）..." oninput="App.docSearch=this.value;renderCurrentTab()" />
        <button type="button" class="btn btn-sm ${App.docId === "ALL" ? "btn-primary" : ""}" onclick="App.docId=(App.docId==='ALL'?'':'ALL');renderCurrentTab()">跨章检索</button>
        <button type="button" class="btn btn-sm ${App.docOnlyMatches ? "btn-primary" : ""}" onclick="App.docOnlyMatches=!App.docOnlyMatches;renderCurrentTab()">
          ${App.docOnlyMatches ? "仅看命中条" : "显示全文"}
        </button>
      </div>
    </div>
    <div class="chapters-layout">
      <aside class="chapter-sidebar" aria-label="八大章目录">${sidebarHtml}</aside>
      <div>${mainHtml}</div>
    </div>
  `;
}

/* ==================== 3B. 2027 辅导员工作大年全年时间节点清单 ==================== */
function toggleCalendarTask(tid) {
  const cur = new Set(App.state.checked_2027_tasks || []);
  if (cur.has(tid)) cur.delete(tid); else cur.add(tid);
  saveStatePatch({ checked_2027_tasks: Array.from(cur) });
  renderCurrentTab();
}
function clearCalendarTasks() {
  saveStatePatch({ checked_2027_tasks: [] });
  renderCurrentTab();
}

function renderCalendar(root) {
  const cal = App.kb.calendar_2027 || { threads: [], months: [] };
  const months = cal.months || [];
  const checkedSet = new Set(App.state.checked_2027_tasks || []);
  const allActions = months.flatMap(m => m.actions || []);
  const doneCnt = allActions.filter(a => checkedSet.has(a.id)).length;

  const filters = ["全部", "春季学期", "暑期攻坚", "秋季学期", "重磅/高密", "未完成动作"];
  const pills = filters.map(f =>
    `<button type="button" class="pill ${App.calFilter === f ? "active" : ""}" onclick="App.calFilter='${esc(f)}';renderCurrentTab()">${esc(f)}</button>`
  ).join("");

  const list = months.filter(m => {
    if (!matchQuery(m)) return false;
    if (App.calFilter === "春季学期") return m.semester.includes("春季");
    if (App.calFilter === "暑期攻坚") return m.semester.includes("暑期");
    if (App.calFilter === "秋季学期") return m.semester.includes("秋季");
    if (App.calFilter === "重磅/高密") return m.priority === "重磅节点" || m.priority === "全年最密";
    if (App.calFilter === "未完成动作") return (m.actions || []).some(a => !checkedSet.has(a.id));
    return true;
  });

  const threadPopoverHtml = (cal.threads || []).map(t =>
    `<strong>${esc(t.title)}</strong><br />${esc(t.desc)}<br />`
  ).join("");

  const cards = list.map(m => {
    const acts = m.actions || [];
    const mDone = acts.filter(a => checkedSet.has(a.id)).length;
    const prioCls = m.priority === "全年最密" ? "badge-danger" : (m.priority === "重磅节点" ? "badge-brand" : "badge-water");
    const checklistHtml = acts.map(a => {
      const isDone = checkedSet.has(a.id);
      return `
        <label class="task-check-item ${isDone ? "checked" : ""}">
          <input type="checkbox" ${isDone ? "checked" : ""} onchange="toggleCalendarTask('${esc(a.id)}')" />
          <span>${esc(a.text)}</span>
        </label>
      `;
    }).join("");

    return `
      <article class="card">
        <div class="card-head">
          <div>
            <div class="card-meta" style="margin-top:0;margin-bottom:5px;">
              <span class="badge ${prioCls}">${esc(m.priority)}</span>
              <span class="badge">${esc(m.semester)}</span>
              ${(m.keywords || []).map(k => `<span class="badge badge-water">${esc(k)}</span>`).join("")}
            </div>
            <h3 class="card-title">${esc(m.month)}｜${esc(m.theme)}</h3>
          </div>
          <span class="badge badge-success tabular-nums">${mDone} / ${acts.length}</span>
        </div>

        <div class="quote-box" style="margin-top:8px;">
          <strong>历史与工作硬节点：</strong>${esc((m.nodes || []).join(" ｜ "))}
        </div>

        <div class="task-check-list">${checklistHtml}</div>

        <div class="quote-box water" style="margin-top:10px;">
          <strong>大赛与轮机中队转化：</strong>${esc(m.dlmu_angle)}
        </div>
      </article>
    `;
  }).join("");

  root.innerHTML = `
    <div class="toolbar">
      <div class="brand-group">
        <h2 class="section-title">2027 辅导员工作“超级大年”全年时间节点清单</h2>
        <span class="badge badge-success tabular-nums">已勾选动作 ${doneCnt} / ${allActions.length}</span>
        <div class="info-wrap" id="calInfoWrap">
          <button type="button" class="info-btn" aria-label="2027三条贯穿主线" onclick="toggleInfo('calInfoWrap', event)">i</button>
          <div class="info-popover">
            ${threadPopoverHtml}
          </div>
        </div>
      </div>
      <div class="brand-group">
        <div class="filter-pills">${pills}</div>
        <button type="button" class="btn btn-sm" onclick="clearCalendarTasks()">重置勾选</button>
      </div>
    </div>
    <div class="cards-grid">${cards || `<div class="empty-state">当前筛选下无匹配月份节点</div>`}</div>
  `;
}

/* ==================== 4. 真题刷题与错题本 ==================== */
function renderQuestions(root) {
  const allQ = App.kb.questions || [];
  const wrongSet = new Set(App.state.wrong_questions || []);
  const ansMap = App.state.answered_questions || {};
  const cats = ["全部", "未做", `错题本 (${wrongSet.size})`, ...Array.from(new Set(allQ.map(q => q.category)))];

  const list = allQ.filter(q => {
    if (!matchQuery(q)) return false;
    if (App.qFilter === "全部") return true;
    if (App.qFilter === "未做") return !ansMap[q.id];
    if (App.qFilter.startsWith("错题本")) return wrongSet.has(q.id);
    return q.category === App.qFilter;
  });

  const pills = cats.map(cat => {
    const active = (cat.startsWith("错题本") && App.qFilter.startsWith("错题本")) || App.qFilter === cat;
    const val = cat.startsWith("错题本") ? "错题本" : cat;
    return `<button type="button" class="pill ${active ? "active" : ""}" onclick="App.qFilter='${esc(val)}';renderCurrentTab()">${esc(cat)}</button>`;
  }).join("");

  const typeLabel = { single: "单选", multi: "多选", judge: "判断" };

  const cards = list.map((q, idx) => {
    const rec = ansMap[q.id];
    const draft = App.multiDraft[q.id] || [];
    const inWrong = wrongSet.has(q.id);

    const optsHtml = (q.options || []).map(opt => {
      const letter = opt.trim().charAt(0);
      let cls = "opt-item";
      if (rec) {
        const isAns = q.answer.includes(letter);
        const picked = (rec.chosen || []).includes(letter);
        if (isAns) cls += " correct";
        else if (picked && !isAns) cls += " wrong";
      } else if (q.type === "multi" && draft.includes(letter)) {
        cls += " selected";
      }
      return `<button type="button" class="${cls}" onclick="onPickOption('${esc(q.id)}','${esc(letter)}','${q.type}')">${esc(opt)}</button>`;
    }).join("");

    return `
      <article class="card">
        <div class="card-head">
          <div>
            <div style="display:flex;gap:6px;align-items:center;">
              <span class="badge badge-brand">${typeLabel[q.type] || "试题"}</span>
              <span class="badge">${esc(q.category)}</span>
              ${rec ? (rec.correct ? `<span class="badge badge-success">回答正确</span>` : `<span class="badge badge-danger">回答有误</span>`) : ""}
            </div>
            <h3 class="card-title">${idx + 1}. ${esc(q.stem)}</h3>
          </div>
          <div class="card-actions">
            ${inWrong ? `<button type="button" class="btn btn-sm" onclick="removeWrong('${esc(q.id)}')">移出错题本</button>` : ""}
            ${rec ? `<button type="button" class="btn btn-sm" onclick="redoQuestion('${esc(q.id)}')">重做</button>` : ""}
          </div>
        </div>
        <div class="opt-list">${optsHtml}</div>
        ${q.type === "multi" && !rec ? `
          <div style="margin-top:10px;">
            <button type="button" class="btn btn-primary btn-sm" onclick="submitMultiQuestion('${esc(q.id)}')">提交多选答案</button>
          </div>
        ` : ""}
        ${rec ? `
          <div class="detail-block" style="margin-top:10px;">
            <div class="block-label">标准答案：<span style="color:var(--success);">${q.answer.join("")}</span> ｜ 你的作答：${(rec.chosen || []).join("")}</div>
            <div>${esc(q.explain)}</div>
          </div>
        ` : ""}
      </article>
    `;
  }).join("");

  root.innerHTML = `
    <div class="section-bar">
      <div class="section-title-row">
        <h2 class="section-title">基础知识测试高频母题与错题本</h2>
        <span class="badge tabular-nums">${list.length} 题</span>
        <div class="info-wrap" id="examInfoWrap">
          <button type="button" class="info-btn" aria-label="刷题与错题本规则" onclick="toggleInfo('examInfoWrap', event)">i</button>
          <div class="info-popover">
            <strong>刷题与错题归集机制</strong><br />
            1. 单选与判断题点击即判分；多选题勾选全部选项后点击“提交多选答案”。<br />
            2. 答错题目自动归入错题本并同步至候考 A4 打印清单。
          </div>
        </div>
      </div>
      <div class="brand-group">
        <button type="button" class="btn btn-sm" onclick="resetAllExamProgress()">清空作答记录</button>
      </div>
    </div>
    <div class="pill-row" style="margin-bottom:12px;">${pills}</div>
    <div class="cards-stack">${cards || `<div class="card">当前筛选条件下暂无题目</div>`}</div>
  `;
}

function onPickOption(qid, letter, qType) {
  const ansMap = App.state.answered_questions || {};
  if (ansMap[qid]) return;
  if (qType === "multi") {
    const cur = new Set(App.multiDraft[qid] || []);
    if (cur.has(letter)) cur.delete(letter); else cur.add(letter);
    App.multiDraft[qid] = Array.from(cur).sort();
    renderCurrentTab();
    return;
  }
  gradeQuestion(qid, [letter]);
}
function submitMultiQuestion(qid) {
  const picked = (App.multiDraft[qid] || []).sort();
  if (!picked.length) return;
  gradeQuestion(qid, picked);
}
function gradeQuestion(qid, chosen) {
  const q = (App.kb.questions || []).find(x => x.id === qid);
  if (!q) return;
  const target = [...q.answer].sort().join("");
  const actual = [...chosen].sort().join("");
  const isCorrect = target === actual;
  const nextAns = Object.assign({}, App.state.answered_questions || {}, {
    [qid]: { chosen, correct: isCorrect }
  });
  const wrongSet = new Set(App.state.wrong_questions || []);
  if (!isCorrect) wrongSet.add(qid);
  saveStatePatch({
    answered_questions: nextAns,
    wrong_questions: Array.from(wrongSet)
  });
  renderCurrentTab();
}
function redoQuestion(qid) {
  const nextAns = Object.assign({}, App.state.answered_questions || {});
  delete nextAns[qid];
  delete App.multiDraft[qid];
  saveStatePatch({ answered_questions: nextAns });
  renderCurrentTab();
}
function removeWrong(qid) {
  const wrongSet = new Set(App.state.wrong_questions || []);
  wrongSet.delete(qid);
  saveStatePatch({ wrong_questions: Array.from(wrongSet) });
  renderCurrentTab();
}
function resetAllExamProgress() {
  App.multiDraft = {};
  saveStatePatch({ answered_questions: {} });
  renderCurrentTab();
}

/* ==================== 5. 中队学情纯本地盲测 ==================== */
function persistRoster() {
  localStorage.setItem(ROSTER_STORAGE_KEY, JSON.stringify(App.roster));
  refreshKPIs();
}

function renderRoster(root) {
  const list = App.roster.filter(matchQuery);
  const knownCount = Object.values(App.quizKnownIds).filter(Boolean).length;

  let bodyHtml = "";
  if (!App.roster.length) {
    bodyHtml = `
      <div class="card" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;">
        <div style="display:flex;align-items:center;gap:8px;">
          <strong>中队花名册尚未导入</strong>
          <span class="badge">纯浏览器本地离线存储</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <label class="btn btn-primary btn-sm" style="cursor:pointer;">
            导入花名册 CSV
            <input type="file" accept=".csv,.tsv,.txt" style="display:none;" onchange="importRosterCsv(this.files)" />
          </label>
          <button type="button" class="btn btn-sm" onclick="downloadRosterTemplate()">下载标准 CSV 表头</button>
          <button type="button" class="btn btn-sm" onclick="openStudentModal()">+ 录入学生档案</button>
        </div>
      </div>
    `;
  } else if (App.rosterMode === "quiz") {
    const idx = Math.min(App.quizIndex, App.roster.length - 1);
    const stu = App.roster[idx];
    const avatar = stu.photo
      ? `<img src="${stu.photo}" alt="${esc(stu.name)}" class="avatar-box" />`
      : `<div class="avatar-box">${esc((stu.name || "?").slice(-2))}</div>`;

    bodyHtml = `
      <div class="flashcard-stage">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:8px;">
          <div style="display:flex;gap:8px;align-items:center;">
            <span class="badge badge-brand tabular-nums">第 ${idx + 1} / ${App.roster.length} 人</span>
            <span class="badge badge-success tabular-nums">本轮秒答熟知 ${knownCount} 人</span>
          </div>
          <button type="button" class="btn btn-sm" onclick="App.quizReverse=!App.quizReverse;App.quizRevealed=false;renderCurrentTab()">
            ${App.quizReverse ? "当前：看学情猜姓名" : "当前：看照片/姓名答学情"}
          </button>
        </div>

        ${!App.quizReverse ? `
          <div style="display:flex;align-items:center;gap:16px;margin-bottom:14px;">
            ${avatar}
            <div>
              <div style="font-size:20px;font-weight:700;">${esc(stu.name)}</div>
              <div style="font-size:13px;color:var(--muted-fg);" class="tabular-nums">学号：${esc(stu.stuNo || "—")}</div>
            </div>
          </div>
          ${!App.quizRevealed ? `
            <button type="button" class="btn btn-primary" style="width:100%;" onclick="App.quizRevealed=true;renderCurrentTab()">翻转核对六维学情信息</button>
          ` : `
            <div class="detail-grid" style="margin-bottom:14px;">
              <div class="detail-block"><div class="block-label">区队与寝室</div>${esc(stu.dorm || "—")}</div>
              <div class="detail-block"><div class="block-label">籍贯 / 民族</div>${esc(stu.origin || "—")}</div>
              <div class="detail-block"><div class="block-label">政治面貌与职务</div>${esc(stu.politics || "—")}</div>
              <div class="detail-block"><div class="block-label">学业绩点</div>${esc(stu.gpa || "—")}</div>
              <div class="detail-block full"><div class="block-label">家庭资助、心理摸排与重点记录</div>${esc(stu.focus || "常规跟进")}</div>
            </div>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn" style="flex:1;" onclick="markQuizResult('${esc(stu.id)}', false)">还需巩固（下一位）</button>
              <button type="button" class="btn btn-primary" style="flex:1;" onclick="markQuizResult('${esc(stu.id)}', true)">秒答准确（下一位）</button>
            </div>
          `}
        ` : `
          <div class="detail-grid" style="margin-bottom:14px;">
            <div class="detail-block"><div class="block-label">区队与寝室</div>${esc(stu.dorm || "—")}</div>
            <div class="detail-block"><div class="block-label">籍贯 / 民族</div>${esc(stu.origin || "—")}</div>
            <div class="detail-block"><div class="block-label">政治面貌与职务</div>${esc(stu.politics || "—")}</div>
            <div class="detail-block"><div class="block-label">学业绩点</div>${esc(stu.gpa || "—")}</div>
            <div class="detail-block full"><div class="block-label">家庭资助、心理摸排与重点记录</div>${esc(stu.focus || "常规跟进")}</div>
          </div>
          ${!App.quizRevealed ? `
            <button type="button" class="btn btn-primary" style="width:100%;" onclick="App.quizRevealed=true;renderCurrentTab()">揭晓学生姓名与照片</button>
          ` : `
            <div style="display:flex;align-items:center;gap:16px;margin-bottom:14px;padding:10px;border-radius:8px;background:var(--surface);">
              ${avatar}
              <div>
                <div style="font-size:18px;font-weight:700;">${esc(stu.name)}</div>
                <div class="tabular-nums" style="font-size:12px;color:var(--muted-fg);">学号：${esc(stu.stuNo || "—")}</div>
              </div>
            </div>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn" style="flex:1;" onclick="markQuizResult('${esc(stu.id)}', false)">还需巩固（下一位）</button>
              <button type="button" class="btn btn-primary" style="flex:1;" onclick="markQuizResult('${esc(stu.id)}', true)">秒答准确（下一位）</button>
            </div>
          `}
        `}
      </div>
    `;
  } else {
    const rows = list.map(s => `
      <tr>
        <td><strong>${esc(s.name)}</strong></td>
        <td class="tabular-nums">${esc(s.stuNo)}</td>
        <td>${esc(s.dorm)}</td>
        <td>${esc(s.origin)}</td>
        <td>${esc(s.politics)}</td>
        <td class="tabular-nums">${esc(s.gpa)}</td>
        <td style="max-width:240px;overflow:hidden;text-overflow:ellipsis;">${esc(s.focus)}</td>
        <td>
          <button type="button" class="btn btn-sm" onclick="openStudentModal('${esc(s.id)}')">编辑</button>
          <button type="button" class="btn btn-sm btn-danger" onclick="deleteStudent('${esc(s.id)}')">删除</button>
        </td>
      </tr>
    `).join("");
    bodyHtml = `
      <div class="table-wrap">
        <table class="roster-table">
          <thead>
            <tr><th>姓名</th><th>学号</th><th>区队寝室</th><th>籍贯民族</th><th>政治面貌/职务</th><th>绩点学业</th><th>资助/心理/重点标签</th><th>操作</th></tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }

  root.innerHTML = `
    <div class="section-bar">
      <div class="section-title-row">
        <h2 class="section-title">航海工科中队学情熟知盲测</h2>
        <span class="badge tabular-nums">${App.roster.length} 人</span>
        <div class="info-wrap" id="rosterInfoWrap">
          <button type="button" class="info-btn" aria-label="学情导入与隐私说明" onclick="toggleInfo('rosterInfoWrap', event)">i</button>
          <div class="info-popover">
            <strong>导入格式与本地隐私</strong><br />
            1. CSV 列顺序：姓名、学号、区队寝室、籍贯民族、政治面貌职务、学业绩点、重点关注记录。<br />
            2. 批量照片按“学号.jpg”或“姓名.jpg”自动匹配学生。<br />
            3. 所有学情数据仅保存在本地浏览器 <code>localStorage</code>，绝不上传网络。
          </div>
        </div>
      </div>
      <div class="brand-group">
        ${App.roster.length ? `
          <button type="button" class="btn btn-sm ${App.rosterMode === "quiz" ? "btn-primary" : ""}" onclick="App.rosterMode='quiz';renderCurrentTab()">闪卡盲测</button>
          <button type="button" class="btn btn-sm ${App.rosterMode === "table" ? "btn-primary" : ""}" onclick="App.rosterMode='table';renderCurrentTab()">名册列表</button>
          <button type="button" class="btn btn-sm" onclick="shuffleRosterQuiz()">随机洗牌</button>
        ` : ""}
        <label class="btn btn-sm" style="cursor:pointer;">
          导入 CSV
          <input type="file" accept=".csv,.tsv,.txt" style="display:none;" onchange="importRosterCsv(this.files)" />
        </label>
        <label class="btn btn-sm" style="cursor:pointer;">
          关联本地照片
          <input type="file" accept="image/*" multiple style="display:none;" onchange="bindLocalPhotos(this.files)" />
        </label>
        <button type="button" class="btn btn-sm" onclick="downloadRosterTemplate()">下载标准表头</button>
        <button type="button" class="btn btn-sm" onclick="openStudentModal()">+ 录入学生</button>
      </div>
    </div>
    ${bodyHtml}
  `;
}

function markQuizResult(id, known) {
  App.quizKnownIds[id] = known;
  App.quizRevealed = false;
  App.quizIndex = (App.quizIndex + 1) % Math.max(1, App.roster.length);
  renderCurrentTab();
}
function shuffleRosterQuiz() {
  for (let i = App.roster.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [App.roster[i], App.roster[j]] = [App.roster[j], App.roster[i]];
  }
  App.quizIndex = 0;
  App.quizRevealed = false;
  persistRoster();
  renderCurrentTab();
}
function downloadRosterTemplate() {
  const header = "\uFEFF姓名,学号,区队寝室,籍贯民族,政治面貌与职务,学业绩点与四六级,家庭资助与心理重点记录\n";
  const blob = new Blob([header], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "航海工科中队学情导入标准表头.csv";
  a.click();
}
function importRosterCsv(files) {
  if (!files || !files[0]) return;
  const file = files[0];
  const reader = new FileReader();
  reader.onload = e => {
    let text = e.target.result || "";
    if (text.includes("\uFFFD")) {
      const gbkReader = new FileReader();
      gbkReader.onload = ev => parseRosterText(ev.target.result || "");
      gbkReader.readAsText(file, "GBK");
      return;
    }
    parseRosterText(text);
  };
  reader.readAsText(file, "UTF-8");
}
function parseRosterText(text) {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lines.length) return;
  const sep = lines[0].includes("\t") ? "\t" : ",";
  const startIdx = lines[0].includes("姓名") ? 1 : 0;
  const existingMap = new Map(App.roster.map(s => [s.stuNo || s.name, s]));
  for (let i = startIdx; i < lines.length; i++) {
    const cols = lines[i].split(sep).map(c => c.replace(/^"|"$/g, "").trim());
    if (!cols[0]) continue;
    const key = cols[1] || cols[0];
    const prev = existingMap.get(key) || {};
    existingMap.set(key, {
      id: prev.id || `stu-${Date.now()}-${i}`,
      name: cols[0] || "",
      stuNo: cols[1] || "",
      dorm: cols[2] || "",
      origin: cols[3] || "",
      politics: cols[4] || "",
      gpa: cols[5] || "",
      focus: cols[6] || "",
      photo: prev.photo || ""
    });
  }
  App.roster = Array.from(existingMap.values());
  App.quizIndex = 0;
  persistRoster();
  renderCurrentTab();
}
function bindLocalPhotos(files) {
  if (!files || !files.length || !App.roster.length) return;
  Array.from(files).forEach(file => {
    const base = file.name.replace(/\.[^.]+$/, "").trim();
    const target = App.roster.find(s => (s.stuNo && base.includes(s.stuNo)) || (s.name && base.includes(s.name)));
    if (!target) return;
    const reader = new FileReader();
    reader.onload = e => {
      target.photo = e.target.result;
      persistRoster();
      renderCurrentTab();
    };
    reader.readAsDataURL(file);
  });
}
function openStudentModal(id) {
  const stu = id ? App.roster.find(s => s.id === id) : null;
  document.getElementById("stuModalTitle").textContent = stu ? "编辑中队学生档案" : "录入中队学生档案";
  document.getElementById("stuEditId").value = stu ? stu.id : "";
  document.getElementById("stuName").value = stu ? stu.name : "";
  document.getElementById("stuNo").value = stu ? stu.stuNo : "";
  document.getElementById("stuDorm").value = stu ? stu.dorm : "";
  document.getElementById("stuOrigin").value = stu ? stu.origin : "";
  document.getElementById("stuPolitics").value = stu ? stu.politics : "";
  document.getElementById("stuGpa").value = stu ? stu.gpa : "";
  document.getElementById("stuFocus").value = stu ? stu.focus : "";
  document.getElementById("studentModal").classList.add("open");
}
function submitStudentForm(ev) {
  ev.preventDefault();
  const id = document.getElementById("stuEditId").value || `stu-${Date.now()}`;
  const existing = App.roster.find(s => s.id === id);
  const record = {
    id,
    name: document.getElementById("stuName").value.trim(),
    stuNo: document.getElementById("stuNo").value.trim(),
    dorm: document.getElementById("stuDorm").value.trim(),
    origin: document.getElementById("stuOrigin").value.trim(),
    politics: document.getElementById("stuPolitics").value.trim(),
    gpa: document.getElementById("stuGpa").value.trim(),
    focus: document.getElementById("stuFocus").value.trim(),
    photo: existing ? existing.photo : ""
  };
  if (existing) Object.assign(existing, record);
  else App.roster.unshift(record);
  persistRoster();
  closeModal("studentModal");
  renderCurrentTab();
}
function deleteStudent(id) {
  App.roster = App.roster.filter(s => s.id !== id);
  persistRoster();
  renderCurrentTab();
}

/* ==================== 6. 训练营复盘笔记与候考室 A4 纸质速查手册 ==================== */
function buildA4Html() {
  const blocks = [];
  if (App.a4Checks.numbers) {
    blocks.push(`
      <div class="a4-box">
        <h4>一、 高频必考硬核数字与法条速查</h4>
        <div>• <strong>教育强国纲要</strong>：2027阶段成效/2035建成；三大属性（政治/人民/战略）、六大特质、八大体系（固本铸魂思政居首）；财政教育经费占GDP <strong>&gt;4%</strong>。</div>
        <div>• <strong>43号令 &amp; 2号文</strong>：专职辅导员 <strong>≥1:200</strong>，兼职工作量按 <strong>1/3</strong> 核定；青年教师晋升须 <strong>≥1年</strong> 辅导员/班主任经历；职称“单列计划、单设标准、单独评审”；每年校训 <strong>≥16学时</strong>、每 <strong>5年</strong> 国/省训1次；初/中/高级年限 <strong>1-3年 / 4-8年 / 8年以上</strong>（入职40/中级48/高级128学时）。</div>
        <div>• <strong>41号令学籍处分</strong>：入学 <strong>3个月</strong> 内复查（保留入学资格无学籍，休学有学籍）；入伍保籍至 <strong>退役后2年</strong>；连续 <strong>2周</strong> 未参加教学可退学；除开除学籍外处分期 <strong>6—12个月</strong> 到期解除（权益不再受影响）；申诉时效：接书 <strong>10日</strong> 提校内→学校 <strong>15日</strong> 复查→不服 <strong>15日</strong> 提省级→省级 <strong>30个工作日</strong> 决定（未告知申诉期最长6个月）。</div>
        <div>• <strong>党建/团建/十大育人</strong>：高校党委与院系党组织任期 <strong>5年</strong>、支部 <strong>3年</strong>；党务思政总数 <strong>≥1%</strong>、院系 <strong>1-2名</strong> 组织员、思政课教师 <strong>≥1:350</strong>；学生团支部任期 <strong>1年</strong>、党建考核占比 <strong>≥10%</strong>、团委经费生均 <strong>≥30元/年</strong>；实践学分社科 <strong>≥15%</strong>、理工农医 <strong>≥25%</strong>；本专科国奖 <strong>10000元</strong>、励志 <strong>6000元</strong>、助学金均标 <strong>3700元</strong>。</div>
        <div>• <strong>心理与涉生法律</strong>：专职心理教师 <strong>≥1:4000且≥2名</strong>（2学分/32-36学时，辅导员每3年1次心理专训）；“以德育心、以智慧心、以体强心、以美润心、以劳健心”；《精神卫生法》第28/30/31条住院自愿原则（自伤风险住院须监护人同意）；《民法典》第1176条文体活动<strong>自甘风险</strong>。</div>
      </div>
    `);
  }
  if (App.a4Checks.dlmu) {
    blocks.push(`
      <div class="a4-box">
        <h4>二、 海大第六次党代会与航海工科中队实战锚点</h4>
        <div>• <strong>第六次党代会（2026.12）</strong>：2030取得突破性进展、2035基本建成世界一流研究型海事大学；“五五”战略（使命引领/学生中心/融合创新/开放办学/数智驱动）；“做对学生最好的大学”；“航海家型”育人体系；<strong>“济困+强志+赋能”</strong>资助模式；学生“电子画像”。</div>
        <div>• <strong>海大文化</strong>：校训“学汇百川，德济四海”；精神“坚定、严谨、勤奋、开拓”；传统“同舟共济、艰苦卓绝、科学航海、爱国为根”；1963.10周总理批示半军管“铸形、铸德、铸魂”。</div>
        <div>• <strong>航海工科带班实绩</strong>：全中队早操出勤98%+、“半军管服务站”零违纪（先进中队/37间五好寝室/活力班团一等奖）；“1+2+3+X”学风+“智航学业工坊”+“一生一档”（学困生GPA 1.98→3.22，均绩3.09，四级71.25%）；“1+3+4+5”心理摸排2961人次+原创校园心理情景剧；“三清单两台账”走访270余户（校优秀家校报告）；科创“育苗计划”全国亚军。</div>
      </div>
    `);
  }
  if (App.a4Checks.y2027) {
    const ms = (App.kb.calendar_2027?.months || []).map(m =>
      `<div>• <strong>${esc(m.month)}</strong>：${esc((m.nodes || []).join(" / "))}</div>`
    ).join("");
    if (ms) {
      blocks.push(`<div class="a4-box"><h4>三、 2027 辅导员工作大年全年时间坐标速览</h4>${ms}</div>`);
    }
  }
  if (App.a4Checks.starred) {
    const starIds = new Set(App.state.bookmarked_ids || []);
    const starCases = (App.kb.cases || []).filter(c => starIds.has(c.id));
    const starTalks = (App.kb.talks || []).filter(t => starIds.has(t.id));
    if (starCases.length || starTalks.length) {
      const items = [
        ...starCases.map(c => `<div>• <strong>[案例] ${esc(c.title)}</strong>：${esc(c.nature)}</div>`),
        ...starTalks.map(t => `<div>• <strong>[谈心] ${esc(t.title)}</strong>：${esc(t.summary_template)}</div>`)
      ].join("");
      blocks.push(`<div class="a4-box"><h4>四、 星标重点案例与谈心定性提纲</h4>${items}</div>`);
    }
  }
  if (App.a4Checks.wrong) {
    const wrongSet = new Set(App.state.wrong_questions || []);
    const wrongQs = (App.kb.questions || []).filter(q => wrongSet.has(q.id));
    if (wrongQs.length) {
      const wHtml = wrongQs.map(q => `<div>• <strong>${esc(q.stem)}</strong> → 答案：<strong>${q.answer.join("")}</strong>（${esc(q.explain)}）</div>`).join("");
      blocks.push(`<div class="a4-box"><h4>五、 个人笔试错题清零本（${wrongQs.length}题）</h4>${wHtml}</div>`);
    }
  }
  if (App.a4Checks.notes) {
    const notes = App.state.custom_notes || [];
    if (notes.length) {
      const nHtml = notes.map(n => `<div>• <strong>[${esc(n.category)}] ${esc(n.title)}</strong>：${esc(n.content)}</div>`).join("");
      blocks.push(`<div class="a4-box"><h4>六、 训练营导师点评与复盘随手记</h4>${nHtml}</div>`);
    }
  }
  return `
    <div class="a4-preview">
      <div style="display:flex;justify-content:space-between;align-items:baseline;border-bottom:2px solid var(--fg);padding-bottom:6px;margin-bottom:12px;">
        <strong style="font-size:16px;">辅导员素质能力大赛封闭候考室 A4 纸质速查手册</strong>
        <span style="font-size:12px;color:var(--muted-fg);">${esc(getDisplaySignature())}</span>
      </div>
      <div class="a4-columns">${blocks.join("")}</div>
    </div>
  `;
}

function renderPrintRoot() {
  const pr = document.getElementById("printSheetRoot");
  if (pr) pr.innerHTML = buildA4Html();
}

function renderA4AndNotes(root) {
  const notes = (App.state.custom_notes || []).filter(matchQuery);
  const noteCards = notes.map(n => `
    <article class="card">
      <div class="card-head">
        <div>
          <span class="badge badge-brand">${esc(n.category)}</span>
          <span class="badge tabular-nums">${esc(n.updated_at || "")}</span>
          <h3 class="card-title">${esc(n.title)}</h3>
        </div>
        <div class="card-actions">
          <button type="button" class="btn btn-sm" onclick="openNoteModal('${esc(n.id)}')">编辑</button>
          <button type="button" class="btn btn-sm btn-danger" onclick="deleteNote('${esc(n.id)}')">删除</button>
        </div>
      </div>
      <div style="margin-top:8px;white-space:pre-line;font-size:13.5px;">${esc(n.content)}</div>
    </article>
  `).join("");

  const chk = (key, label) => `
    <label class="badge" style="cursor:pointer;padding:4px 10px;">
      <input type="checkbox" ${App.a4Checks[key] ? "checked" : ""} onchange="App.a4Checks['${key}']=this.checked;renderCurrentTab()" />
      ${label}
    </label>
  `;

  root.innerHTML = `
    <div class="section-bar">
      <div class="section-title-row">
        <h2 class="section-title">训练营复盘卡片与封闭候考室 A4 手册</h2>
        <span class="badge tabular-nums">${notes.length} 条复盘</span>
        <div class="info-wrap" id="a4InfoWrap">
          <button type="button" class="info-btn" aria-label="候考打印与Markdown同步说明" onclick="toggleInfo('a4InfoWrap', event)">i</button>
          <div class="info-popover">
            <strong>双向同步与候考打印</strong><br />
            1. 新增或修改的复盘卡片自动同步至 <code>01_结构化知识素材库/06_训练营新增复盘笔记.md</code>。<br />
            2. 点击“打印 A4 速查手册”将自动隐藏网页导航栏，输出双栏紧凑 A4 纸质版供封闭候考室翻阅。
          </div>
        </div>
      </div>
      <div class="brand-group">
        <button type="button" class="btn btn-sm" onclick="openNoteModal()">+ 新增复盘卡片</button>
        <button type="button" class="btn btn-primary btn-sm" onclick="window.print()">打印 A4 速查手册</button>
      </div>
    </div>

    <div class="cards-stack" style="margin-bottom:18px;">${noteCards}</div>

    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;align-items:center;">
      <strong style="font-size:13px;">A4 打印模块勾选：</strong>
      ${chk("numbers", "必背数字法条")}
      ${chk("dlmu", "海大党代会与个人实绩")}
      ${chk("y2027", "2027大年时间节点")}
      ${chk("starred", "星标案例与谈心")}
      ${chk("wrong", "当前错题本")}
      ${chk("notes", "训练营复盘笔记")}
    </div>
    ${buildA4Html()}
  `;
}

/* ==================== 7. 新增/编辑弹窗保存逻辑 ==================== */
function openNoteModal(noteId) {
  const note = noteId ? (App.state.custom_notes || []).find(n => n.id === noteId) : null;
  document.getElementById("modalTitle").textContent = note ? "编辑训练营复盘卡片" : "新增训练营复盘卡片";
  document.getElementById("editMode").value = "note";
  document.getElementById("editId").value = note ? note.id : "";
  document.getElementById("editCategory").value = note ? note.category : "导师点评复盘";
  document.getElementById("editCardTitle").value = note ? note.title : "";
  document.getElementById("editContentLabel").textContent = "复盘核心要点与答题金句";
  document.getElementById("editContent").value = note ? note.content : "";
  document.getElementById("editExtraWrap").style.display = "none";
  document.getElementById("editorModal").classList.add("open");
}

function openCardEditModal(kind, id) {
  const bucket = kind === "policy" ? App.kb.policies : kind === "case" ? App.kb.cases : App.kb.talks;
  const item = (bucket || []).find(x => x.id === id);
  if (!item) return;
  document.getElementById("editMode").value = kind;
  document.getElementById("editId").value = item.id;
  document.getElementById("editCategory").value = item.category || "";
  document.getElementById("editCardTitle").value = item.title || "";
  document.getElementById("editExtraWrap").style.display = "flex";

  if (kind === "policy") {
    document.getElementById("modalTitle").textContent = "修订政策与校情背诵卡（用 [[词]] 标记挖空）";
    document.getElementById("editContentLabel").textContent = "背诵正文（支持 [[挖空关键词]]）";
    document.getElementById("editContent").value = item.content || "";
    document.getElementById("editExtraLabel").textContent = "赛场嵌入场景";
    document.getElementById("editExtra").value = item.application || "";
  } else if (kind === "case") {
    document.getElementById("modalTitle").textContent = "修订案例研讨拆解卡";
    document.getElementById("editContentLabel").textContent = "B角四步破局实招（每行一步）";
    document.getElementById("editContent").value = (item.b_solution || []).join("\n");
    document.getElementById("editExtraLabel").textContent = "海大与个人实战迁移亮点";
    document.getElementById("editExtra").value = item.dlmu_hook || "";
  } else if (kind === "talk") {
    document.getElementById("modalTitle").textContent = "修订谈心谈话情景卡";
    document.getElementById("editContentLabel").textContent = "四阶推进话术（每行一阶）";
    document.getElementById("editContent").value = (item.stages || []).join("\n");
    document.getElementById("editExtraLabel").textContent = "赛后1分钟理论总结模板";
    document.getElementById("editExtra").value = item.summary_template || "";
  }
  document.getElementById("editorModal").classList.add("open");
}

function closeModal(id) {
  const m = document.getElementById(id);
  if (m) m.classList.remove("open");
}

async function submitEditorForm(ev) {
  ev.preventDefault();
  const mode = document.getElementById("editMode").value;
  const id = document.getElementById("editId").value;
  const category = document.getElementById("editCategory").value.trim();
  const title = document.getElementById("editCardTitle").value.trim();
  const content = document.getElementById("editContent").value.trim();
  const extra = document.getElementById("editExtra").value.trim();

  if (mode === "note") {
    if (App.staticMode) {
      const notes = Array.isArray(App.state.custom_notes) ? App.state.custom_notes.slice() : [];
      const ts = new Date().toISOString().slice(0, 16).replace("T", " ");
      const existing = notes.find(n => n.id === id);
      if (existing) {
        Object.assign(existing, { category, title, content, updated_at: ts });
      } else {
        notes.unshift({ id: id || `note-${Date.now()}`, category, title, content, updated_at: ts });
      }
      App.state.custom_notes = notes;
      persistStaticState();
      closeModal("editorModal");
      refreshKPIs();
      renderCurrentTab();
      return;
    }
    const res = await fetch(`./api/note?t=${Date.now()}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, category, title, content })
    });
    const data = await res.json();
    if (data.ok) {
      App.state.custom_notes = data.custom_notes;
      persistStaticState();
      closeModal("editorModal");
      refreshKPIs();
      renderCurrentTab();
    }
    return;
  }

  const cardPatch = { id, category, title };
  if (mode === "policy") {
    cardPatch.content = content;
    cardPatch.application = extra;
  } else if (mode === "case") {
    cardPatch.b_solution = content.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    cardPatch.dlmu_hook = extra;
  } else if (mode === "talk") {
    cardPatch.stages = content.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    cardPatch.summary_template = extra;
  }

  if (App.staticMode) {
    const edits = getStoredCardEdits();
    if (!edits[mode]) edits[mode] = {};
    edits[mode][id] = cardPatch;
    try {
      localStorage.setItem(STATIC_EDITS_KEY, JSON.stringify(edits));
    } catch (_) {}
    applyStoredCardEdits();
    closeModal("editorModal");
    refreshKPIs();
    renderCurrentTab();
    return;
  }

  const res = await fetch(`./api/card/edit?t=${Date.now()}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: mode, card: cardPatch })
  });
  const data = await res.json();
  if (data.ok) {
    App.kb = data.kb;
    closeModal("editorModal");
    refreshKPIs();
    renderCurrentTab();
  }
}

async function deleteNote(id) {
  if (App.staticMode) {
    App.state.custom_notes = (App.state.custom_notes || []).filter(n => n.id !== id);
    persistStaticState();
    refreshKPIs();
    renderCurrentTab();
    return;
  }
  const res = await fetch(`./api/note/delete?t=${Date.now()}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id })
  });
  const data = await res.json();
  if (data.ok) {
    App.state.custom_notes = data.custom_notes;
    persistStaticState();
    refreshKPIs();
    renderCurrentTab();
  }
}

document.addEventListener("DOMContentLoaded", () => {
  initTheme();
  updateTimerUI();
  loadAllData();
});
