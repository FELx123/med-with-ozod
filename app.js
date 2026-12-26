const STORAGE_KEY = "medpulse-v1";
const BRAND_NAME = "MedPulse";
const DEFAULT_STATE = {
  settings: { language: "uz", theme: "night", font: "medium", autoNext: true, wakeLock: false, fullscreen: false, goal: 20 },
  profile: { name: "Ozod", username: "student" },
  xp: 0,
  balance: 650,
  favorites: [],
  purchases: [],
  answered: {},
  activity: []
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHTML = value => String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const localDate = (date = new Date()) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

function readState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return structuredClone(DEFAULT_STATE);
    return {
      ...structuredClone(DEFAULT_STATE),
      ...saved,
      settings: { ...DEFAULT_STATE.settings, ...(saved.settings || {}) },
      profile: { ...DEFAULT_STATE.profile, ...(saved.profile || {}) },
      favorites: Array.isArray(saved.favorites) ? saved.favorites : [],
      purchases: Array.isArray(saved.purchases) ? saved.purchases : [],
      answered: saved.answered && typeof saved.answered === "object" ? saved.answered : {},
      activity: Array.isArray(saved.activity) ? saved.activity : []
    };
  } catch (error) {
    console.warn("MedPulse local data could not be read; starting with defaults.", error);
    return structuredClone(DEFAULT_STATE);
  }
}

  function syncTelegramAuth(state) {
  const tg = window.Telegram?.WebApp;
  const modal = document.getElementById("tg-login-modal");
  const user = tg?.initDataUnsafe?.user;

  if (tg) {
    tg.ready();
    tg.expand();
  }

  if (user) {
    const fullName = [user.first_name, user.last_name].filter(Boolean).join(" ").trim();
    state.profile = {
      ...(state.profile || {}),
      id: user.id,
      name: fullName || state.profile?.name || "Student",
      username: user.username ? `@${user.username}` : (state.profile?.username || "student")
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    if (modal) modal.style.display = "none";
  } else if (modal) {
    modal.style.display = "flex";
  }
}

syncTelegramAuth(state);
const state = readState();
let subjects = [];
let translations = {};
let activeView = "tests";
let activeFilter = "all";
let quiz = null;
let timerInterval = null;
let autoNextTimeout = null;
let wakeLockSentinel = null;

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  renderHeader();
  renderDailyProgress();
}

function t(key) {
  return translations[state.settings.language]?.[key] || translations.uz?.[key] || key;
}

function applyTranslations() {
  document.documentElement.lang = state.settings.language;
  $$("[data-i18n]").forEach(node => {
    const value = t(node.dataset.i18n);
    if (node.dataset.i18n === "welcomeTitle") {
      node.textContent = value;
      const period = document.createElement("span");
      period.className = "accent-period";
      period.textContent = ".";
      node.append(period);
    } else {
      node.textContent = value;
    }
  });
  $$("[data-i18n-placeholder]").forEach(node => { node.placeholder = t(node.dataset.i18nPlaceholder); });
  $$("[data-language]").forEach(button => button.classList.toggle("selected", button.dataset.language === state.settings.language));
}

function renderHeader() {
  $("[data-brand]").textContent = BRAND_NAME;
  $("#header-xp").textContent = `${state.xp} XP`;
  $("#header-balance").textContent = `${state.balance.toLocaleString()} so‘m`;
  const streak = getStreak();
  $("#header-streak").textContent = `${streak} ${state.settings.language === "en" ? "days" : state.settings.language === "ru" ? "дн." : "kun"}`;
  const initials = (state.profile.name.trim()[0] || "M").toUpperCase();
  $("#avatar-initial").textContent = initials;
  $("#profile-name").textContent = state.profile.name;
  $("#profile-handle").textContent = `@${state.profile.username}`;
  $("#today-label").textContent = new Intl.DateTimeFormat(state.settings.language === "uz" ? "uz-UZ" : state.settings.language, { weekday: "short", day: "numeric", month: "short" }).format(new Date());
}

function getTodayActivity() {
  return state.activity.find(entry => entry.date === localDate()) || { date: localDate(), count: 0, xp: 0 };
}

