export interface SavedAchievement {
  sourceId: string;
  title: string;
  category: string;
  description: string | null;
  savedAt: string | null;
  revision?: string | null;
}

export interface AchievementPage {
  version: 1;
  items: SavedAchievement[];
  next: string | null;
}

export function matchingAchievements(items: SavedAchievement[], search: string) {
  const term = search.trim().toLowerCase();
  return items.filter(item =>
    [item.title, item.category.replaceAll("_", " "), item.description ?? ""]
      .some(value => value.toLowerCase().includes(term))
  );
}

export function achievementExport(items: SavedAchievement[]) {
  return JSON.stringify({
    version: 1,
    achievements: items.map(({sourceId, title, category, description, savedAt}) =>
      ({sourceId, title, category, description, savedAt})),
  }, null, 2);
}
