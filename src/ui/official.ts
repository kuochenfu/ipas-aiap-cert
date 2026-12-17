import { getOfficialDoc, officialDocs, officialGroups, type OfficialDoc } from "../data/official";
import { officialRemaining, officialResults, type OfficialRun } from "../state/officialPractice";
import { escapeHtml as e } from "./escape";

const typeLabel = { guide: "學習指引", exam: "公告試題", rules: "應試／行政", errata: "勘誤" };
const escapeUrl = (doc: OfficialDoc, page?: number) => e(doc.url + (page ? `#page=${page}` : ""));
const domId = (doc: OfficialDoc, number: number) => `official-${doc.id}-q${number}`;
const openPdf = (doc: OfficialDoc, label = "開啟 iPAS 官方 PDF", page?: number) =>
  `<a href="${escapeUrl(doc, page)}" target="_blank" rel="noopener noreferrer">${e(label)}</a>`;

export function renderOfficialDesk(scope: string | undefined, progress: (doc: OfficialDoc) => OfficialRun): string {
  const selected = (doc: OfficialDoc) => !scope || doc.scope.includes(scope);
  const visible = officialDocs.filter(selected);
  return `<header class="topbar"><button class="back" data-nav="official-exit">返回</button><h1>官方資料與考前準備</h1></header>
  <main class="official-desk">
    <p>讀站內導讀 → 做自我檢查 → 搭配原卷限時答題。原卷由 iPAS 官網開啟，本站提供題號作答、核對和錯題定位。</p>
    <p><strong>${visible.length} 份文件</strong>・頁碼皆指 PDF 閱讀器頁碼，不是頁腳頁碼。</p>
    ${scope ? '<button class="back" data-nav="official-all">看全部 17 份</button>' : ""}
    ${officialGroups.map(({ title, ids }) => {
      const group = ids.map(getOfficialDoc).filter((doc): doc is OfficialDoc => !!doc && selected(doc));
      if (!group.length) return "";
      return `<section class="official-group"><h2>${e(title)}</h2>
        ${group.map((doc) => {
          const p = progress(doc);
          const state = p.submitted ? "・已交卷" : Object.keys(p.answers).length ? `・已作答 ${Object.keys(p.answers).length} 題` : "";
          return `<button type="button" class="subject-card official-doc-card" data-official-doc="${doc.id}">
            <span class="subject-code">${doc.id.toUpperCase()}・${typeLabel[doc.kind]}</span>
            <span class="subject-name">${e(doc.title)}</span>
            <span class="subject-stats">${doc.cards.length} 組導讀／自我檢查${doc.expected ? `・${doc.expected} 題原卷${state}` : ""}</span>
          </button>`;
        }).join("")}
      </section>`;
    }).join("")}
  </main>`;
}

export function renderOfficialDoc(doc: OfficialDoc, run: OfficialRun, reviewOnly: boolean): string {
  const items = doc.paper?.entries ?? [];
  const result = officialResults(doc, run);
  const extra = doc.paper ? `<section class="official-paper">
    <h2>原卷作答與檢討</h2>
    <p>${e(doc.paper.notes)} 請在另一視窗看官方題目；這裡不重刊題幹或選項。複選須完全符合答案才算答對，只用於自我檢查，不換算官方分數、給分或及格判定。</p>
    <p>${openPdf(doc)}・${doc.minutes} 分鐘・${items.length}／${doc.expected} 題有可核對答案</p>
    ${items.length ? `<div class="official-actions">
      ${run.submitted ? `<strong>答對 ${result.right}・答錯 ${result.wrong}・未答 ${result.unanswered}</strong>
      <button class="back" data-nav="official-filter">${reviewOnly ? "顯示全部題" : "只看錯題與未答"}</button>
      <button class="back" data-nav="official-reset">重做這一卷</button>` : `
      <strong id="official-count" aria-live="polite">已作答 ${Object.keys(run.answers).length}／${items.length}</strong>
      ${run.deadline === null ? `<button class="back" data-nav="official-start">開始 ${doc.minutes} 分鐘計時</button>` :
        `<span>剩餘 <time id="official-time">${officialRemaining(run.deadline)}</time></span>`}
      <button class="back" data-nav="official-submit">交卷並檢討</button>`}
      <span id="official-save-status" role="status"></span>
    </div>
    <div class="official-answer-list">${items.filter((q) => !run.submitted || !reviewOnly || run.answers[q.number] !== q.answer).map((q, i, shown) => {
      const selected = run.answers[q.number] ?? "";
      const group = q.group && (i === 0 || shown[i-1].group !== q.group) ? `<h3>${e(q.group)}</h3>` : "";
      return `${group}<div class="official-answer-row" id="${domId(doc, q.number)}">
        <div><strong>第 ${q.number} 題</strong> ${q.kind === "multiple" ? "複選" : "單選"}・${openPdf(doc, `原卷第 ${q.page} 頁`, q.page)}</div>
        <div class="official-options" role="group" aria-label="第 ${q.number} 題作答">
          ${run.submitted
            ? `<span>${!selected ? "未答" : selected === q.answer ? "答對" : "答錯"}・你的答案：${e(selected || "—")}・官方答案：${e(q.answer)}</span>`
            : [..."ABCD"].map((letter) =>
              `<button type="button" class="back" aria-label="第 ${q.number} 題 選項 ${letter}" aria-pressed="${selected.includes(letter)}" data-official-choice="${q.number}:${letter}">${letter}</button>`
            ).join("")}
        </div>
      </div>`;
    }).join("")}</div>` : ""}</section>` : "";

  return `<header class="topbar"><button class="back" data-nav="official-list">資料目錄</button><h1>${e(doc.title)}</h1></header>
  <main class="official-desk">
    <p>${typeLabel[doc.kind]}・${doc.pages} 頁・${openPdf(doc)}</p>
    <h2>考前導讀與自我檢查</h2>
    <p>先回答每張卡的問題，再展開筆記核對。對照原檔時請用 PDF 頁碼。</p>
    <div class="official-cards">${doc.cards.map((c) => {
      const first = Number(c.pages.match(/\d+/)?.[0]);
      return `<article class="official-study-card">
        <h3>${e(c.title)}</h3><p>PDF ${e(c.pages)} 頁・${openPdf(doc, "跳到原檔", first)}</p>
        <p><strong>自我檢查：</strong>${e(c.selfCheck)}</p>
        <details><summary>看重點筆記</summary><p>${e(c.summary)}</p></details>
      </article>`;
    }).join("")}</div>
    ${extra}
  </main>`;
}
