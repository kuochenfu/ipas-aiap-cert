import { getOfficialDoc } from "./data/official";
import { renderOfficialDesk, renderOfficialDoc } from "./ui/official";
import { emptyOfficialRun, officialRemaining, readOfficialRun, toggleOfficialAnswer, writeOfficialRun } from "./state/officialPractice";
import { studyVisualText } from "./domain/studyVisuals";
import "./styles.css";
import "./readerLayout.css";
import "./lecture.css";
import {
  renderHome, renderCert, renderLevel, renderModePicker, renderQuestion, renderResult,
  renderStudyIndex, renderStudyReader, renderAbbrHits, listStudyNodes, parseStudyPageKey, studyPageKey,
  renderTopicStats,
  renderPaperPicker, renderExamPaper, renderExamReview, renderDrillEmpty,
  renderStudyLoading, renderConfirmDialog,
} from "./ui/render";
import type { ConfirmDialogView, NodePractice, StudyPageRef } from "./ui/render";
import { getSubject } from "./domain/catalog";
import { getQuestions } from "./data/index";
import { isTopicClassified, practiceTotal, topicMatchesGuideCode } from "./domain/assessmentTopics";
import { examRules, scoreExam, topicStats, topicSummary, type AnswerState } from "./domain/exam";
import { buildDiagnostics, hasQuestionMeta } from "./domain/diagnostics";
import { buildAttempt } from "./state/attempt";
import { buildMockPaper, PAPER_COUNT } from "./state/mockPapers";
import {
  addMiss, loadConfidenceMode, loadMisses, loadReadNodes, loadStudyLast, removeMiss, saveConfidenceMode,
  saveStudyLast, toggleReadNode,
} from "./state/storage";
import {
  restoreDrill, parseJumpTarget, drillMatches, filteredDrillIndices, drillFilterTarget,
  practiceProgressKey, recordAnswer,
  type AnswerRecords, type Confidence, type DrillContext, type DrillFilter,
} from "./domain/drill";
import { loadDrillProgress, saveDrillProgress, clearDrillProgress } from "./state/drillProgress";
import type { ChoiceId, Question } from "./data/types";
import type { Cert, Level } from "./data/types";
import type { StudyNoteSection, StudyNotesBySubject } from "./data/types";
import type { CodeSheet } from "./data/codeSheet.types";
import type { AbbrEntry, DrillCounts } from "./ui/render";
import { hasResumableProgress, resumePoint, splitForSpeech, type SpeechProgress } from "./ui/speechChunks";

type View = "home" | "cert" | "level" | "mode" | "paper" | "play" | "result" | "review" | "study" | "topics" | "official-list" | "official-doc";
type Mode = "exam" | "drill";
type Bank = "main" | "practice";
// 模式選單的點擊 token：practice 實際上是 mode=drill + bank=practice。
type ModeToken = "exam" | "drill" | "practice";

type Session = {
  view: View;
  cert: Cert;
  level: Level;
  subjectId: string;
  officialScope?: string;
  officialId?: string;
  officialReviewOnly?: boolean;
  officialReturn?: "home" | "mode";
  mode: Mode;
  bank: Bank;               // drill 的題庫來源：原題庫或新題庫
  /** 刷題限定在某個評鑑節點（從學習主題頁的「練這個節點」進來時設定）。 */
  topicScope?: string;
  paperIndex: number;       // exam：第幾份試卷（0-based）
  questions: Question[];
  answers: AnswerState;
  /** 逐題作答歷程（時間、次數、信心）。只有刷題會累積。 */
  records: AnswerRecords;
  /** 校準模式：作答前先標記信心。使用者可關，關掉時完全不出現。 */
  confidenceMode: boolean;
  /** 本題已標記、但還沒作答的信心；作答後即消耗掉。 */
  pendingConfidence?: Confidence;
  index: number;
  reveal: boolean;          // drill：作答即揭曉；exam：交卷後 review 才揭曉
  deadline: number | null;  // exam 計時用 timestamp（ms）
  drillFilter: DrillFilter;
  /** 學習主題頁正在看的證照。 */
  studyCert: Cert;
  /** 學習主題頁打開的閱讀器頁面；沒有時顯示索引。 */
  studyPage?: StudyPageRef;
  /** 索引頁的搜尋字，回到索引時還原。 */
  studyQuery: string;
  /** 一次性：從搜尋結果點進閱讀器時要標出的字，渲染後即清掉，之後換節不再標。 */
  studyHighlight?: string;
  /** 從閱讀器進「練這一節」前的捲動位置，結束刷題回來時還原。 */
  studyScrollY?: number;
};

type PracticeModule = typeof import("./data/practice");

const app = document.querySelector<HTMLDivElement>("#app")!;
let session: Session = blankSession();
let timerId: number | null = null;
let officialTimer: number | null = null;
type StudyContent = {
  notes: StudyNotesBySubject;
  overviews: Partial<Record<Cert, StudyNoteSection[]>>;
  abbreviations: Partial<Record<Cert, AbbrEntry[]>>;
  codeSheets: Record<string, CodeSheet>;
};
let studyNotesCache: StudyContent | null = null;
let studyNotesPromise: Promise<StudyContent> | null = null;
// 新題庫（200 題）獨立成自己的 chunk，只有進入初級科目的模式選單或實際開始練習時才載入。
let practiceCache: PracticeModule | null = null;
let practicePromise: Promise<PracticeModule> | null = null;
// 錯題本（模擬考錯題）在進入刷題時讀取的快照，供「錯題」篩選器使用。
let sessionMisses: ReadonlySet<string> = new Set();
let ttsRate = 1;
let activeTtsButton: HTMLButtonElement | null = null;
let activeUtterance: SpeechSynthesisUtterance | null = null;

function blankSession(): Session {
  return {
    view: "home", cert: "aiap", level: "junior", subjectId: "", mode: "exam", bank: "main",
    topicScope: undefined, paperIndex: 0,
    questions: [], answers: {}, records: {}, confidenceMode: loadConfidenceMode(),
    pendingConfidence: undefined,
    index: 0, reveal: false, deadline: null, drillFilter: "all",
    studyCert: loadStudyLast().cert ?? "aiap", studyPage: undefined, studyQuery: "",
  };
}

