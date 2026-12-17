// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { getSubjects } from "../src/domain/catalog";
import { getQuestions } from "../src/data";
import { loadStudyLast } from "../src/state/storage";

const app = () => document.querySelector("#app")!;
function click(query: string) {
  const element = app().querySelector<HTMLElement>(query);
  expect(element, query).not.toBeNull();
  element!.click();
}
const expansionGroups = [
  ["3dp", "junior", 2], ["3dp", "senior", 3],
  ["ise", "junior", 2], ["ise", "senior", 2],
] as const;

beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.clear();
  vi.stubGlobal("CSS", { escape: (value: string) => value.replace(/["\\]/g, "\\$&") });
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  await import("../src/main");
});

describe("新增備考組：入口、來源、作答、進度及閱讀", () => {
  for (const [cert, level, count] of expansionGroups) {
    const list = getSubjects(cert, level);
    it(`${cert} ${level} 科目完整並可作答、續作及進入學習主題`, async () => {
      expect(list).toHaveLength(count);
      for (const subject of list) {
        click(`[data-cert="${cert}"]`);
        click(`[data-level="${level}"]`);
        click(`[data-subject="${subject.id}"]`);
        expect(app().querySelector('[data-mode="exam"]')).toBeNull();
        const sourceLinks = [...app().querySelectorAll<HTMLAnchorElement>('section[aria-label="iPAS 官方資料"] a')];
        expect(sourceLinks.length).toBeGreaterThanOrEqual(2);
        expect(sourceLinks.every((a) => /^(www\.ipas\.org\.tw|ipd\.nat\.gov\.tw)$/.test(new URL(a.href).hostname))).toBe(true);
        click('[data-mode="drill"]');
        const bank = getQuestions(subject.id);
        expect(bank.length).toBeGreaterThanOrEqual(12);
        expect(new Set(bank.map((q) => q.answer)).size).toBe(4);
        expect(bank.every((q) => q.source === "generated" && q.explanation && new Set(q.choices.map((c) => c.text)).size === 4)).toBe(true);
        expect(app().textContent).toContain("AI 命題・待複審");
        click(`[data-choice="${bank[0].answer}"]`);
        expect(app().querySelector(".answer-summary")).not.toBeNull();
        click('[data-nav="quit"]');
        click(`[data-subject="${subject.id}"]`);
        expect(app().textContent).toContain("已作答 1 題");
        click('[data-nav="back"]');
        click('[data-nav="back"]');
        click('[data-nav="home"]');
      }
      click('[data-nav="study"]');
      await vi.waitFor(() => expect(app().querySelector(`[data-study-cert="${cert}"]`)).not.toBeNull(), { timeout: 20000 });
      click(`[data-study-cert="${cert}"]`);
      const studyLink = `.study-node[data-study-open^="${list[0].id}|"]`;
      click(studyLink);
      expect(app().textContent).toContain("備考");
      expect(loadStudyLast().nodes[cert]).toMatch(new RegExp(`^${list[0].id}\\|`));
      click('[data-nav="study"]');
      click('[data-nav="home"]');
    }, 30000);
  }
});
