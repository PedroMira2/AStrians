export interface PaletteSearchItem {
  id: string;
  label: string;
  group: string;
  shortcut?: string;
}

export interface PaletteSection<T> {
  group: string;
  items: Array<{ item: T; index: number }>;
}

export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function scoreText(query: string, text: string): number | null {
  const target = normalize(text);
  if (!query || !target) return null;

  const direct = target.indexOf(query);
  if (direct >= 0) return 1000 - direct * 2 + (direct === 0 ? 60 : 0);

  let cursor = 0;
  let score = 0;
  let streak = 0;
  for (const char of query) {
    const found = target.indexOf(char, cursor);
    if (found === -1) return null;
    streak = found === cursor ? streak + 1 : 0;
    score += 10 + streak * 6 - Math.min(found - cursor, 6);
    cursor = found + 1;
  }
  return score;
}

function scoreItem(query: string, item: PaletteSearchItem): number | null {
  const label = scoreText(query, item.label);
  const group = scoreText(query, item.group);
  const shortcut = item.shortcut ? scoreText(query, item.shortcut) : null;
  if (label === null && group === null && shortcut === null) return null;
  return Math.max(
    label === null ? -Infinity : label * 1.2,
    group === null ? -Infinity : group * 0.6,
    shortcut === null ? -Infinity : shortcut * 0.8
  );
}

export function buildPaletteSections<T extends PaletteSearchItem>(
  items: T[],
  query: string,
  recentIds: string[]
): { flat: T[]; sections: Array<PaletteSection<T>> } {
  const normalized = normalize(query);

  let ordered: T[];
  if (!normalized) {
    const byId = new Map(items.map((item) => [item.id, item]));
    const recents = recentIds
      .map((id) => byId.get(id))
      .filter((item): item is T => Boolean(item));
    const recentSet = new Set(recents.map((item) => item.id));
    ordered = [...recents, ...items.filter((item) => !recentSet.has(item.id))];
  } else {
    ordered = items
      .map((item, index) => ({ item, index, score: scoreItem(normalized, item) }))
      .filter((entry): entry is { item: T; index: number; score: number } => entry.score !== null)
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .map((entry) => entry.item);
  }

  const recentSet = normalized ? new Set<string>() : new Set(recentIds);
  const sections: Array<PaletteSection<T>> = [];
  ordered.forEach((item, index) => {
    const group = recentSet.has(item.id) ? 'Recentes' : item.group;
    let section = sections.find((entry) => entry.group === group);
    if (!section) {
      section = { group, items: [] };
      sections.push(section);
    }
    section.items.push({ item, index });
  });

  return { flat: ordered, sections };
}