function timeText(): string {
  if (session.deadline === null) return "";
  const remain = Math.max(0, Math.floor((session.deadline - Date.now()) / 1000));
  const m = String(Math.floor(remain / 60)).padStart(2, "0");
  const s = String(remain % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function answeredCount(): number {
  return session.questions.reduce((n, q) => n + (session.answers[q.id] !== undefined ? 1 : 0), 0);
}

// 題庫是否已依評鑑節點分類（節點碼形如 L23303）。未分類的題庫顯示「節點表現」沒有意義，
// 目前初級的原題庫仍是「未分類」，只有新題庫與中級三科的原題庫帶節點碼。
function bankHasTopics(): boolean {
  if (!session.questions.length) return false;
  const coded = session.questions.filter((q) => isTopicClassified(q.topic)).length;
  return coded / session.questions.length > 0.5;
}

function drillCounts(): DrillCounts {
  return session.questions.reduce<DrillCounts>((counts, question) => {
    counts.all += 1;
    if (sessionDrillMatches(question, "unanswered")) counts.unanswered += 1;
    if (sessionDrillMatches(question, "wrong")) counts.wrong += 1;
    if (sessionDrillMatches(question, "recommended")) counts.recommended += 1;
    return counts;
  }, { all: 0, recommended: 0, wrong: 0, unanswered: 0 });
}

// 新題庫的進度與原刷題分開存：同一個 localStorage key 底下，科目 key 加上 :practice 後綴。
function drillProgressKey(): string {
  const base = session.bank === "practice"
    ? practiceProgressKey(session.subjectId)
    : session.subjectId;
  // 節點限定的刷題另存進度，否則會把整科的進度覆寫成只有那幾題。
  return session.topicScope ? `${base}:topic:${session.topicScope}` : base;
}

// 只有刷題存進度；每次作答與換題後寫入。
function persistDrill() {
  if (session.mode !== "drill" || !session.subjectId) return;
  const current = session.questions[session.index];
  if (!current) return;
  const answers: Record<string, ChoiceId> = {};
  for (const [id, choice] of Object.entries(session.answers)) {
    if (choice !== undefined) answers[id] = choice;
  }
  saveDrillProgress(drillProgressKey(), { questionId: current.id, answers, records: session.records });
}

// 以下三個為 src/domain/drill.ts 純函式的 session 綁定版本，方便呼叫端省去傳參。
// 「推薦」篩選需要作答歷程與現在時間，一併收在這個 context 裡。
function drillContext(): DrillContext {
  return { missed: sessionMisses, records: session.records };
}

function sessionDrillMatches(question: Question, filter = session.drillFilter): boolean {
  return drillMatches(question, session.answers, filter, drillContext());
}

function sessionFilteredIndices(filter = session.drillFilter): number[] {
  return filteredDrillIndices(session.questions, session.answers, filter, drillContext());
}

function moveDrill(delta: -1 | 1) {
  const indices = sessionFilteredIndices();
  if (!indices.length) return;
  const currentPosition = indices.indexOf(session.index);
  if (currentPosition >= 0) {
    const nextPosition = Math.min(indices.length - 1, Math.max(0, currentPosition + delta));
    session.index = indices[nextPosition];
  } else {
    const next = delta > 0
      ? indices.find((index) => index > session.index) ?? indices[0]
      : [...indices].reverse().find((index) => index < session.index) ?? indices[indices.length - 1];
    session.index = next;
  }
  session.reveal = revealForCurrent();
  // 信心是「對這一題」下的注，換題就作廢。
  session.pendingConfidence = undefined;
  persistDrill();
  render();
}

function stopTimer() {
  if (timerId !== null) {
    clearInterval(timerId);
    timerId = null;
  }
}

// 剩餘時間的播報門檻（分鐘）。計時器本身刻意不逐秒播報（見 render.ts 的 role="timer"），
// 只在跨過這些門檻時對 .sr-live 寫一次，讓螢幕閱讀器使用者掌握時間又不被每秒打斷。
const TIME_ANNOUNCE_MINUTES = [30, 10, 5, 1];
const LOW_TIME_MS = 5 * 60_000;
let lastAnnouncedMinute: number | null = null;

function announce(message: string) {
  const el = app.querySelector(".sr-live");
  if (el) el.textContent = message;
}

function startTimer() {
  stopTimer();
  lastAnnouncedMinute = null;
  timerId = window.setInterval(() => {
    if (session.deadline !== null && Date.now() >= session.deadline) {
      announce("時間到，已自動交卷。");
      finishExam();
      return;
    }
    const el = app.querySelector(".timer");
    if (el) el.textContent = timeText();
    if (session.deadline === null) return;
    // 最後五分鐘轉成警示色：明眼使用者也需要「該檢查未作答了」的訊號，不只是播報。
    el?.classList.toggle("is-low", session.deadline - Date.now() <= LOW_TIME_MS);
    const remainingMinutes = Math.ceil((session.deadline - Date.now()) / 60_000);
    if (TIME_ANNOUNCE_MINUTES.includes(remainingMinutes) && remainingMinutes !== lastAnnouncedMinute) {
      lastAnnouncedMinute = remainingMinutes;
      announce(`剩餘時間 ${remainingMinutes} 分鐘。`);
    }
  }, 1000);
}

function canSpeak(): boolean {
  return "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
}

function clearTtsButton() {
  if (!activeTtsButton) return;
  activeTtsButton.classList.remove("speaking");
  activeTtsButton.setAttribute("aria-pressed", "false");
  activeTtsButton.setAttribute("title", "朗讀");
  activeTtsButton.setAttribute("aria-label", activeTtsButton.getAttribute("data-tts-label") ?? "朗讀");
  activeTtsButton = null;
}

// 每次開始或停止朗讀都換一個場次編號。cancel() 會讓正在念的那一段觸發 error／end，
// 舊場次的回呼看到編號不符就不再接著念下一段，也不會去動新場次的按鈕。
let ttsSession = 0;

/**
 * 停止朗讀。回傳是否真的取消了正在念（或排隊中）的語音。
 *
 * 只在確實有語音時才 cancel()：WebKit（iOS／macOS Safari）在 cancel() 之後同一刻 speak()，
 * 會把新的 utterance 一起無聲丟掉。原本每次朗讀前都無條件 cancel()，Safari 上因此永遠念不出來。
 */
function stopTts(): boolean {
  ttsSession += 1;
  if (activeUtterance) {
    activeUtterance.onend = null;
    activeUtterance.onerror = null;
    activeUtterance.onboundary = null;
  }
  const synth = canSpeak() ? window.speechSynthesis : null;
  const busy = Boolean(synth && (synth.speaking || synth.pending));
  if (busy) synth!.cancel();
  activeUtterance = null;
  clearTtsButton();
  return busy;
}

// 明確指定語音：優先本機的 zh-TW 語音（線上語音較容易在長文或網路不穩時無聲失敗），其次任何 zh-TW、任何中文。
// 回傳 undefined 時交由瀏覽器依 utterance.lang 自選。
function pickChineseVoice(): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices();
  const isTw = (voice: SpeechSynthesisVoice) => /^zh[-_]TW$/i.test(voice.lang);
  return voices.find((v) => isTw(v) && v.localService)
    ?? voices.find(isTw)
    ?? voices.find((v) => /^zh/i.test(v.lang) && v.localService)
    ?? voices.find((v) => /^zh/i.test(v.lang));
}

// 朗讀進度以節的 DOM 元素為鍵：換頁重繪後元素就換了，舊進度自然失效，不會接到別頁去。
let ttsProgress: SpeechProgress<HTMLElement> | null = null;

function speakChunks(session: number, chunks: string[], index: number, offset = 0) {
  if (session !== ttsSession) return;
  if (index >= chunks.length) {
    // 念完整節：清掉進度，下次從頭。
    ttsProgress = null;
    activeUtterance = null;
    clearTtsButton();
    return;
  }
  if (ttsProgress) {
    ttsProgress.index = index;
    ttsProgress.charIndex = offset;
  }
  const utterance = new SpeechSynthesisUtterance(chunks[index].slice(offset));
  // boundary 的 charIndex 是相對於這次送出的文字，加回 offset 才是段內位置。
  utterance.onboundary = (event) => {
    if (session === ttsSession && ttsProgress) ttsProgress.charIndex = offset + event.charIndex;
  };
  utterance.lang = "zh-TW";
  utterance.rate = ttsRate;
  const voice = pickChineseVoice();
  if (voice) utterance.voice = voice;
  utterance.onend = () => speakChunks(session, chunks, index + 1);
  utterance.onerror = () => {
    if (session !== ttsSession) return;
    activeUtterance = null;
    clearTtsButton();
  };
  // 保留參照：Chrome 會在 utterance 被回收時靜默丟掉 end 事件，排隊就斷了。
  activeUtterance = utterance;
  // Chrome 的語音引擎偶爾停在 paused 狀態，之後 speak() 全部無聲，先 resume() 喚醒；沒暫停就不碰。
  if (window.speechSynthesis.paused) window.speechSynthesis.resume();
  window.speechSynthesis.speak(utterance);
}

function syncTtsRateButtons() {
  app.querySelectorAll<HTMLButtonElement>("[data-tts-rate]").forEach((button) => {
    button.classList.toggle("active", Number(button.dataset.ttsRate) === ttsRate);
  });
}

// iPhone／iPad 的靜音開關會讓網頁朗讀無聲，而網頁偵測不到開關狀態，只能事先提示。
// iPadOS 13 起會以 Macintosh 身分出現，以觸控點數區分。
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

function syncTtsControls() {
  const supported = canSpeak();
  syncTtsRateButtons();
  if (isIOS && supported) {
    app.querySelectorAll<HTMLElement>(".tts-rate").forEach((group) => {
      if (group.querySelector(".tts-hint")) return;
      const hint = document.createElement("p");
      hint.className = "tts-hint";
      hint.textContent = "沒有聲音？iPhone／iPad 在靜音模式下聽不到朗讀，請先關閉側邊的靜音開關。";
      group.append(hint);
    });
  }
  app.querySelectorAll<HTMLButtonElement>("[data-tts-rate]").forEach((button) => {
    button.disabled = !supported;
  });
  app.querySelectorAll<HTMLButtonElement>("[data-tts-section]").forEach((button) => {
    button.disabled = !supported;
    if (!supported) {
      button.setAttribute("title", "此瀏覽器不支援朗讀");
      button.setAttribute("aria-label", "此瀏覽器不支援朗讀");
    }
  });
}

function setTtsRate(rate: number) {
  if (!canSpeak()) return;
  ttsRate = rate;
  syncTtsControls();
  if (activeTtsButton) readStudySection(activeTtsButton, { restart: true });
}

function sectionSpeechText(section: HTMLElement): string {
  const heading = section.querySelector(".study-note-title")?.textContent?.trim() ?? "";
  const details = [...section.querySelectorAll(".note-text")]
    .map((item) => item.textContent?.trim() ?? "")
    .filter(Boolean);
  return [heading, ...details].join("。");
}

function markSpeaking(button: HTMLButtonElement) {
  activeTtsButton = button;
  // 只記第一次的原始標籤（「朗讀 某節」）；之後按鈕可能正標著「從中斷處繼續朗讀」，不能把它當成原始標籤存起來。
  button.dataset.ttsLabel ??= button.getAttribute("aria-label") ?? "朗讀";
  button.classList.add("speaking");
  button.setAttribute("aria-pressed", "true");
  button.setAttribute("title", "停止朗讀");
  button.setAttribute("aria-label", "停止朗讀");
}

function readStudySection(button: HTMLButtonElement, options: { restart?: boolean } = {}) {
  if (!canSpeak()) return;
  if (activeTtsButton === button && !options.restart) {
    // 停止只是中斷：進度保留，按鈕改標「繼續朗讀」，再按從這一段接著念。
    stopTts();
    if (hasResumableProgress(ttsProgress)) {
      button.setAttribute("title", "從中斷處繼續朗讀");
      button.setAttribute("aria-label", "從中斷處繼續朗讀");
    }
    return;
  }

  const section = button.closest<HTMLElement>(".study-note-section");
  if (!section) return;
  // 一節可達數千字，整段送進單一 utterance 會讓 Chrome 無聲卡住（見 speechChunks.ts），改為切段排隊朗讀。
  const chunks = splitForSpeech(sectionSpeechText(section));
  if (chunks.length === 0) return;
  // 同一節（停止後再按、或念到一半改語速）從中斷的那一段接著念；換節或已念完則從頭。
  const start = resumePoint(ttsProgress, section, chunks);

  // 換到別節時，把上一節按鈕的「繼續朗讀」標示還原（它的進度隨之作廢）。
  const previousButton = ttsProgress && ttsProgress.key !== section
    ? ttsProgress.key.querySelector<HTMLButtonElement>("[data-tts-section]")
    : null;
  const cancelled = stopTts();
  if (previousButton) {
    previousButton.setAttribute("title", "朗讀");
    previousButton.setAttribute("aria-label", previousButton.dataset.ttsLabel ?? "朗讀");
  }
  ttsProgress = { key: section, chunks, index: start.index, charIndex: start.offset };
  markSpeaking(button);
  const session = ttsSession;
  // 沒有取消任何語音時（第一次按、或上一節已念完）必須在點擊當下同步 speak()：
  // iOS 要求第一次朗讀直接出自使用者手勢，延後呼叫會被當成自動播放而無聲。
  // 剛 cancel() 過時（換節、改語速）則稍等再念，避開 Safari 吃掉緊接著的 speak()；
  // 此時先前的朗讀已解鎖過音訊，延後呼叫不受手勢限制。
  if (cancelled) window.setTimeout(() => speakChunks(session, chunks, start.index, start.offset), 120);
  else speakChunks(session, chunks, start.index, start.offset);
}

// 筆記模組都是獨立 chunk，只有進入「學習主題」時才載入：
// studyNotes 是 AI 應用規劃師五科的官方指引重構，studyNotes.aiot 是 AIoT 的備考整理，
// codeSheet.* 是科目層級的「程式速查」（真題程式題 × 最新穩定版文件）。
async function loadStudyNotes(): Promise<StudyContent> {
  if (studyNotesCache) return studyNotesCache;
  studyNotesPromise ??= Promise.all([
    import("./data/studyNotes"),
    import("./data/studyNotes.aiot"),
    import("./data/codeSheet.senior-ml"),
  ]).then(([core, aiot, codeMl]) => ({
    notes: { ...core.studyNotes, ...aiot.aiotStudyNotes },
    overviews: { aiot: aiot.aiotExamOverview } as StudyContent["overviews"],
    abbreviations: { aiot: aiot.aiotAbbreviations },
    codeSheets: { [codeMl.seniorMlCodeSheet.subjectId]: codeMl.seniorMlCodeSheet },
  }));
  studyNotesCache = await studyNotesPromise;
  return studyNotesCache;
}

// ── 學習主題頁：索引與單節點閱讀器 ─────────────────────────
// 索引 ↔ 閱讀器的切換是換頁，走 render()；閱讀器之內的互動（分節跳轉、速記、已讀、
// 搜尋篩選）一律就地改 DOM，不整頁重繪——那會把捲動位置打回原形。

/** 工具列每張證照各一份，所以要從被操作的控制項往上找它所屬的證照區塊。 */
function certSectionOf(element: HTMLElement): HTMLElement | null {
  return element.closest<HTMLElement>("[data-cert-section]");
}

/** 使用者要求減少動態時改為瞬間跳轉。 */
function scrollBehavior(): ScrollBehavior {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

function jumpToStudySection(anchorId: string) {
  const target = document.getElementById(anchorId);
  if (!target) return;
  target.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
  // 焦點跟著進到該節，下一個 Tab 才會走進內文而不是留在籤列。
  // 程式速查的全局圖會跳到步驟或函式卡片，它們的標題不是 .study-note-title。
  const heading = target.querySelector<HTMLElement>(".study-note-title, .ml-stage-title, .code-card-api");
  if (!heading) return;
  heading.setAttribute("tabindex", "-1");
  heading.classList.add("view-anchor");
  heading.focus({ preventScroll: true });
}

/** 打開一頁閱讀器（節點、備考總整理或縮寫速查）。 */
function openStudyPage(key: string) {
  const page = parseStudyPageKey(key);
  if (!page) return;
  stopTts();
  session.studyPage = page;
  if (page.kind === "node") {
    const subject = getSubject(page.subjectId);
    if (subject) {
      session.studyCert = subject.cert;
      saveStudyLast(subject.cert, key);
    }
  }
  render();
}

/** 從閱讀器回到索引，並把焦點還給剛才那一列，讀完一節回來不必重新找位置。 */
function closeStudyPage() {
  const from = session.studyPage;
  stopTts();
  session.studyPage = undefined;
  render();
  if (!from) return;
  const row = app.querySelector<HTMLElement>(`.study-node[data-study-open="${CSS.escape(studyPageKey(from))}"]`)
    ?? app.querySelector<HTMLElement>(`.study-extra[data-study-open="${CSS.escape(studyPageKey(from))}"]`);
  if (!row) return;
  if (row.closest('[hidden]')) {
    const search = app.querySelector<HTMLInputElement>("[data-study-search]");
    if (search) { search.value = ""; filterStudyNodes(search); }
  }
  row.scrollIntoView({ block: "center" });
  row.focus({ preventScroll: true });
}

function switchStudyCert(cert: Cert) {
  if (session.studyCert === cert) return;
  session.studyCert = cert;
  session.studyQuery = "";
  saveStudyLast(cert);
  render();
}

function runStudyAction(action: string, button: HTMLElement) {
  if (action === "cram") {
    const reader = button.closest<HTMLElement>(".study-reader");
    if (!reader) return;
    const on = !reader.classList.contains("is-cram");
    reader.classList.toggle("is-cram", on);
    button.setAttribute("aria-pressed", String(on));
    button.classList.toggle("active", on);
    const picker = reader.querySelector<HTMLSelectElement>("[data-reader-section]");
    if (picker) {
      for (const option of picker.options) {
        const excluded = on && !["formula", "confuse"].includes(option.dataset.noteSection ?? "");
        option.hidden = excluded;
        option.disabled = excluded;
      }
      for (const group of picker.querySelectorAll("optgroup")) {
        group.hidden = [...group.querySelectorAll("option")].every(option => option.disabled);
      }
      if (picker.selectedOptions[0]?.disabled) picker.value = [...picker.options].find(option => !option.disabled)?.value ?? "";
    }
    updateReaderTocOffset();
    return;
  }
  if (action === "read-next") {
    const page = session.studyPage;
    if (page?.kind !== "node") return;
    if (!new Set(loadReadNodes()).has(page.code)) toggleReadNode(page.code);
    const subject = getSubject(page.subjectId);
    const entries = subject ? listStudyNodes(subject.cert, studyNotesCache?.notes) : [];
    const index = entries.findIndex((entry) => entry.subject.id === page.subjectId && entry.topic.code === page.code);
    const next = entries[index + 1];
    if (next) openStudyPage(`${next.subject.id}|${next.topic.code}`);
    else closeStudyPage();
  }
}

// 搜尋索引：每個節點一段小寫全文（碼、標題、評鑑範圍、筆記、延伸閱讀標題）。
// 筆記本身不在索引頁的 DOM 裡，所以改對資料搜尋，而不是對 textContent。
const studySearchIndex = new Map<Cert, Map<string, string>>();

function noteText(sections: StudyNoteSection[] | undefined): string {
  const out: string[] = [];
  const walk = (items: StudyNoteSection["items"]) => {
    for (const item of items) {
      out.push(item.text);
      if (item.example) out.push("自編實務例子");
      if (item.formula) out.push(item.formula.expr, item.formula.note ?? "");
      if (item.flow) out.push(...item.flow);
      if (item.visual) out.push("教學圖解", studyVisualText(item.visual));
      if (item.table) out.push(...item.table.headers, ...item.table.rows.flat());
      if (item.children) walk(item.children);
    }
  };
  for (const section of sections ?? []) {
    out.push(section.heading);
    walk(section.items);
  }
  return out.join("\n");
}

function searchIndexFor(cert: Cert): Map<string, string> {
  const cached = studySearchIndex.get(cert);
  if (cached) return cached;
  const index = new Map<string, string>();
  for (const { subject, topic } of listStudyNodes(cert, studyNotesCache?.notes)) {
    const text = [topic.code, topic.title, ...topic.contents, noteText(topic.notes), ...topic.links.map((l) => l.title)];
    index.set(`${subject.id}|${topic.code}`, text.join("\n").toLowerCase());
  }
  if (studyNotesCache) studySearchIndex.set(cert, index);
  return index;
}

function filterStudyNodes(input: HTMLInputElement) {
  const section = certSectionOf(input);
  if (!section) return;
  session.studyQuery = input.value;
  const needle = input.value.trim().toLowerCase();
  const index = searchIndexFor(session.studyCert);
  const rows = section.querySelectorAll<HTMLElement>(".study-node-list > li");
  let hits = 0;
  for (const row of rows) {
    const key = row.querySelector<HTMLElement>("[data-study-open]")?.dataset.studyOpen ?? "";
    const match = needle === "" || (index.get(key) ?? "").includes(needle);
    row.hidden = !match;
    if (match) hits += 1;
  }
  for (const group of section.querySelectorAll<HTMLElement>(".study-group")) {
    group.hidden = !group.querySelector(".study-node-list > li:not([hidden])");
  }
  const abbrHits = section.querySelector<HTMLElement>("[data-study-abbr-hits]");
  if (abbrHits) abbrHits.innerHTML = renderAbbrHits(studyNotesCache?.abbreviations[session.studyCert] ?? [], input.value);
  const count = section.querySelector<HTMLElement>("[data-study-count]");
  if (count) {
    count.textContent = needle === ""
      ? ""
      : hits > 0
        ? `${hits} 個節點提到「${input.value.trim()}」，點進去會標出位置`
        : `沒有節點提到「${input.value.trim()}」`;
  }
  section.classList.toggle("is-filtering", needle !== "");
}

function filterAbbrRows(input: HTMLInputElement) {
  const section = certSectionOf(input);
  if (!section) return;
  const needle = input.value.trim().toLowerCase();
  const rows = section.querySelectorAll<HTMLElement>("[data-abbr-row]");
  let hits = 0;
  for (const row of rows) {
    const match = needle === "" || (row.textContent ?? "").toLowerCase().includes(needle);
    row.hidden = !match;
    if (match) hits += 1;
  }
  const count = section.querySelector<HTMLElement>("[data-study-count]");
  if (count) count.textContent = needle === "" ? "" : `${hits} / ${rows.length} 個縮寫`;
}

/** 從索引搜尋進來時，把關鍵字在閱讀器裡標出來並捲到第一處。 */
function highlightStudyQuery(root: HTMLElement, query: string): HTMLElement | null {
  const needle = query.trim().toLowerCase();
  if (!needle) return null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement?.closest('button, script, style, mark, svg')
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  });
  const targets: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if ((node.nodeValue ?? "").toLowerCase().includes(needle)) targets.push(node as Text);
  }
  let first: HTMLElement | null = null;
  for (const node of targets) {
    const text = node.nodeValue ?? "";
    const lower = text.toLowerCase();
    const fragment = document.createDocumentFragment();
    let cursor = 0;
    for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, cursor)) {
      fragment.append(text.slice(cursor, at));
      const mark = document.createElement("mark");
      mark.className = "study-hit";
      mark.textContent = text.slice(at, at + needle.length);
      fragment.append(mark);
      first ??= mark;
      cursor = at + needle.length;
    }
    fragment.append(text.slice(cursor));
    node.replaceWith(fragment);
  }
  // 圖內文字也會收錄於精確資料表；命中收合內容時展開，才能看見搜尋位置。
  if (first) {
    let detail = first.closest("details");
    while (detail) {
      detail.open = true;
      detail = detail.parentElement?.closest("details") ?? null;
    }
  }
  return first;
}

