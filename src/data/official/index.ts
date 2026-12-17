import manifest from "./manifest.json";

export type OfficialCard = { title: string; pages: string; summary: string; selfCheck: string };
export type OfficialItem = {
  number: number;
  answer: string;
  page: number;
  kind: "single" | "multiple";
  group?: string;
};
type Guide = { id: string; cards: OfficialCard[]; paper?: { entries: OfficialItem[]; notes: string } };
type Source = Omit<(typeof manifest)[number], "kind"> & { kind: "guide" | "exam" | "rules" | "errata" };
export type OfficialDoc = Source & Omit<Guide, "id">;

const files = import.meta.glob<{ docs: Guide[] }>("./deep-*.json", { eager: true, import: "default" });
const guides = Object.values(files).flatMap((x) => x.docs);
const byId = new Map(guides.map((g) => [g.id, g]));
if (byId.size !== guides.length) throw new Error("iPAS 文件導讀的 ID 重複");
export const officialDocs: OfficialDoc[] = (manifest as Source[]).map((doc) => ({
  ...doc,
  cards: byId.get(doc.id)?.cards ?? [],
  paper: byId.get(doc.id)?.paper,
}));
export const getOfficialDoc = (id?: string) => officialDocs.find((doc) => doc.id === id);
export const officialGroups = [
  { title: "3D 列印初級", ids: ["d01","d02","d03","d04","d05","d06"] },
  { title: "3D 列印初、中級共用", ids: ["d07","d16"] },
  { title: "資訊安全初級", ids: ["d08","d09","d10","d11","d15"] },
  { title: "資訊安全中級", ids: ["d12","d13"] },
  { title: "資安與電腦應試規則", ids: ["d14","d17"] },
] as const;
