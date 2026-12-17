import content from "./extended-reading-2026.json";
import { expansionTopicCode } from "./expansion";

export type ExtendedReading = {
  id: string;
  subjects: string[];
  date: string;
  status: string;
  title: string;
  summary: string;
  scenario: string;
  limits: string;
  trend: string;
  question: string;
  answer: string;
  sources: { title: string; url: string; locator: string }[];
};

export const extendedReading2026: readonly ExtendedReading[] = content;
const byNode = new Map<string, ExtendedReading[]>();
for (const card of extendedReading2026) {
  for (const entry of card.subjects) {
    const [subject, topic] = entry.split(":");
    const code = expansionTopicCode(subject, topic);
    if (!code) throw new Error(`延伸閱讀「${card.id}」無法對應節點：${entry}`);
    const key = `${subject}|${code}`;
    const cards = byNode.get(key) ?? [];
    if (!cards.some(({ id }) => id === card.id)) cards.push(card);
    byNode.set(key, cards);
  }
}
for (const cards of byNode.values()) cards.sort((a, b) => b.date.localeCompare(a.date));

export const getExtendedReading = (subjectId: string, code: string): readonly ExtendedReading[] =>
  byNode.get(`${subjectId}|${code}`) ?? [];