// 目錄隨捲動同步目前段落。
let readerObserver: IntersectionObserver | null = null;

function updateReaderTocOffset() {
  const toc = app.querySelector<HTMLElement>(".reader-toc");
  const reader = app.querySelector<HTMLElement>(".study-reader");
  const wide = window.matchMedia?.("(min-width: 1080px)").matches;
  if (toc && reader) reader.style.setProperty("--toc-h", `${wide ? 24 : toc.offsetHeight + 12}px`);
}

function watchReaderSections() {
  readerObserver?.disconnect();
  readerObserver = null;
  const track = app.querySelector<HTMLElement>(".reader-toc-track");
  const picker = app.querySelector<HTMLSelectElement>("[data-reader-section]");
  updateReaderTocOffset();
  if (!track) return;
  const chips = new Map<string, HTMLElement>();
  for (const chip of track.querySelectorAll<HTMLElement>("[data-study-jump]")) {
    chips.set(chip.dataset.studyJump ?? "", chip);
  }
  const first = chips.values().next().value;
  first?.classList.add("is-current");
  first?.setAttribute("aria-current", "true");
  if (!("IntersectionObserver" in window)) return;
  const sections = [...app.querySelectorAll<HTMLElement>(".reader-section[id]")];
  const toc = app.querySelector<HTMLElement>(".reader-toc");
  const wide = window.matchMedia?.("(min-width: 1080px)").matches;
  const readingLine = Math.min(wide ? 96 : (toc?.offsetHeight ?? 64) + 48, Math.max(0, window.innerHeight - 40));
  const syncPosition = () => {
    const visible = sections.filter(section => section.getClientRects().length > 0);
    let active = visible[0];
    for (const section of visible) {
      if (section.getBoundingClientRect().top <= readingLine + 2) active = section;
      else break;
    }
    const current = active ? chips.get(active.id) : undefined;
    if (!current || !active) return;
    for (const chip of chips.values()) {
      const on = chip === current;
      chip.classList.toggle("is-current", on);
      if (on) chip.setAttribute("aria-current", "true");
      else chip.removeAttribute("aria-current");
    }
    if (picker && document.activeElement !== picker) picker.value = active.id;
    if (wide) {
      const item = current.getBoundingClientRect();
      const rail = track.getBoundingClientRect();
      if (item.top < rail.top || item.bottom > rail.bottom) {
        track.scrollTo({ top: track.scrollTop + item.top - rail.top - track.clientHeight / 2 + item.height / 2, behavior: scrollBehavior() });
      }
    }
  };
  // 以閱讀位置的窄帶觸發更新，並依全部段落的實際位置決定目前章節。
  readerObserver = new IntersectionObserver(syncPosition, {
    rootMargin: `-${readingLine}px 0px -${Math.max(0, window.innerHeight - readingLine - 2)}px 0px`,
  });
  syncPosition();
  for (const section of app.querySelectorAll(".reader-section[id]")) readerObserver.observe(section);
}

