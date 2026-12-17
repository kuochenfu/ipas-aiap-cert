// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { expansionTopicCode } from "../src/data/expansion";
import { extendedReading2026, getExtendedReading } from "../src/data/extendedReading";
const expandedSubjectIds = ["3dp-l11", "3dp-l12", "3dp-l21", "3dp-l22", "3dp-l23", "ise-i11", "ise-i12", "ise-i21", "ise-i22"];

it("每條來源至少可對應一個真實節點，且涵蓋 3D 與資安的初、中級九科", () => {
  const ids = new Set<string>();
  const subjects = new Set<string>();
  for (const card of extendedReading2026) {
    expect(ids.has(card.id)).toBe(false);
    ids.add(card.id);
    expect(card.date).toMatch(/^2026-\d{2}-\d{2}$/);
    expect([card.title, card.status, card.summary, card.scenario, card.limits, card.trend, card.question, card.answer].every((text) => text.trim().length > 0)).toBe(true);
    expect(card.sources.length).toBeGreaterThan(0);
    for (const source of card.sources) {
      expect(new URL(source.url).protocol).toBe("https:");
      expect(source.title.trim()).toBeTruthy();
      expect(source.locator.trim()).toBeTruthy();
    }
    for (const entry of card.subjects) {
      const [subject, id] = entry.split(":");
      subjects.add(subject);
      const code = expansionTopicCode(subject, id);
      expect(code, entry).toBeTruthy();
      expect(getExtendedReading(subject, code!).map(({ id }) => id)).toContain(card.id);
    }
  }
  expect(subjects).toEqual(new Set(expandedSubjectIds));
  expect(getExtendedReading("junior-ai-basics", "L111")).toEqual([]);
});

it("由既有學習主題開進 3D 與資訊安全，保留來源和答案收合", async () => {
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.clear();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("CSS", { escape: (value: string) => value });
  await import("../src/main");
  const app = document.querySelector("#app")!;
  const click = (selector: string) => {
    const node = app.querySelector<HTMLElement>(selector);
    expect(node, selector).toBeTruthy();
    node!.click();
  };
  click('[data-nav="study"]');
  await vi.waitFor(() => expect(app.querySelector('[data-study-cert="3dp"]')).toBeTruthy(), { timeout: 20_000 });
  for (const [cert, subject, topic] of [["3dp", "3dp-l23", "L25103"], ["ise", "ise-i12", "emerging"]]) {
    click(`[data-study-cert="${cert}"]`);
    const code = expansionTopicCode(subject, topic)!;
    const rowSelector = `[data-study-open="${subject}|${code}"]`;
    expect(app.querySelector(rowSelector)?.textContent).toContain("延伸閱讀");
    click(rowSelector);
    await vi.waitFor(() => expect(app.querySelector(".extended-reading-card")).toBeTruthy());
    const section = app.querySelector("#sec-links")!;
    expect(section.textContent).toContain("非 iPAS 官方講義或試題");
    expect(section.querySelector("details")?.open).toBe(false);
    expect(section.querySelector("details p")?.textContent).toBeTruthy();
    expect(section.querySelector('a[target="_blank"][rel="noopener noreferrer"]')?.getAttribute("href")).toMatch(/^https:\/\//);
    expect(app.querySelector('[data-study-jump="sec-links"]')).toBeTruthy();
    click('[data-nav="study"]');
  }
}, 30_000);

it("AI 資安導讀涵蓋四個資安科目，不出現在 3D 列印課程", () => {
  const aiIds = ["astra-multimodal-boundary", "multimodal-content-vs-authority", "ot-sensor-integrity", "easa-sensor-degrade", "multimodal-action-gate"];
  const cards = extendedReading2026.filter(({ id }) => aiIds.includes(id));
  expect(cards.map(({ id }) => id).sort()).toEqual([...aiIds].sort());
  const subjects = new Set(cards.flatMap(({ subjects }) => subjects.map((entry) => entry.split(":")[0])));
  expect(subjects).toEqual(new Set(["ise-i11", "ise-i12", "ise-i21", "ise-i22"]));
  expect(cards.find(({ id }) => id === "ot-sensor-integrity")?.answer).toContain("UNKNOWN");
  expect(cards.find(({ id }) => id === "astra-multimodal-boundary")?.limits).toContain("不能把結果當成實體相機");
});
