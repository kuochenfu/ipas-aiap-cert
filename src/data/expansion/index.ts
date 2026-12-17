import type { ChoiceId, Question, ReadingLink, SubjectStudyGuide } from "../types";

type Source = { label: string; url: string };
type Topic = { id: string; title: string; summary: string; exercise?: string[] };
type Item = { topic: string; prompt: string; options: string[]; answer: number; explanation: string };
type ExpansionSubject = { id: string; title: string; topics: Topic[]; questions: Item[]; official: Source[] };
type Package = { subjects: ExpansionSubject[] };

const packs = import.meta.glob<Package>("./*.json", { eager: true, import: "default" });
const entries = Object.values(packs).flatMap(({ subjects }) => subjects);
export const expansionIds = new Set(entries.map(({ id }) => id));

const choiceIds: ChoiceId[] = ["A", "B", "C", "D"];
const codeAt = (s: ExpansionSubject, i: number) => `${s.id.toUpperCase()}.${String(i + 1).padStart(2, "0")}`;
/** Maps a source topic ID (e.g. L25103) to the stable rendered reader code. */
export const expansionTopicCode = (subjectId: string, topicId: string): string | undefined => {
  const entry = entries.find((s) => s.id === subjectId);
  const index = entry?.topics.findIndex(({ id }) => id === topicId) ?? -1;
  return entry && index >= 0 ? codeAt(entry, index) : undefined;
};
const linksFor = (s: ExpansionSubject): ReadingLink[] =>
  s.official.map(({ label, url }) => ({ title: label, url }));

export const expansionSources = Object.fromEntries(entries.map((s) => [s.id, linksFor(s)]));
export const expansionNodes = Object.fromEntries(entries.map((s) => [
  s.id, s.topics.map((t, i) => ({ code: codeAt(s, i), name: t.title })),
]));
export const expansionQuestions: Record<string, Question[]> = Object.fromEntries(entries.map((s) => {
  const nodes = new Map(s.topics.map((t, i) => [t.id, `${codeAt(s, i)} ${t.title}`]));
  return [s.id, s.questions.map((q, i): Question => {
    const topic = nodes.get(q.topic);
    const answer = choiceIds[q.answer];
    if (!topic || !answer || q.options.length !== 4) throw new Error(`${s.id}: invalid item ${i + 1}`);
    return {
      id: `${s.id}-intro-${String(i + 1).padStart(3, "0")}`,
      subjectId: s.id,
      prompt: q.prompt,
      choices: q.options.map((text, j) => ({ id: choiceIds[j], text })),
      answer,
      explanation: q.explanation,
      topic,
      difficulty: "中",
      source: "generated",
      sourceRef: "自編入門練習，非 iPAS 官方試題",
    };
  })];
}));

export const expansionGuides: SubjectStudyGuide[] = entries.map((s) => ({
  subjectId: s.id,
  topics: s.topics.map((t, i) => ({
    code: codeAt(s, i),
    title: t.title,
    contents: [t.summary],
    notes: [{ heading: "備考筆記（非官方講義）", items: [{ text: t.summary }] },
      ...(t.exercise ? [{ heading: "自編演練與自評要點", items: t.exercise.map((text) => ({ text })) }] : [])],
    links: linksFor(s),
  })),
}));