window.addEventListener("resize", () => {
  if (app.querySelector(".reader-layout")) watchReaderSections();
});

/** 從學習主題頁直接練某個節點：把題庫縮到該節點，其餘流程與一般刷題相同。 */
function startTopicDrill(payload: string) {
  const separator = payload.indexOf("|");
  if (separator < 0) return;
  const subjectId = payload.slice(0, separator);
  const topic = payload.slice(separator + 1); // 學習主題碼，例 L111 或 A1.1
  const subject = getSubject(subjectId);
  if (!subject) return;
  const scoped = getQuestions(subjectId)
    .filter((question) => topicMatchesGuideCode(question.topic, topic));
  if (!scoped.length) return;
  stopTts();
  if (session.view === "study" && session.studyPage) session.studyScrollY = window.scrollY;
  session.cert = subject.cert;
  session.level = subject.level;
  session.subjectId = subjectId;
  session.mode = "drill";
  session.bank = "main";
  session.topicScope = topic;
  beginDrill(scoped);
}

function toggleStudyRead(code: string, button: HTMLElement) {
  const read = toggleReadNode(code);
  button.setAttribute("aria-pressed", String(read));
  button.classList.toggle("active", read);
  const label = button.querySelector(".node-read-label");
  if (label) label.textContent = read ? "已讀" : "標記已讀";
  const next = app.querySelector<HTMLElement>(".reader-next");
  if (next?.firstChild?.nodeType === Node.TEXT_NODE) {
    const text = next.firstChild.nodeValue ?? "";
    next.firstChild.nodeValue = read ? text.replace(/^標記已讀，/, "") : `標記已讀，${text.replace(/^標記已讀，/, "")}`;
  }
  announce(read ? "已標記為已讀。" : "已取消已讀標記。");
}

