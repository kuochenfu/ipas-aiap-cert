import type { OfficialDoc, OfficialItem } from "../data/official";

const PREFIX = "ipas-official-practice-v1:";
export type OfficialRun = { answers: Record<number, string>; deadline: number | null; submitted: boolean };
export const emptyOfficialRun = (): OfficialRun => ({ answers: {}, deadline: null, submitted: false });
export const officialStorageKey = (doc: OfficialDoc) => `${PREFIX}${doc.id}:${doc.sha256}`;
const alphabet = /^[A-D]$/;
const canonical = (value: string) => [...new Set(value)].sort().join("");
export const isOfficialAnswer = (q: OfficialItem, value: unknown): value is string =>
  typeof value === "string" && /^[A-D]{1,4}$/.test(value)
    && value === canonical(value) && (q.kind !== "single" || value.length === 1);

export function readOfficialRun(doc: OfficialDoc): OfficialRun {
  try {
    const raw = JSON.parse(localStorage.getItem(officialStorageKey(doc)) ?? "null");
    if (!raw || typeof raw !== "object") return emptyOfficialRun();
    const answers: OfficialRun["answers"] = {};
    for (const q of doc.paper?.entries ?? []) {
      const answer = raw.answers?.[q.number];
      if (isOfficialAnswer(q, answer)) answers[q.number] = answer;
    }
    const deadline = typeof raw.deadline === "number" && Number.isFinite(raw.deadline) ? raw.deadline : null;
    return { answers, deadline, submitted: raw.submitted === true || (deadline !== null && deadline <= Date.now()) };
  } catch {
    return emptyOfficialRun();
  }
}
export function writeOfficialRun(doc: OfficialDoc, run: OfficialRun): boolean {
  try {
    localStorage.setItem(officialStorageKey(doc), JSON.stringify(run)); return true;
  } catch {
    return false;
  }
}
export function toggleOfficialAnswer(q: OfficialItem, current: string, choice: string): string {
  if (!alphabet.test(choice)) return current;
  if (q.kind === "single") return current === choice ? "" : choice;
  return current.includes(choice) ? current.replace(choice, "") : canonical(current + choice);
}
export function officialResults(doc: OfficialDoc, run: OfficialRun) {
  const entries = doc.paper?.entries ?? [];
  const right = entries.filter((q) => run.answers[q.number] === q.answer).length;
  const unanswered = entries.filter((q) => !run.answers[q.number]).length;
  return { right, wrong: entries.length - right - unanswered, unanswered, total: entries.length };
}
export function officialRemaining(deadline: number, now = Date.now()): string {
  const remain = Math.max(0, Math.ceil((deadline - now) / 1000));
  return `${String(Math.floor(remain / 60)).padStart(2, "0")}:${String(remain % 60).padStart(2, "0")}`;
}