function getStreak() {
  const dates = new Set(state.activity.filter(entry => entry.count > 0).map(entry => entry.date));
  let cursor = new Date();
  if (!dates.has(localDate(cursor))) cursor.setDate(cursor.getDate() - 1);
  let days = 0;
  while (dates.has(localDate(cursor))) {
    days++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return days;
}

function renderDailyProgress() {
  if (!$("#daily-progress-bar")) return;
  const todayCount = getTodayActivity().count;
  const goal = Number(state.settings.goal) || 20;
  const percent = Math.min(100, Math.round(todayCount / goal * 100));
  $("#daily-progress-bar").style.width = `${percent}%`;
  $("#daily-progress-text").textContent = `${todayCount} / ${goal}`;
  $("#goal-caption").textContent = t("dailyGoalCaption");
  const holiday = state.settings.theme === "holiday";
  $("#hero-card").classList.toggle("holiday-banner", holiday);
  $("#hero-kicker").textContent = holiday ? "MEDPULSE · WINTER EDITION" : "MEDPULSE · DAILY";
  $("#hero-title").innerHTML = holiday ? `${escapeHTML(t("holidayBanner"))}<br />✦` : "Har bir savol —<br />yangi imkoniyat.";
  $("#hero-description").textContent = holiday
    ? "Bayram kayfiyatida bilimlaringizni charxlang. Har bir to‘g‘ri javob — yana bir yutuq."
    : "Bugun bilimingizga vaqt ajrating. Kichik qadamlar katta marraga olib boradi.";
}

function allQuestions(subject) {
  return subject.modules.flatMap(module => module.questions.map(question => ({ ...question, moduleName: module.name, moduleId: module.id, subjectId: subject.id })));
}

function isUnlocked(subject) {
  return !subject.locked || state.purchases.includes(subject.id);
}

function renderCatalog() {
  const query = $("#catalog-search").value.trim().toLocaleLowerCase();
  const filtered = subjects.filter(subject => {
    const matchFilter = activeFilter === "all" || subject.difficulty === activeFilter;
    const text = `${subject.title} ${subject.subtitle} ${subject.modules.map(module => module.name).join(" ")}`.toLocaleLowerCase();
    return matchFilter && text.includes(query) && isUnlocked(subject);
  });
  $("#module-grid").innerHTML = filtered.length ? filtered.map(subject => {
    const list = allQuestions(subject);
    const progress = list.filter(question => Object.hasOwn(state.answered, question.id)).length;
    const percent = list.length ? Math.round(progress / list.length * 100) : 0;
    return `<article class="module-card">
      <div class="module-top"><span class="subject-icon ${escapeHTML(subject.color)}">${escapeHTML(subject.icon)}</span><button class="favorite-toggle ${state.favorites.includes(`subject:${subject.id}`) ? "active" : ""}" data-action="favorite-subject" data-id="${escapeHTML(subject.id)}" aria-label="${t("favorite")}">${state.favorites.includes(`subject:${subject.id}`) ? "♥" : "♡"}</button></div>
      <h3>${escapeHTML(subject.title)}</h3><p class="module-subtitle">${escapeHTML(subject.subtitle)}</p>
      <div class="module-meta"><span class="difficulty-tag ${escapeHTML(subject.difficulty)}">${t(subject.difficulty)}</span><span>✦ ${subject.xp} XP</span><span>· ${list.length} ${t("questions")}</span></div>
      <div class="module-progress"><div class="module-progress-row"><span>${t("completed")}</span><strong>${progress}/${list.length}</strong></div><div class="progress-track"><span style="width:${percent}%"></span></div></div>
      <div class="card-actions"><button class="action-button primary" data-action="start-quiz" data-id="${escapeHTML(subject.id)}">${t("start")} <span>→</span></button><button class="action-button secondary" data-action="review-subject" data-id="${escapeHTML(subject.id)}">${t("review")} <span>→</span></button></div>
    </article>`;
  }).join("") : `<div class="empty-state" style="grid-column:1/-1"><div class="empty-icon">⌕</div><p>${t("noResults")}</p></div>`;
}

function setView(view) {
  activeView = view;
  $$(".view-panel").forEach(panel => panel.classList.toggle("active", panel.dataset.panel === view));
  $$(".nav-item").forEach(button => button.classList.toggle("active", button.dataset.view === view));
  if (view === "favorites") renderFavorites();
  if (view === "market") renderMarket();
  if (view === "purchases") renderPurchases();
  if (view === "stats") renderStats();
  if (view === "profile") renderProfile();
  closeDrawer();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function pageHeading(title, description = "") {
  return `<div class="page-heading"><div><h1>${escapeHTML(title)}</h1>${description ? `<p>${escapeHTML(description)}</p>` : ""}</div></div>`;
}

function renderFavorites() {
  const savedQuestions = [];
  for (const subject of subjects) {
    for (const question of allQuestions(subject)) {
      if (state.favorites.includes(question.id)) savedQuestions.push({ ...question, subjectTitle: subject.title });
    }
  }
  const savedSubjects = subjects.filter(subject => state.favorites.includes(`subject:${subject.id}`));
  const panel = $("#view-favorites");
  panel.innerHTML = `${pageHeading(t("favoritesTitle"))}
    ${savedSubjects.length ? `<div class="module-grid">${savedSubjects.map(subject => `<article class="module-card"><div class="module-top"><span class="subject-icon ${escapeHTML(subject.color)}">${escapeHTML(subject.icon)}</span><button class="favorite-toggle active" data-action="favorite-subject" data-id="${escapeHTML(subject.id)}">♥</button></div><h3>${escapeHTML(subject.title)}</h3><p class="module-subtitle">${escapeHTML(subject.subtitle)}</p><div class="card-actions"><button class="action-button primary" data-action="start-quiz" data-id="${escapeHTML(subject.id)}">${t("start")} →</button></div></article>`).join("")}</div>` : ""}
    ${savedQuestions.length ? savedQuestions.map(question => `<article class="question-card"><p>${escapeHTML(question.question)}</p><small>${escapeHTML(question.subjectTitle)} · ${escapeHTML(question.moduleName)}</small><div class="card-actions"><button class="action-button secondary" data-action="remove-favorite" data-id="${escapeHTML(question.id)}">${t("unfavorite")}</button></div></article>`).join("") : ""}
    ${!savedQuestions.length && !savedSubjects.length ? `<div class="empty-state"><div class="empty-icon">♡</div><p>${t("emptyFavorites")}</p></div>` : ""}`;
}

function renderMarket() {
  const panel = $("#view-market");
  const locked = subjects.filter(subject => subject.locked);
  panel.innerHTML = `${pageHeading(t("marketTitle"), t("marketText"))}
    <div class="market-grid">${locked.map(subject => {
      const owned = state.purchases.includes(subject.id);
      return `<article class="market-card"><span class="subject-icon ${escapeHTML(subject.color)}">${escapeHTML(subject.icon)}</span><h3>${escapeHTML(subject.title)}</h3><p>${escapeHTML(subject.subtitle)} · ${allQuestions(subject).length} ${t("questions")}</p><div class="market-price">${owned ? t("purchased") : `<span>◈ ${subject.price.toLocaleString()} so‘m</span>`}</div><button class="action-button ${owned ? "secondary" : "primary"}" data-action="buy-subject" data-id="${escapeHTML(subject.id)}" ${owned ? "disabled" : ""}>${owned ? `✓ ${t("purchased")}` : `${t("buy")} →`}</button></article>`;
    }).join("")}</div>`;
}

function renderPurchases() {
  const purchased = subjects.filter(subject => state.purchases.includes(subject.id));
  $("#view-purchases").innerHTML = `${pageHeading(t("yourPurchases"))}
    ${purchased.length ? `<div class="module-grid">${purchased.map(subject => `<article class="module-card"><div class="module-top"><span class="subject-icon ${escapeHTML(subject.color)}">${escapeHTML(subject.icon)}</span><span class="difficulty-tag">${t("unlocked")}</span></div><h3>${escapeHTML(subject.title)}</h3><p class="module-subtitle">${escapeHTML(subject.subtitle)}</p><div class="card-actions"><button class="action-button primary" data-action="start-quiz" data-id="${escapeHTML(subject.id)}">${t("start")} →</button></div></article>`).join("")}</div>` : `<div class="empty-state"><div class="empty-icon">▣</div><p>${t("emptyPurchases")}</p><button class="secondary-button" data-view="market">${t("navMarket")}</button></div>`}`;
}

function renderStats() {
  const today = getTodayActivity();
  const dayLabels = [];
  const entries = [];
  for (let offset = 6; offset >= 0; offset--) {
    const date = new Date();
    date.setDate(date.getDate() - offset);
    const key = localDate(date);
    const entry = state.activity.find(item => item.date === key);
    dayLabels.push(new Intl.DateTimeFormat(state.settings.language === "uz" ? "uz-UZ" : state.settings.language, { weekday: "short" }).format(date));
    entries.push(entry?.count || 0);
  }
  const max = Math.max(state.settings.goal, ...entries, 1);
  $("#view-stats").innerHTML = `${pageHeading(t("statsTitle"))}
    <div class="stat-grid">
      <div class="stat-card"><span>${t("answeredToday")}</span><strong>${today.count}</strong><small>${t("dailyGoalLabel")}: ${state.settings.goal}</small></div>
      <div class="stat-card"><span>${t("totalXp")}</span><strong>${state.xp}</strong><small>✦ MedPulse</small></div>
      <div class="stat-card"><span>${t("currentStreak")}</span><strong>${getStreak()}</strong><small>🔥 ${t("navStats")}</small></div>
    </div>
    <div class="chart-card"><h3>${t("weekProgress")}</h3><div class="chart-bars">${entries.map((count, index) => `<div class="chart-column" title="${count} ${t("questions")}"><i style="height:${Math.max(3, count / max * 100)}%"></i><small>${escapeHTML(dayLabels[index])}</small></div>`).join("")}</div></div>
    <div class="goal-card"><div class="goal-card-head"><strong>${t("dailyGoalLabel")}</strong><span>${today.count} / ${state.settings.goal}</span></div><div class="progress-track"><span style="width:${Math.min(100, today.count / state.settings.goal * 100)}%"></span></div></div>`;
}

function renderProfile() {
  $("#view-profile").innerHTML = `${pageHeading(t("profileTitle"))}
    <div class="profile-form">
      <div class="profile-block-large"><span class="avatar">${escapeHTML((state.profile.name.trim()[0] || "M").toUpperCase())}</span><div><strong>${escapeHTML(state.profile.name)}</strong><p style="margin:3px 0 0;color:var(--muted);font-size:11px">@${escapeHTML(state.profile.username)}</p></div></div>
      <label>${t("name")}<input id="edit-name" maxlength="40" value="${escapeHTML(state.profile.name)}" /></label>
      <label>${t("username")}<input id="edit-username" maxlength="30" value="${escapeHTML(state.profile.username)}" /></label>
      <button class="action-button primary" data-action="save-profile">${t("save")}</button>
      <div class="data-tools"><button data-action="export-data">${t("exportData")}</button><button data-action="import-data">${t("importData")}</button></div>
    </div>`;
}

function startQuiz(subjectId) {
  const subject = subjects.find(item => item.id === subjectId);
  if (!subject || !isUnlocked(subject)) return;
  quiz = { subjectId, questions: allQuestions(subject), index: 0, answers: [], earned: 0, startedAt: Date.now(), mode: "quiz" };
  setView("quiz");
  renderQuiz();
  if (state.settings.wakeLock) requestWakeLock();
}

function reviewSubject(subjectId) {
  const subject = subjects.find(item => item.id === subjectId);
  if (!subject || !isUnlocked(subject)) return;
  quiz = { subjectId, questions: allQuestions(subject), mode: "review" };
  setView("quiz");
  renderQuiz();
}

function renderQuiz() {
  if (!quiz) return;
  const panel = $("#view-quiz");
  const subject = subjects.find(item => item.id === quiz.subjectId);
  if (!subject) return;
  if (quiz.mode === "review") {
    clearInterval(timerInterval);
    const items = quiz.questions.map((question, index) => `<article class="question-card"><small>${escapeHTML(question.moduleName)} · ${index + 1}</small><p style="margin-top:8px">${escapeHTML(question.question)}</p><p style="color:#75d8b4;font-size:11px">✓ ${escapeHTML(question.options[question.answer])}</p><small>${escapeHTML(question.explanation)}</small></article>`).join("");
    panel.innerHTML = `${pageHeading(`${subject.title} · ${t("review")}`)}
      <button class="secondary-button" data-action="go-tests">← ${t("back")}</button>
      <div style="margin-top:15px">${items}</div>
      <button class="action-button primary" data-action="start-quiz" data-id="${escapeHTML(subject.id)}">${t("start")} →</button>`;
    return;
  }
  if (quiz.mode === "result") {
    clearInterval(timerInterval);
    releaseWakeLock();
    panel.innerHTML = `<div class="result-card"><div class="result-medal">${quiz.percent >= 80 ? "🏆" : "✦"}</div><h2>${t("quizComplete")}</h2><p>${escapeHTML(subject.title)}</p><div class="result-score">${quiz.percent}%</div><div class="result-metrics"><div><strong style="color:#67d8b1">${quiz.correct}</strong><span>${t("correct")}</span></div><div><strong style="color:#ff929a">${quiz.incorrect}</strong><span>${t("incorrect")}</span></div><div><strong>${quiz.earned}</strong><span>${t("earned")}</span></div></div><div class="result-actions"><button class="secondary-button" data-action="go-tests">${t("back")}</button><button class="action-button primary" data-action="start-quiz" data-id="${escapeHTML(subject.id)}">${t("restart")} →</button></div></div>`;
    return;
  }

  const question = quiz.questions[quiz.index];
  if (!question) return finishQuiz();
  const selected = quiz.answers[quiz.index];
  const answered = selected !== undefined && selected !== null;
  const favorite = state.favorites.includes(question.id);
  const elapsed = Math.floor((Date.now() - quiz.startedAt) / 1000);
  const elapsedText = `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`;
  panel.innerHTML = `<div class="quiz-header"><div><p class="eyebrow">${escapeHTML(subject.title).toLocaleUpperCase()} · ${escapeHTML(question.moduleName)}</p><h1>${t("navTests")}</h1></div><div class="timer-pill" id="quiz-timer">◷ ${elapsedText}</div></div>
    <div class="quiz-progress"><span style="width:${(quiz.index / quiz.questions.length) * 100}%"></span></div>
    <div class="quiz-question-card"><div class="question-count">${quiz.index + 1} / ${quiz.questions.length} ${t("questions")}</div><h2>${escapeHTML(question.question)}</h2>
      <div class="answer-list">${question.options.map((option, index) => {
        let className = "answer-option";
        if (answered && index === question.answer) className += " correct";
        else if (answered && index === selected) className += " incorrect";
        return `<button class="${className}" data-action="answer" data-index="${index}" ${answered ? "disabled" : ""}><span class="answer-letter">${String.fromCharCode(65 + index)}</span><span>${escapeHTML(option)}</span></button>`;
      }).join("")}</div>
      ${answered ? `<div class="explanation-box"><strong>${t("explanation")}</strong>${escapeHTML(question.explanation)}</div>` : ""}
      <div class="quiz-actions"><button class="action-button favorite-question ${favorite ? "active" : ""}" data-action="toggle-question-favorite" data-id="${escapeHTML(question.id)}">${favorite ? "♥" : "♡"} ${favorite ? t("unfavorite") : t("favorite")}</button>${answered ? `<button class="action-button primary" data-action="next-question">${quiz.index === quiz.questions.length - 1 ? t("finish") : t("next")} →</button>` : ""}</div>
    </div>`;
  clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    const node = $("#quiz-timer");
    if (!node || !quiz || quiz.mode !== "quiz") return;
    const seconds = Math.floor((Date.now() - quiz.startedAt) / 1000);
    node.textContent = `◷ ${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  }, 1000);
}

function recordAnswer(question, selectedIndex, subject) {
  const correct = selectedIndex === question.answer;
  state.answered[question.id] = { correct, date: localDate() };
  const day = getTodayActivity();
  const entry = state.activity.find(item => item.date === day.date);
  if (entry) {
    entry.count += 1;
    if (correct) entry.xp += Math.max(5, Math.round(subject.xp / quiz.questions.length));
  } else {
    state.activity.push({ date: day.date, count: 1, xp: correct ? Math.max(5, Math.round(subject.xp / quiz.questions.length)) : 0 });
  }
  if (correct) {
    const earned = Math.max(5, Math.round(subject.xp / quiz.questions.length));
    state.xp += earned;
    state.balance += 10;
    quiz.earned = (quiz.earned || 0) + earned;
  }
  saveState();
  return correct;
}

function answerQuestion(optionIndex) {
  if (!quiz || quiz.mode !== "quiz" || quiz.answers[quiz.index] !== undefined) return;
  const question = quiz.questions[quiz.index];
  const subject = subjects.find(item => item.id === quiz.subjectId);
  quiz.answers[quiz.index] = optionIndex;
  recordAnswer(question, optionIndex, subject);
  renderQuiz();
  if (state.settings.autoNext) {
    autoNextTimeout = setTimeout(() => {
      if (quiz?.mode === "quiz" && quiz.answers[quiz.index] !== undefined) advanceQuestion();
    }, 1400);
  }
}

function advanceQuestion() {
  clearTimeout(autoNextTimeout);
  if (!quiz || quiz.mode !== "quiz") return;
  if (quiz.index + 1 >= quiz.questions.length) {
    finishQuiz();
    return;
  }
  quiz.index++;
  renderQuiz();
}

function finishQuiz() {
  if (!quiz) return;
  clearInterval(timerInterval);
  clearTimeout(autoNextTimeout);
  const correct = quiz.answers.filter((answer, index) => answer === quiz.questions[index].answer).length;
  quiz.correct = correct;
  quiz.incorrect = quiz.questions.length - correct;
  quiz.percent = Math.round(correct / quiz.questions.length * 100);
  quiz.mode = "result";
  renderQuiz();
  renderCatalog();
  showToast(t("quizComplete"));
}

function toggleFavorite(id) {
  const index = state.favorites.indexOf(id);
  if (index >= 0) state.favorites.splice(index, 1);
  else state.favorites.push(id);
  saveState();
  if (activeView === "tests") renderCatalog();
  if (activeView === "favorites") renderFavorites();
  if (activeView === "quiz") renderQuiz();
}

function buySubject(id) {
  const subject = subjects.find(item => item.id === id);
  if (!subject || state.purchases.includes(id)) return;
  if (state.balance < subject.price) {
    showToast(t("toastNoFunds"));
    return;
  }
  state.balance -= subject.price;
  state.purchases.push(id);
  saveState();
  renderMarket();
  renderCatalog();
  showToast(t("toastBought"));
}

function showToast(message) {
  const region = $("#toast-region");
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = message;
  region.append(toast);
  setTimeout(() => toast.remove(), 2400);
}

function syncSettingsUI() {
  document.body.dataset.theme = state.settings.theme;
  const fontScale = { small: ".92", medium: "1", large: "1.1" }[state.settings.font] || "1";
  document.documentElement.style.setProperty("--font-scale", fontScale);
  $$("[data-theme]").forEach(button => button.classList.toggle("selected", button.dataset.theme === state.settings.theme));
  $$("[data-font]").forEach(button => button.classList.toggle("selected", button.dataset.font === state.settings.font));
  $$("[data-goal]").forEach(button => button.classList.toggle("selected", Number(button.dataset.goal) === Number(state.settings.goal)));
  $("#auto-next").checked = Boolean(state.settings.autoNext);
  $("#wake-lock").checked = Boolean(state.settings.wakeLock);
  $("#fullscreen-setting").checked = Boolean(state.settings.fullscreen);
}

async function requestWakeLock() {
  if (!("wakeLock" in navigator)) {
    showToast(state.settings.language === "en" ? "Screen Wake Lock is not supported in this browser." : state.settings.language === "ru" ? "Браузер не поддерживает Wake Lock." : "Brauzeringiz ekran qulfini saqlashni qo‘llab-quvvatlamaydi.");
    return;
  }
  try {
    wakeLockSentinel = await navigator.wakeLock.request("screen");
    wakeLockSentinel.addEventListener("release", () => { wakeLockSentinel = null; });
  } catch (error) {
    console.warn("Screen Wake Lock could not be acquired.", error);
    showToast(state.settings.language === "en" ? "Screen Wake Lock permission was denied." : state.settings.language === "ru" ? "Не удалось включить Wake Lock." : "Ekran qulfini saqlashga ruxsat berilmadi.");
  }
}

async function releaseWakeLock() {
  if (!wakeLockSentinel) return;
  try { await wakeLockSentinel.release(); } catch (error) { console.warn("Screen Wake Lock release failed.", error); }
  wakeLockSentinel = null;
}

async function toggleFullscreen(enabled) {
  try {
    if (enabled && !document.fullscreenElement) await document.documentElement.requestFullscreen();
    else if (!enabled && document.fullscreenElement) await document.exitFullscreen();
    state.settings.fullscreen = Boolean(document.fullscreenElement);
    $("#fullscreen-setting").checked = state.settings.fullscreen;
    saveState();
  } catch (error) {
    state.settings.fullscreen = false;
    $("#fullscreen-setting").checked = false;
    showToast(state.settings.language === "en" ? "Fullscreen is not available here." : state.settings.language === "ru" ? "Полный экран недоступен." : "To‘liq ekran rejimi mavjud emas.");
  }
}

function exportData() {
  const blob = new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), state }, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "medpulse-data.json";
  link.click();
  URL.revokeObjectURL(url);
}

function importData(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const imported = JSON.parse(String(reader.result));
      const data = imported?.state;
      if (!data || typeof data !== "object" || !data.settings || !data.profile || !Array.isArray(data.favorites) || !Array.isArray(data.purchases) || !data.answered || !Array.isArray(data.activity)) throw new Error("Invalid MedPulse JSON structure.");
      const allowedSubjects = new Set(subjects.map(subject => subject.id));
      state.settings = { ...DEFAULT_STATE.settings, ...data.settings };
      state.profile = { name: String(data.profile.name || "Ozod").slice(0, 40), username: String(data.profile.username || "student").replace(/^@/, "").slice(0, 30) };
      state.xp = Math.max(0, Number(data.xp) || 0);
      state.balance = Math.max(0, Number(data.balance) || 0);
      state.favorites = data.favorites.filter(item => typeof item === "string");
      state.purchases = data.purchases.filter(item => allowedSubjects.has(item));
      state.answered = data.answered && typeof data.answered === "object" ? data.answered : {};
      state.activity = data.activity.filter(item => item && /^\d{4}-\d{2}-\d{2}$/.test(item.date) && Number.isFinite(Number(item.count)));
      saveState();
      applyTranslations();
      syncSettingsUI();
      renderHeader();
      setView("profile");
      showToast(t("toastSaved"));
    } catch (error) {
      console.error("Could not import MedPulse data.", error);
      showToast(state.settings.language === "en" ? "Invalid or unsupported JSON file." : state.settings.language === "ru" ? "Некорректный JSON-файл." : "JSON fayl noto‘g‘ri yoki mos emas.");
    }
  };
  reader.onerror = () => showToast("Faylni o‘qib bo‘lmadi.");
  reader.readAsText(file);
}

function openDrawer() {
  $("#sidebar").classList.add("open");
  $("#drawer-scrim").classList.add("open");
}
function closeDrawer() {
  $("#sidebar").classList.remove("open");
  $("#drawer-scrim").classList.remove("open");
}

function wireEvents() {
  document.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.dataset.view) { setView(button.dataset.view); return; }
    if (button.dataset.action) {
      const { action, id } = button.dataset;
      if (action === "start-quiz") startQuiz(id);
      if (action === "review-subject") reviewSubject(id);
      if (action === "answer") answerQuestion(Number(button.dataset.index));
      if (action === "next-question") advanceQuestion();
      if (action === "toggle-question-favorite" || action === "remove-favorite") toggleFavorite(id);
      if (action === "favorite-subject") toggleFavorite(`subject:${id}`);
      if (action === "buy-subject") buySubject(id);
      if (action === "go-tests") { quiz = null; setView("tests"); }
      if (action === "save-profile") {
        const name = $("#edit-name").value.trim();
        const username = $("#edit-username").value.trim().replace(/^@/, "");
        if (!name || !username) { showToast(state.settings.language === "en" ? "Name and username are required." : state.settings.language === "ru" ? "Введите имя и имя пользователя." : "Ism va foydalanuvchi nomini kiriting."); return; }
        state.profile = { name: name.slice(0, 40), username: username.slice(0, 30) };
        saveState(); renderProfile(); showToast(t("toastSaved"));
      }
      if (action === "export-data") exportData();
      if (action === "import-data") $("#import-file").click();
      return;
    }
    if (button.dataset.theme) {
      state.settings.theme = button.dataset.theme;
      syncSettingsUI(); saveState(); renderDailyProgress();
    }
    if (button.dataset.font) { state.settings.font = button.dataset.font; syncSettingsUI(); saveState(); }
    if (button.dataset.goal) { state.settings.goal = Number(button.dataset.goal); syncSettingsUI(); saveState(); renderStats(); }
    if (button.dataset.language) {
      state.settings.language = button.dataset.language;
      applyTranslations(); syncSettingsUI(); saveState(); renderHeader(); renderCatalog();
      if (activeView !== "tests") setView(activeView);
    }
  });

  $("#catalog-search").addEventListener("input", renderCatalog);
  $("#difficulty-filters").addEventListener("click", event => {
    const button = event.target.closest("[data-filter]");
    if (!button) return;
    activeFilter = button.dataset.filter;
    $$(".filter-button").forEach(item => item.classList.toggle("selected", item === button));
    renderCatalog();
  });
  $("#menu-open").addEventListener("click", openDrawer);
  $("#menu-close").addEventListener("click", closeDrawer);
  $("#drawer-scrim").addEventListener("click", closeDrawer);
  $("#brand-home").addEventListener("click", () => setView("tests"));
  $("#fullscreen-toggle").addEventListener("click", () => toggleFullscreen(!document.fullscreenElement));
  $("#auto-next").addEventListener("change", event => { state.settings.autoNext = event.target.checked; saveState(); });
  $("#wake-lock").addEventListener("change", event => {
    state.settings.wakeLock = event.target.checked;
    if (state.settings.wakeLock && quiz?.mode === "quiz") requestWakeLock();
    if (!state.settings.wakeLock) releaseWakeLock();
    saveState();
  });
  $("#fullscreen-setting").addEventListener("change", event => toggleFullscreen(event.target.checked));
  $("#import-file").addEventListener("change", event => {
    if (event.target.files?.[0]) importData(event.target.files[0]);
    event.target.value = "";
  });
  document.addEventListener("fullscreenchange", () => {
    state.settings.fullscreen = Boolean(document.fullscreenElement);
    $("#fullscreen-setting").checked = state.settings.fullscreen;
    saveState();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.settings.wakeLock && quiz?.mode === "quiz" && !wakeLockSentinel) requestWakeLock();
  });
}

async function init() {
  try {
    const [questionResponse, languageResponse] = await Promise.all([fetch("./data/questions.json"), fetch("./data/i18n.json")]);
    if (!questionResponse.ok || !languageResponse.ok) throw new Error("Static data files could not be loaded.");
    [subjects, translations] = await Promise.all([questionResponse.json(), languageResponse.json()]);
  } catch (error) {
    console.error("MedPulse could not load its content.", error);
    $("#module-grid").innerHTML = `<div class="empty-state" style="grid-column:1/-1"><div class="empty-icon">!</div><p>Ma’lumotlarni yuklab bo‘lmadi. Sahifani yangilang yoki local server orqali ishga tushiring.</p></div>`;
    return;
  }
  applyTranslations();
  syncSettingsUI();
  renderHeader();
  renderDailyProgress();
  renderCatalog();
  wireEvents();
}

init();