/** 索引頁每一列的練題成績：讀「練這一節」的節點限定進度，對答案算出答對幾題。 */
function nodePractice(cert: Cert): Record<string, NodePractice> {
  const out: Record<string, NodePractice> = {};
  const answerKeys = new Map<string, Map<string, ChoiceId>>();
  for (const { subject, topic } of listStudyNodes(cert, studyNotesCache?.notes)) {
    const progress = loadDrillProgress(`${subject.id}:topic:${topic.code}`);
    const answers = Object.entries(progress?.answers ?? {});
    if (!answers.length) continue;
    if (!answerKeys.has(subject.id)) {
      answerKeys.set(subject.id, new Map(getQuestions(subject.id).map((q) => [q.id, q.answer])));
    }
    const key = answerKeys.get(subject.id)!;
    const valid = answers.filter(([id]) => key.has(id));
    out[`${subject.id}|${topic.code}`] = {
      answered: valid.length,
      correct: valid.filter(([id, choice]) => key.get(id) === choice).length,
    };
  }
  return out;
}

function renderStudy(content: StudyContent) {
  readerObserver?.disconnect();
  const readNodes = new Set(loadReadNodes());
  const page = session.studyPage;
  if (!page) {
    app.innerHTML = renderStudyIndex({
      cert: session.studyCert,
      notes: content.notes,
      overviews: content.overviews,
      abbreviations: content.abbreviations,
      codeSheets: content.codeSheets,
      readNodes,
      lastNode: loadStudyLast().nodes[session.studyCert],
      practice: nodePractice(session.studyCert),
      query: session.studyQuery,
    });
    const search = app.querySelector<HTMLInputElement>("[data-study-search]");
    if (search && session.studyQuery) filterStudyNodes(search);
    return;
  }
  app.innerHTML = renderStudyReader({
    page,
    notes: content.notes,
    overviews: content.overviews,
    abbreviations: content.abbreviations,
    codeSheets: content.codeSheets,
    readNodes,
  });
  syncTtsControls();
  watchReaderSections();
  // 換節是同一個 view 內的換頁，render() 不會自動移焦點，這裡補上：回到頁首、焦點落在標題。
  const heading = app.querySelector<HTMLElement>("h1");
  heading?.setAttribute("tabindex", "-1");
  heading?.classList.add("view-anchor");
  const body = app.querySelector<HTMLElement>(".study-reader");
  const highlight = session.studyHighlight;
  session.studyHighlight = undefined;
  const firstHit = page.kind === "node" && body && highlight
    ? highlightStudyQuery(body, highlight)
    : null;
  const restoreY = session.studyScrollY;
  session.studyScrollY = undefined;
  if (restoreY !== undefined) {
    // 從「練這一節」回來：回到進刷題前讀到的位置，而不是頁首。
    window.scrollTo(0, restoreY);
    return;
  }
  window.scrollTo(0, 0);
  heading?.focus({ preventScroll: true });
  if (firstHit) firstHit.scrollIntoView({ block: "center" });
}

// 手機上鍵盤會蓋住下半部；開始搜尋時把搜尋列捲到頂，結果才看得到。
app.addEventListener("focusin", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || !target.hasAttribute("data-study-search")) return;
  if (!window.matchMedia?.("(max-width: 640px)").matches) return;
  target.closest('.study-search-row')?.scrollIntoView({ block: "start", behavior: scrollBehavior() });
});

app.addEventListener("change", (event) => {
  const target = event.target;
  if (target instanceof HTMLSelectElement && target.hasAttribute("data-reader-section")) {
    jumpToStudySection(target.value);
  }
});

app.addEventListener("input", (event) => {
  const target = event.target as HTMLElement;
  if (target instanceof HTMLInputElement && target.hasAttribute("data-study-search")) {
    filterStudyNodes(target);
  }
  if (target instanceof HTMLInputElement && target.hasAttribute("data-abbr-filter")) {
    filterAbbrRows(target);
  }
});

async function loadPractice(): Promise<PracticeModule> {
  if (practiceCache) return practiceCache;
  practicePromise ??= import("./data/practice");
  practiceCache = await practicePromise;
  return practiceCache;
}

// 換頁後把焦點移到新畫面的主標題。
//
// 只在「畫面切換」時移動，不是每次 render 都移——刷題作答、切篩選、翻頁都會呼叫
// render()，那時焦點應該留在使用者剛操作的按鈕上，硬拉回標題反而更糟。
let lastFocusedView: string | null = null;

function focusViewOnChange() {
  if (session.view === lastFocusedView) return;
  lastFocusedView = session.view;
  const target = app.querySelector("h1") ?? app.querySelector("main");
  if (!(target instanceof HTMLElement)) return;
  // 標題本身不該進入 Tab 順序，故用 -1；.view-anchor 負責隱藏聚焦外框。
  target.setAttribute("tabindex", "-1");
  target.classList.add("view-anchor");
  target.focus();
}

// 以 data-* 屬性描述目前焦點所在的按鈕，供重繪後找回同一顆。
// render() 走 innerHTML 整段替換，原本的 DOM 節點會被丟掉、焦點掉回 <body>；
// 刷題每作答一次就重繪一次，鍵盤使用者因此每答一題就失去位置。
const focusKeyOf = (el: Element | null): string | null => {
  if (!(el instanceof HTMLElement)) return null;
  for (const attr of ["data-choice", "data-nav", "data-filter", "data-subject", "data-mode", "data-paper", "data-official-doc", "data-official-choice"]) {
    const value = el.getAttribute(attr);
    if (value !== null) {
      const qid = el.getAttribute("data-qid");
      return qid !== null ? `[data-qid="${qid}"][${attr}="${value}"]` : `[${attr}="${value}"]`;
    }
  }
  return null;
};

function render() {
  const previousFocus = app.contains(document.activeElement) ? focusKeyOf(document.activeElement) : null;
  const previousView = session.view;
  renderView();
  focusViewOnChange();
  // 同一畫面內的重繪（刷題作答、切篩選、翻頁）：把焦點還給重繪前的那顆按鈕，
  // 使用者才聽得到剛作答那一項的正誤狀態，而不是被丟回文件開頭。
  if (session.view === previousView && previousFocus) {
    const restored = app.querySelector(previousFocus);
    if (restored instanceof HTMLElement) restored.focus();
  }
}

