// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getOfficialDoc, officialDocs, officialGroups } from "../src/data/official";
import { emptyOfficialRun, officialResults, officialStorageKey, readOfficialRun, toggleOfficialAnswer, writeOfficialRun } from "../src/state/officialPractice";

const required = Array.from({ length: 17 }, (_, i) => `d${String(i + 1).padStart(2, "0")}`);
const paperIds = ["d03", "d04", "d05", "d06", "d10", "d11", "d12", "d13"];
const oldProgress = "ipas-aiap-drill-progress";

describe("17 份官方 PDF 的站內驗收", () => {
  it("17 份文件無漏件、無重複，且逐份可回到公開官方來源", () => {
    expect(officialDocs.map((x) => x.id)).toEqual(required);
    expect(officialGroups.flatMap((x) => [...x.ids]).sort()).toEqual(required);
    expect(new Set(officialDocs.map((x) => x.sha256)).size).toBe(17);
    for (const doc of officialDocs) {
      expect(doc.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(new URL(doc.url).hostname).toBe("www.ipas.org.tw");
      expect(doc.cards.length, doc.id).toBeGreaterThan(0);
      for (const card of doc.cards) {
        expect(card.summary.length, doc.id).toBeGreaterThan(15);
        expect(card.selfCheck.length, doc.id).toBeGreaterThan(8);
        const locators = card.pages.match(/\d+/g)?.map(Number) ?? [];
        expect(locators.length, doc.id).toBeGreaterThan(0);
        expect(locators.every((p) => p > 0 && p <= doc.pages), doc.id).toBe(true);
      }
    }
  });
  it("8 份原卷的 380 筆題號、選項形狀與 PDF 頁碼完整；不誤增紙筆或實作模擬", () => {
    expect(officialDocs.filter((doc) => doc.paper).map((doc) => doc.id)).toEqual(paperIds);
    expect(officialDocs.flatMap((doc) => doc.paper?.entries ?? [])).toHaveLength(380);
    for (const id of paperIds) {
      const doc = getOfficialDoc(id)!;
      const qs = doc.paper!.entries;
      expect(qs.map((q) => q.number)).toEqual(Array.from({ length: doc.expected }, (_, i) => i + 1));
      for (const q of qs) {
        expect(q.page).toBeGreaterThanOrEqual(1);
        expect(q.page).toBeLessThanOrEqual(doc.pages);
        expect(q.answer).toBe([...new Set(q.answer)].sort().join(""));
        expect(q.answer).toMatch(q.kind === "single" ? /^[A-D]$/ : /^[A-D]{1,4}$/);
        if (q.kind === "multiple") expect(q.answer.length).toBeGreaterThan(1);
      }
      if (id === "d12" || id === "d13") {
        expect(qs.filter((q) => q.kind === "multiple")).toHaveLength(10);
        expect(new Set(qs.flatMap((q) => q.group ? [q.group] : [])).size).toBe(5);
      }
    }
  });
});

describe("原卷練習狀態", () => {
  beforeEach(() => localStorage.clear());

  it("複選以組合核對，順序一致；單選重選可取消", () => {
    const doc = getOfficialDoc("d12")!;
    const q = doc.paper!.entries.find((x) => x.kind === "multiple")!;
    const run = emptyOfficialRun();
    let choices = "";
    for (const letter of [...q.answer].reverse()) choices = toggleOfficialAnswer(q, choices, letter);
    run.answers[q.number] = choices;
    expect(officialResults(doc, run)).toEqual({ right: 1, wrong: 0, unanswered: 39, total: 40 });
    run.answers[q.number] = toggleOfficialAnswer(q, choices, choices[0]);
    expect(officialResults(doc, run).wrong).toBe(1);
    const single = doc.paper!.entries.find((x) => x.kind === "single")!;
    expect(toggleOfficialAnswer(single, "B", "D")).toBe("D");
    expect(toggleOfficialAnswer(single, "D", "D")).toBe("");
  });
  it("每份原卷各自儲存；複選保留，壞紀錄丟棄，不改 AIAP/AIoT 進度", () => {
    const doc = getOfficialDoc("d12")!;
    const q = doc.paper!.entries.find((x) => x.kind === "multiple")!;
    const single = doc.paper!.entries[0];
    localStorage.setItem(oldProgress, '{"legacy":true}');
    writeOfficialRun(doc, { answers: { [q.number]: "AD", [single.number]: "BC" }, deadline: null, submitted: false });
    expect(readOfficialRun(doc).answers).toEqual({ [q.number]: "AD" });
    expect(readOfficialRun(getOfficialDoc("d13")!).answers).toEqual({});
    expect(localStorage.getItem(oldProgress)).toBe('{"legacy":true}');
  });
  it("計時會跨頁維持，到期後不接受變更；另一版本不繼承舊答卷", () => {
    const doc = getOfficialDoc("d03")!;
    const deadline = Date.now() - 1000;
    writeOfficialRun(doc, { answers: { 1: "A" }, deadline, submitted: false });
    expect(readOfficialRun(doc)).toEqual({ answers: { 1: "A" }, deadline, submitted: true });
    expect(readOfficialRun({ ...doc, sha256: "another" })).toEqual(emptyOfficialRun());
  });
});

describe("從首頁與科目入口逐份開啟實際介面", () => {
  const app = () => document.querySelector("#app")!;
  const click = (s: string) => {
    const target = app().querySelector<HTMLElement>(s);
    expect(target, s).not.toBeNull();
    target!.click();
  };
  beforeAll(async () => {
    document.body.innerHTML = '<div id="app"></div>';
    localStorage.clear();
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await import("../src/main");
  });

  it("17 份逐一進頁都有自我檢查、可展開筆記，且 PDF 連結符合原檔", () => {
    click('[data-nav="official"]');
    expect(app().querySelectorAll('[data-official-doc]')).toHaveLength(17);
    for (const doc of officialDocs) {
      click(`[data-official-doc="${doc.id}"]`);
      expect(app().querySelector("h1")?.textContent).toBe(doc.title);
      expect(app().querySelectorAll(".official-study-card details")).toHaveLength(doc.cards.length);
      expect(app().querySelector("main a")?.getAttribute("href")).toBe(doc.url);
      expect(app().querySelectorAll(".official-answer-row")).toHaveLength(doc.expected);
      if (doc.paper) expect(app().querySelector(".official-answer-row")?.textContent).not.toContain("官方答案");
      click('[data-nav="official-list"]');
    }
    click('[data-nav="official-exit"]');
  });

  it("從資安中級進入原卷，複選可續作、計時、交卷及只看錯題", async () => {
    const doc = getOfficialDoc("d12")!;
    const multi = doc.paper!.entries.find((x) => x.kind === "multiple")!;
    click('[data-cert="ise"]');
    click('[data-level="senior"]');
    click('[data-subject="ise-i21"]');
    click('[data-official-scope="ise-i21"]');
    expect(app().querySelectorAll("[data-official-doc]")).toHaveLength(3);
    click('[data-official-doc="d12"]');
    click('[data-nav="official-start"]');
    const deadline = readOfficialRun(doc).deadline;
    expect(deadline).toBeGreaterThan(Date.now());
    for (const x of multi.answer) click(`[data-official-choice="${multi.number}:${x}"]`);
    expect(readOfficialRun(doc).answers[multi.number]).toBe(multi.answer);
    expect(localStorage.getItem(officialStorageKey(doc))).toContain(multi.answer);
    click('[data-nav="official-list"]');
    click('[data-official-doc="d12"]');
    expect(readOfficialRun(doc).deadline).toBe(deadline);
    expect(app().querySelector(`[data-official-choice="${multi.number}:${multi.answer[0]}"]`)?.getAttribute("aria-pressed")).toBe("true");
    click('[data-nav="official-submit"]');
    await vi.waitFor(() => expect(app().textContent).toContain("答對 1・答錯 0・未答 39"));
    click('[data-nav="official-filter"]');
    expect(app().querySelectorAll(".official-answer-row")).toHaveLength(39);
    expect(app().querySelector("#official-d12-q" + multi.number)).toBeNull();
    click('[data-nav="official-reset"]');
    await vi.waitFor(() => expect(readOfficialRun(doc)).toEqual(emptyOfficialRun()));
    click('[data-nav="official-list"]');
    click('[data-nav="official-exit"]');
  });
});