function renderView() {
  if (officialTimer !== null) { window.clearInterval(officialTimer); officialTimer = null; }
  if (session.view !== "study") stopTts();
  if (session.view === "official-list") {
    stopTimer(); app.innerHTML = renderOfficialDesk(session.officialScope, readOfficialRun); return;
  }
  if (session.view === "official-doc") {
    stopTimer();
    const doc = getOfficialDoc(session.officialId);
    if (!doc) { session.view = "official-list"; renderView(); return; }
    const run = readOfficialRun(doc);
    app.innerHTML = renderOfficialDoc(doc, run, !!session.officialReviewOnly);
    if (!run.submitted && run.deadline !== null) {
      officialTimer = window.setInterval(() => {
        const current = readOfficialRun(doc);
        if (current.submitted) { writeOfficialRun(doc, current); closeConfirm(); render(); return; }
        const target = app.querySelector("#official-time");
        if (target && current.deadline !== null) target.textContent = officialRemaining(current.deadline);
      }, 500);
    }
    return;
  }
  if (session.view === "home") { stopTimer(); app.innerHTML = renderHome(); return; }
  if (session.view === "study") {
    stopTimer();
    if (studyNotesCache) {
      renderStudy(studyNotesCache);
    } else {
      app.innerHTML = renderStudyLoading();
      void loadStudyNotes().then((content) => {
        if (session.view === "study") renderStudy(content);
      });
    }
    return;
  }
  if (session.view === "cert") { stopTimer(); app.innerHTML = renderCert(session.cert); return; }
  if (session.view === "level") { stopTimer(); app.innerHTML = renderLevel(session.cert, session.level); return; }
  if (session.view === "mode") {
    stopTimer();
    const bank = getQuestions(session.subjectId);
    // 這裡對 bank（原始題庫）算索引，只是為了顯示「上次進度」提示；
    // 必須和 startMode 實際還原用的題目序列（buildAttempt 之後的 questions）一致，
    // 否則提示的第 N 題會跟真正續作的位置對不上。目前 buildAttempt 的 identity shuffle
    // 回傳的陣列與 bank 相等，兩處恰好同步——若刷題排序邏輯改變，這裡也要跟著改。
    const hintFor = (questions: Question[], key: string): string | undefined => {
      const restored = restoreDrill(questions, loadDrillProgress(key));
      const answered = Object.keys(restored.answers).length;
      return answered > 0 || restored.index > 0
        ? `上次進度：第 ${restored.index + 1} 題・已作答 ${answered} 題`
        : undefined;
    };
    // practiceTotal 只讀節點配額（domain/assessmentTopics.ts 是靜態常量），不需要載入 200 題的新題庫本體
    // 就能算出正確題數，因此首次繪製就能顯示卡片，不會有「先無卡片、題庫載完才浮現」的閃爍。
    const practiceCount = practiceTotal(session.subjectId);
    const practice = practiceCount > 0
      ? {
        count: practiceCount,
        // 進度提示需要讀新題庫本體才能還原上次作答位置；快取還沒到位前先留空，
        // 下方背景載入完成、且畫面仍停在同一科目的模式選單時才補上（見下方 loadPractice().then）。
        progressText: practiceCache
          ? hintFor(practiceCache.getPracticeQuestions(session.subjectId), practiceProgressKey(session.subjectId))
          : undefined,
      }
      : undefined;
    const subject = getSubject(session.subjectId);
    app.innerHTML = renderModePicker({
      subjectName: subject?.name ?? "",
      subjectId: subject?.id,
      drillCount: bank.length,
      drillProgressText: hintFor(bank, session.subjectId),
      practice,
      mockExam: subject?.mockExam ?? true,
      durationMinutes: subject?.durationMinutes,
    });
    if (practiceCount > 0 && !practiceCache) {
      const subjectId = session.subjectId;
      void loadPractice().then(() => {
        // 若使用者已經離開這個科目的模式選單（切到別科或別的畫面），這次載入結果就不再相關，
        // 不可覆寫使用者當下正在看的畫面——即使還是同一個 session 物件。
        if (session.view === "mode" && session.subjectId === subjectId) render();
      });
    }
    return;
  }
  if (session.view === "paper") {
    stopTimer();
    app.innerHTML = renderPaperPicker(getSubject(session.subjectId)?.name ?? "", PAPER_COUNT);
    return;
  }
  if (session.view === "play") {
    if (session.mode === "exam") {
      app.innerHTML = renderExamPaper(session.questions, session.answers, timeText(), answeredCount());
    } else {
      const filtered = sessionFilteredIndices();
      const current = session.questions[session.index];
      const controls = {
        filter: session.drillFilter, counts: drillCounts(),
        total: session.questions.length, hasTopics: bankHasTopics(),
        hasMeta: hasQuestionMeta(session.questions),
        confidence: {
          mode: session.confidenceMode,
          pending: session.pendingConfidence,
          recorded: current ? session.records[current.id]?.confidence : undefined,
        },
      };
      if (!filtered.length && !session.reveal) {
        app.innerHTML = renderDrillEmpty(controls);
        return;
      }
      if (!current) {
        app.innerHTML = renderDrillEmpty(controls);
        return;
      }
      app.innerHTML = renderQuestion(
        current, session.index, session.questions.length,
        session.answers[current.id], session.reveal, "", false, controls,
      );
    }
    return;
  }
  if (session.view === "topics") {
    stopTimer();
    app.innerHTML = renderTopicStats(
      getSubject(session.subjectId)?.name ?? "",
      topicStats(session.questions, session.answers),
      "回刷題",
      // 診斷三表需要命題後設資料；原題庫（尚未回填 meta）只呈現節點表格。
      hasQuestionMeta(session.questions)
        ? buildDiagnostics(session.questions, session.answers, session.records)
        : undefined,
    );
    return;
  }
  if (session.view === "review") {
    stopTimer();
    if (session.mode === "exam") {
      const report = scoreExam(session.questions, session.answers);
      app.innerHTML = renderExamReview(session.questions, session.answers, report.score, "回成績");
    } else {
      const q = session.questions[session.index];
      app.innerHTML = renderQuestion(
        q, session.index, session.questions.length,
        session.answers[q.id], true, "", true,
      );
    }
    return;
  }
  if (session.view === "result") {
    stopTimer();
    const report = scoreExam(session.questions, session.answers);
    app.innerHTML = renderResult({
      subjectId: session.subjectId,
      score: report.score,
      correct: report.correct,
      missed: report.wrong,
      unanswered: session.questions.length - answeredCount(),
      passed: report.passed,
      topics: topicSummary(session.questions, session.answers),
    });
  }
}

// 刷題共用的收尾：放入全部題目、依原序（不打散），並還原上次進度。
function beginDrill(bank: Question[]) {
  session.questions = buildAttempt(bank, { count: bank.length, shuffle: (a) => [...a] }).questions;
  const restored = restoreDrill(session.questions, loadDrillProgress(drillProgressKey()));
  session.answers = restored.answers;
  session.records = restored.records;
  session.pendingConfidence = undefined;
  session.index = restored.index;
  session.deadline = null;
  session.drillFilter = "all";
  session.view = "play";
  // 錯題本（模擬考交卷時寫入）在進場時讀一次即可：它只會在交卷時被改寫，
  // 而交卷必然離開刷題。之後的「錯題」篩選都用這份快照，避免每次篩選都碰 localStorage。
  sessionMisses = new Set(loadMisses());
  session.reveal = revealForCurrent(); // 該題已作答則揭曉
  render();
}

function startMode(token: ModeToken) {
  if (token === "exam" && !getSubject(session.subjectId)?.mockExam) return;
  // 從模式選單正常進場一律是整科範圍；殘留的節點限定會讓題庫莫名只剩幾題。
  session.topicScope = undefined;
  session.mode = token === "exam" ? "exam" : "drill";
  session.bank = token === "practice" ? "practice" : "main";
  if (session.mode === "exam") { session.view = "paper"; render(); return; }
  if (session.bank === "practice") {
    // 新題庫是動態載入的獨立 chunk：即使使用者搶在背景預載完成前就點了這張卡，
    // 這裡自己 await import 仍能正常進場，不依賴 render() 那邊的背景載入是否已完成。
    const subjectId = session.subjectId;
    void loadPractice().then((mod) => {
      // 若這段等待期間使用者已經切走（換科目、切到模擬考試、或又切回主題庫等），就不要再用舊的點擊結果覆寫畫面。
      if (
        session.subjectId !== subjectId || session.view !== "mode"
        || session.mode !== "drill" || session.bank !== "practice"
      ) return;
      beginDrill(mod.getPracticeQuestions(subjectId));
    });
    return;
  }
  beginDrill(getQuestions(session.subjectId));
}

function startExamPaper(paperIndex: number) {
  const subject = getSubject(session.subjectId);
  if (!subject?.mockExam || session.view !== "paper") return;
  const bank = getQuestions(session.subjectId);
  session.paperIndex = paperIndex;
  session.questions = buildMockPaper(bank, session.subjectId, paperIndex);
  session.answers = {};
  session.index = 0;
  session.reveal = false;
  session.view = "play";
  session.deadline = Date.now() + subject.durationMinutes * 60_000;
  startTimer();
  render();
}

function finishExam() {
  stopTimer();
  // 時間到自動交卷時，確認框可能還開著；它問的問題已經不成立了。
  closeConfirm();
  for (const id of scoreExam(session.questions, session.answers).missedQuestionIds) {
    addMiss(id);
  }
  session.view = "result";
  render();
}

// 檢討模式一律揭曉；刷題模式僅在該題已作答時揭曉；作答中（考試）不揭曉。
function revealForCurrent(): boolean {
  if (session.view === "review") return true;
  const q = session.questions[session.index];
  return session.mode === "drill" && q !== undefined && session.answers[q.id] !== undefined;
}

function selectChoice(choiceId: ChoiceId) {
  const q = session.questions[session.index];
  if (!q) return;
  session.answers[q.id] = choiceId;
  if (session.mode === "drill") {
    // 歷程只在刷題累積：模擬考本來就不存進度，記了也沒有地方讀。
    session.records[q.id] = recordAnswer(
      session.records[q.id], choiceId, choiceId === q.answer, Date.now(), session.pendingConfidence,
    );
    session.pendingConfidence = undefined;
    session.reveal = true;
    persistDrill();
  }
  render();
}

function setPendingConfidence(value: Confidence) {
  // 已揭曉就不再收信心——事後才說「我有把握」沒有校準意義。
  if (session.mode !== "drill" || session.reveal) return;
  session.pendingConfidence = session.pendingConfidence === value ? undefined : value;
  render();
}

function toggleConfidenceMode() {
  session.confidenceMode = !session.confidenceMode;
  saveConfidenceMode(session.confidenceMode);
  if (!session.confidenceMode) session.pendingConfidence = undefined;
  render();
}

function changeDrillFilter(filter: DrillFilter) {
  session.drillFilter = filter;
  const target = drillFilterTarget(
    session.questions, session.answers, session.index, filter, drillContext(),
  );
  session.index = target.index;
  // 沒有題目符合時強制不揭曉，render 才會走空狀態畫面而非顯示題目。
  session.reveal = target.empty ? false : revealForCurrent();
  persistDrill();
  render();
}

function jumpToDrillIndex(index: number) {
  session.index = index;
  // 目標題若不符當前篩選，切回「全部」，否則畫面不會有反應。
  if (!sessionDrillMatches(session.questions[index])) session.drillFilter = "all";
  session.reveal = revealForCurrent();
  persistDrill();
  render();
}

function submitDrillJump() {
  const input = app.querySelector<HTMLInputElement>(".drill-jump-input");
  if (!input) return;
  const index = parseJumpTarget(input.value, session.questions.length);
  if (index === null) { input.value = ""; return; } // 不合法：清空輸入、不打擾
  jumpToDrillIndex(index);
}

function resetDrill() {
  clearDrillProgress(drillProgressKey());
  // 「重置進度」是使用者明示的清空動作，本科目累積的模擬考錯題也一併清掉——
  // 否則清空作答後，「錯題」篩選器仍會被錯題本填滿，看起來像沒重置成功。
  // 只清本科目（錯題本的 id 帶 subjectId 前綴），不影響其他科目。
  for (const id of sessionMisses) {
    if (id.startsWith(`${session.subjectId}-`)) removeMiss(id);
  }
  sessionMisses = new Set();
  session.answers = {};
  session.records = {};
  session.pendingConfidence = undefined;
  session.index = 0;
  session.drillFilter = "all";
  session.reveal = false;
  render();
}

// ── 不可逆操作前的確認 ─────────────────────────────────
let openConfirm: HTMLDialogElement | null = null;

function closeConfirm() {
  openConfirm?.close("");
}

/** 開一個確認框，回傳使用者按下的按鈕 value；Esc 或被程式關閉時回傳空字串。 */
function askConfirm(view: ConfirmDialogView): Promise<string> {
  closeConfirm();
  const dialog = document.createElement("dialog");
  if (typeof dialog.showModal !== "function") {
    // 不支援 <dialog> 的環境退回原生 confirm：第二顆按鈕視為「確定」。
    return Promise.resolve(window.confirm(`${view.title}\n${view.body}`) ? view.actions[1]?.value ?? "" : "");
  }
  dialog.className = "confirm-dialog";
  dialog.innerHTML = renderConfirmDialog(view);
  document.body.append(dialog);
  openConfirm = dialog;
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => {
      if (openConfirm === dialog) openConfirm = null;
      dialog.remove();
      resolve(dialog.returnValue);
    }, { once: true });
    dialog.showModal();
  });
}

const inExam = () => session.view === "play" && session.mode === "exam";

function jumpToExamQuestion(index: number) {
  app.querySelector<HTMLDetailsElement>(".exam-map")?.removeAttribute("open");
  const section = document.getElementById(`exam-q-${index}`);
  if (!section) return;
  section.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
  section.querySelector<HTMLElement>("[data-choice]")?.focus({ preventScroll: true });
}

async function confirmSubmit() {
  const firstOpen = session.questions.findIndex((q) => session.answers[q.id] === undefined);
  const unanswered = session.questions.length - answeredCount();
  const choice = await askConfirm(unanswered > 0
    ? {
      title: `還有 ${unanswered} 題未作答`,
      body: `未作答以失分計算（最多可失分 ${examRules.maxWrongToPass} 題）。交卷後就不能再修改答案。`,
      actions: [
        { label: `回到第 ${firstOpen + 1} 題`, value: "jump", tone: "primary" },
        { label: "仍要交卷", value: "submit", tone: "plain" },
      ],
    }
    : {
      title: "確定交卷？",
      body: "50 題都已作答。交卷後就不能再修改答案。",
      actions: [
        { label: "再檢查一下", value: "", tone: "plain" },
        { label: "交卷", value: "submit", tone: "primary" },
      ],
    });
  if (!inExam()) return;
  if (choice === "jump") jumpToExamQuestion(firstOpen);
  if (choice === "submit") finishExam();
}

async function confirmQuitExam() {
  const choice = await askConfirm({
    title: "放棄這次模擬考？",
    body: `已作答的 ${answeredCount()} 題不會保存，也不會計分或加入錯題本。`,
    actions: [
      { label: "繼續作答", value: "", tone: "primary" },
      { label: "放棄並離開", value: "quit", tone: "danger" },
    ],
  });
  if (choice !== "quit" || !inExam()) return;
  stopTimer();
  session.view = "level";
  render();
}

async function confirmResetDrill() {
  const choice = await askConfirm({
    title: "重置本科的刷題進度？",
    body: "會清除這個題庫的作答紀錄、作答歷程，以及本科目在錯題本裡的模擬考錯題。這個動作無法復原。",
    actions: [
      { label: "取消", value: "", tone: "plain" },
      { label: "重置", value: "reset", tone: "danger" },
    ],
  });
  if (choice === "reset" && session.mode === "drill") resetDrill();
}

// 考試中關閉或重新整理分頁會遺失整份作答，交給瀏覽器跳出離開確認。
window.addEventListener("beforeunload", (event) => {
  if (inExam()) event.preventDefault();
});

// 工具選單與題號地圖是 <details>：點外面或按 Esc 要能收起來，跟一般的下拉選單一樣。
const closableMenus = "details.drill-tools[open], details.exam-map[open]";
document.addEventListener("click", (event) => {
  const target = event.target as Node;
  for (const menu of app.querySelectorAll<HTMLDetailsElement>(closableMenus)) {
    if (!menu.contains(target)) menu.removeAttribute("open");
  }
});

function showOfficialDesk(origin: "home" | "mode", scope?: string) {
  session.officialReturn = origin;
  session.officialScope = scope;
  session.officialId = undefined;
  session.officialReviewOnly = false;
  session.view = "official-list";
  render();
}

async function officialAction(action: string) {
  const doc = getOfficialDoc(session.officialId);
  if (!doc?.paper || session.view !== "official-doc") return;
  let run = readOfficialRun(doc);
  if (action === "official-filter" && run.submitted) {
    session.officialReviewOnly = !session.officialReviewOnly; render(); return;
  }
  if (action === "official-start" && !run.submitted && run.deadline === null && doc.minutes) {
    run.deadline = Date.now() + doc.minutes * 60_000;
  } else if (action === "official-submit" || action === "official-reset") {
    if ((action === "official-submit") === run.submitted) return;
    const reset = action === "official-reset";
    const choice = await askConfirm({
      title: reset ? "確定重做這一卷？" : "確定交卷？",
      body: reset ? "只清除此份官方原卷在此裝置的答案與計時，不影響其他科目。"
        : "交卷後會顯示逐題答案與對錯，不能再修改本次作答。",
      actions: [{ label: "取消", value: "", tone: "plain" }, { label: reset ? "重做" : "交卷", value: "go", tone: "primary" }],
    });
    if (choice !== "go" || session.view !== "official-doc" || session.officialId !== doc.id) return;
    run = reset ? emptyOfficialRun() : { ...readOfficialRun(doc), submitted: true };
    session.officialReviewOnly = false;
  } else return;

  const saved = writeOfficialRun(doc, run);
  render();
  if (!saved) {
    const el = app.querySelector("#official-save-status");
    if (el) el.textContent = "瀏覽器未允許儲存，未變更答案或計時。";
  }
}

app.addEventListener("click", (event) => {
  const target = (event.target as HTMLElement).closest("[data-official-doc],[data-official-choice],[data-official-scope],[data-cert],[data-level],[data-subject],[data-mode],[data-paper],[data-choice],[data-confidence],[data-filter],[data-nav],[data-tts-section],[data-tts-rate],[data-study-jump],[data-study-action],[data-study-open],[data-study-cert],[data-topic-drill],[data-study-read],[data-exam-jump]");
  if (!(target instanceof HTMLElement)) return;

  const officialScope = target.dataset.officialScope;
  if (officialScope && session.view === "mode" && officialScope === session.subjectId) {
    showOfficialDesk("mode", officialScope); return;
  }
  const officialId = target.dataset.officialDoc;
  if (officialId && session.view === "official-list" && getOfficialDoc(officialId)) {
    session.officialId = officialId;
    session.officialReviewOnly = false;
    session.view = "official-doc";
    render();
    return;
  }
  const officialChoice = target.dataset.officialChoice;
  if (officialChoice && session.view === "official-doc") {
    const doc = getOfficialDoc(session.officialId);
    if (!doc?.paper) return;
    const [index, letter] = officialChoice.split(":");
    const q = doc.paper.entries.find((item) => item.number === Number(index));
    const run = readOfficialRun(doc);
    if (!q || !letter || run.submitted) return;
    const value = toggleOfficialAnswer(q, run.answers[q.number] ?? "", letter);
    if (value) run.answers[q.number] = value; else delete run.answers[q.number];
    const status = app.querySelector("#official-save-status");
    if (!writeOfficialRun(doc, run)) {
      if (status) status.textContent = "瀏覽器未允許儲存，這次選擇未保存。";
      return;
    }
    if (status) status.textContent = "";
    target.closest(".official-options")?.querySelectorAll<HTMLElement>("[data-official-choice]").forEach((button) => {
      button.setAttribute("aria-pressed", String(value.includes(button.dataset.officialChoice!.split(":")[1])));
    });
    const count = app.querySelector("#official-count");
    if (count) count.textContent = `已作答 ${Object.keys(run.answers).length}／${doc.paper.entries.length}`;
    return;
  }

  if (target.hasAttribute("data-tts-section") && target instanceof HTMLButtonElement) {
    readStudySection(target);
    return;
  }

  const rate = target.getAttribute("data-tts-rate");
  if (rate) {
    setTtsRate(Number(rate));
    return;
  }

  const jump = target.getAttribute("data-study-jump");
  if (jump) { jumpToStudySection(jump); return; }

  const studyOpen = target.getAttribute("data-study-open");
  if (studyOpen) {
    session.studyHighlight = target.closest('.study-index.is-filtering .study-node-list')
      ? session.studyQuery
      : undefined;
    openStudyPage(studyOpen);
    return;
  }

  const studyCert = target.getAttribute("data-study-cert");
  if (studyCert) { switchStudyCert(studyCert as Cert); return; }

  const studyAction = target.getAttribute("data-study-action");
  if (studyAction) { runStudyAction(studyAction, target); return; }

  const topicDrill = target.getAttribute("data-topic-drill");
  if (topicDrill) { startTopicDrill(topicDrill); return; }

  const examJump = target.getAttribute("data-exam-jump");
  if (examJump !== null) { jumpToExamQuestion(Number(examJump)); return; }

  const readNode = target.getAttribute("data-study-read");
  if (readNode) { toggleStudyRead(readNode, target); return; }

  const confidence = target.getAttribute("data-confidence");
  if (confidence) { setPendingConfidence(confidence as Confidence); return; }

  const cert = target.getAttribute("data-cert");
  if (cert) { session.cert = cert as Cert; session.view = "cert"; render(); return; }

  const level = target.getAttribute("data-level");
  if (level) { session.level = level as Level; session.view = "level"; render(); return; }

  const subjectId = target.getAttribute("data-subject");
  if (subjectId) { session.subjectId = subjectId; session.topicScope = undefined; session.view = "mode"; render(); return; }

  const mode = target.getAttribute("data-mode");
  if (mode) { startMode(mode as ModeToken); return; }

  const paper = target.getAttribute("data-paper");
  if (paper !== null) { startExamPaper(Number(paper)); return; }

  const choice = target.getAttribute("data-choice");
  const qid = target.getAttribute("data-qid");
  // 單頁模擬考試：就地更新選取，不整頁重繪以保留捲動位置。
  if (choice && qid && session.view === "play" && session.mode === "exam") {
    session.answers[qid] = choice as ChoiceId;
    const group = target.closest(".exam-q");
    group?.querySelectorAll<HTMLElement>("[data-choice]").forEach((b) => {
      b.classList.toggle("selected", b === target);
      b.setAttribute("aria-pressed", String(b === target));
    });
    const countEl = app.querySelector(".answered-count");
    if (countEl) countEl.textContent = String(answeredCount());
    const position = session.questions.findIndex((q) => q.id === qid);
    const cell = app.querySelector<HTMLElement>(`[data-exam-jump="${position}"]`);
    if (cell) {
      cell.classList.add("is-answered");
      cell.setAttribute("aria-label", `第 ${position + 1} 題，已作答`);
    }
    return;
  }
  if (choice && session.view === "play") {
    if (session.mode === "drill" && session.reveal) return; // 已揭曉不可改
    selectChoice(choice as ChoiceId);
    return;
  }

  const filter = target.getAttribute("data-filter");
  if (filter && session.mode === "drill") {
    changeDrillFilter(filter as DrillFilter);
    return;
  }

  const nav = target.getAttribute("data-nav");
  if (!nav) return;
  if (nav === "official") { showOfficialDesk("home"); return; }
  if (nav === "official-all" && session.view === "official-list") { session.officialScope = undefined; render(); return; }
  if (nav === "official-exit" && session.view === "official-list") { session.view = session.officialReturn ?? "home"; render(); return; }
  if (nav === "official-list" && session.view === "official-doc") { session.view = "official-list"; render(); return; }
  if (nav.startsWith("official-")) { void officialAction(nav); return; }
  if (nav === "home") { session = blankSession(); render(); return; }
  if (nav === "study") {
    if (session.view === "study" && session.studyPage) { closeStudyPage(); return; }
    session.view = "study"; session.studyPage = undefined; render(); return;
  }
  // 「返回」是往上一層走：級別頁回到證照頁，其餘（模式頁、選卷頁）回到級別頁。
  if (nav === "back") { session.view = session.view === "level" ? "cert" : "level"; render(); return; }
  if (nav === "back-mode") { stopTimer(); session.view = "mode"; render(); return; }
  if (nav === "quit") {
    if (inExam()) { void confirmQuitExam(); return; }
    // 從學習頁的「練這一節」進來的刷題，結束後回到那一節的閱讀器，而不是級別選單。
    if (session.topicScope && session.studyPage) {
      stopTimer(); session.topicScope = undefined; session.view = "study";
      const restoreY = session.studyScrollY;
      render();
      // render() 換畫面後會把焦點移到標題（連帶捲到頁首），所以還原捲動要放在它之後。
      if (restoreY !== undefined) window.scrollTo(0, restoreY);
      return;
    }
    stopTimer(); session.view = "level"; render(); return;
  }
  if (nav === "prev") {
    if (session.mode === "drill") { moveDrill(-1); return; }
    if (session.index > 0) session.index--;
    session.reveal = revealForCurrent();
    render();
    return;
  }
  if (nav === "next") {
    if (session.mode === "drill") { moveDrill(1); return; }
    if (session.index < session.questions.length - 1) session.index++;
    session.reveal = revealForCurrent();
    render();
    return;
  }
  if (nav === "submit" && session.view === "play") { void confirmSubmit(); return; }
  if (nav === "result") { session.view = "result"; render(); return; }
  if (nav === "jump" && session.mode === "drill") { submitDrillJump(); return; }
  if (nav === "drill-reset" && session.mode === "drill") { void confirmResetDrill(); return; }
  if (nav === "toggle-confidence" && session.mode === "drill") { toggleConfidenceMode(); return; }
  if (nav === "topics" && session.mode === "drill") { session.view = "topics"; render(); return; }
  if (nav === "back-play") { session.view = "play"; render(); return; }
  if (nav === "review") { session.view = "review"; session.reveal = true; session.index = 0; render(); return; }
});

window.addEventListener("keydown", (event) => {
  const target = event.target;
  if (event.key === "Escape") {
    const menu = app.querySelector<HTMLDetailsElement>(closableMenus);
    if (menu) {
      menu.removeAttribute("open");
      menu.querySelector("summary")?.focus();
      return;
    }
  }
  if (event.key === "Enter" && session.mode === "drill" && target instanceof HTMLInputElement && target.classList.contains("drill-jump-input")) {
    event.preventDefault();
    submitDrillJump();
    return;
  }
  if (target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable='true']")) return;
  if (session.mode !== "drill" || (session.view !== "play" && session.view !== "review")) return;

  const key = event.key.toUpperCase();
  if (["A", "B", "C", "D"].includes(key) && session.view === "play" && !session.reveal) {
    event.preventDefault();
    selectChoice(key as ChoiceId);
    return;
  }
  if (event.key === "ArrowLeft") {
    event.preventDefault();
    moveDrill(-1);
    return;
  }
  if (event.key === "ArrowRight") {
    event.preventDefault();
    moveDrill(1);
  }
});

render();
