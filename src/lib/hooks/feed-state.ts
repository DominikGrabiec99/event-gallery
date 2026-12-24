/**
 * Czyste operacje na liście „od najnowszych” (galeria, księga gości, moderacja):
 * scalanie, przeładowanie wczytanego zakresu i wiek linków do plików.
 */
import {
  encodeCursor,
  type FeedItemBase,
  type FeedPage,
} from "@/lib/validation/feed";

/** `since` cofamy o zakładkę: równoległe zapisy mogą dotrzeć z opóźnieniem. */
const SINCE_OVERLAP_MS = 5_000;
/** Linków starszych niż tyle nie trzymamy (presigned URL działa min. 1 h). */
const URL_MAX_AGE_MS = 45 * 60 * 1000;
/** Przy scalaniu zostawiamy tylko linki młodsze — inne podmieniamy na świeże. */
const URL_REUSE_MS = 30 * 60 * 1000;

type FileUrls = { id: string; url: string; thumbUrl: string | null };

/** Nowsza wersja elementu z dotychczasowymi linkami (nie przerywa np. filmu). */
export type KeepUrls<T> = (previous: T, next: T) => T;

export type FeedData<T> = {
  items: T[];
  nextCursor: string | null;
  revision: number;
  /** Kiedy wydano linki elementu (id → `issuedAt`, zegar serwera). */
  urlsAt: ReadonlyMap<string, number>;
};

export type FeedFetcher<T extends FeedItemBase> = (params: {
  cursor?: string;
  since?: number;
}) => Promise<FeedPage<T>>;

export function keepMediaUrls<T extends FileUrls>(previous: T, next: T): T {
  return {
    ...next,
    url: previous.url,
    thumbUrl: previous.thumbUrl ?? next.thumbUrl,
  };
}

/** Ujemne, gdy `a` stoi na liście przed `b` (malejąco po publishedAt, id). */
function compareKeys(a: FeedItemBase, b: FeedItemBase): number {
  if (a.publishedAt !== b.publishedAt) return b.publishedAt - a.publishedAt;
  if (a.id === b.id) return 0;
  return a.id > b.id ? -1 : 1;
}

/**
 * Nowsze wersje elementów, z zachowaniem młodych linków i ich wieku. Wiek to
 * różnica czasów z serwera, więc zegar telefonu nie ma znaczenia.
 */
function refreshItems<T extends FeedItemBase>(
  previous: Pick<FeedData<T>, "items" | "urlsAt">,
  { items: incoming, issuedAt: now }: Pick<FeedPage<T>, "items" | "issuedAt">,
  keepUrls: KeepUrls<T>,
) {
  const known = new Map(previous.items.map((item) => [item.id, item]));
  const urlsAt = new Map<string, number>();
  const items = incoming.map((item) => {
    const old = known.get(item.id);
    const issuedAt = previous.urlsAt.get(item.id);
    if (old && issuedAt !== undefined && now - issuedAt < URL_REUSE_MS) {
      urlsAt.set(item.id, issuedAt);
      return keepUrls(old, item);
    }
    urlsAt.set(item.id, now);
    return item;
  });
  return { items, urlsAt };
}

export function createFeedData<T extends FeedItemBase>(
  page: FeedPage<T> | null,
): FeedData<T> {
  const items = page?.items ?? [];
  return {
    items,
    nextCursor: page?.nextCursor ?? null,
    revision: page?.revision ?? 0,
    urlsAt: new Map(items.map((item) => [item.id, page!.issuedAt])),
  };
}

/** Cała lista zastąpiona nowym odczytem. */
export function replaceFeed<T extends FeedItemBase>(
  data: FeedData<T>,
  page: FeedPage<T>,
  keepUrls: KeepUrls<T>,
): FeedData<T> {
  return {
    ...refreshItems(data, page, keepUrls),
    nextCursor: page.nextCursor,
    revision: page.revision,
  };
}

/** Dokłada elementy, a znane podmienia nowszą wersją. */
export function mergeFeed<T extends FeedItemBase>(
  data: FeedData<T>,
  incoming: Pick<FeedPage<T>, "items" | "issuedAt">,
  keepUrls: KeepUrls<T>,
): FeedData<T> {
  const fresh = refreshItems(data, incoming, keepUrls);
  const byId = new Map(data.items.map((item) => [item.id, item]));
  for (const item of fresh.items) byId.set(item.id, item);
  return {
    ...data,
    items: [...byId.values()].sort(compareKeys),
    urlsAt: new Map([...data.urlsAt, ...fresh.urlsAt]),
  };
}

function hasStaleUrls<T>(data: FeedData<T>, now: number): boolean {
  return [...data.urlsAt.values()].some(
    (issuedAt) => now - issuedAt >= URL_MAX_AGE_MS,
  );
}

/**
 * Strony od góry aż do miejsca, w którym był najstarszy wczytany element
 * (mógł już zniknąć), albo do końca listy. Numer rewizji z pierwszej strony:
 * zmiana w trakcie przebiegu spowoduje kolejne przeładowanie.
 */
async function loadRange<T extends FeedItemBase>(
  fetchPage: FeedFetcher<T>,
  oldest: FeedItemBase,
): Promise<FeedPage<T>> {
  const first = await fetchPage({});
  const items = [...first.items];
  let { nextCursor } = first;
  while (nextCursor && compareKeys(items.at(-1)!, oldest) < 0) {
    const page = await fetchPage({ cursor: nextCursor });
    items.push(...page.items);
    nextCursor = page.nextCursor;
  }
  return {
    items,
    nextCursor: nextCursor && items.length ? encodeCursor(items.at(-1)!) : null,
    revision: first.revision,
    issuedAt: first.issuedAt,
  };
}

/**
 * Wszystkie strony nowości. Jedna nie wystarcza: zbiorcza akceptacja nadaje
 * nawet 100 plikom ten sam czas publikacji.
 */
async function loadSince<T extends FeedItemBase>(
  fetchPage: FeedFetcher<T>,
  since: number,
  first: FeedPage<T>,
): Promise<Pick<FeedPage<T>, "items" | "issuedAt">> {
  const items = [...first.items];
  let { nextCursor } = first;
  while (nextCursor) {
    const page = await fetchPage({ since, cursor: nextCursor });
    items.push(...page.items);
    nextCursor = page.nextCursor;
  }
  return { items, issuedAt: first.issuedAt };
}

/**
 * Jeden cykl odświeżania w tle. Zwraca zmianę do nałożenia na bieżące dane;
 * błąd przerywa całość, więc stara lista zostaje.
 */
export async function syncFeed<T extends FeedItemBase>(
  data: FeedData<T>,
  fetchPage: FeedFetcher<T>,
  keepUrls: KeepUrls<T>,
): Promise<(current: FeedData<T>) => FeedData<T>> {
  const replace = (page: FeedPage<T>) => (current: FeedData<T>) =>
    replaceFeed(current, page, keepUrls);
  const [newest] = data.items;
  if (!newest) return replace(await fetchPage({}));

  const since = Math.max(0, newest.publishedAt - SINCE_OVERLAP_MS);
  const update = await fetchPage({ since });
  // Coś zniknęło lub się zmieniło albo linki zaraz wygasną: przeładowujemy
  // cały wczytany zakres.
  if (
    update.revision !== data.revision ||
    hasStaleUrls(data, update.issuedAt)
  ) {
    return replace(await loadRange(fetchPage, data.items.at(-1)!));
  }
  // Rewizja zmieniona w trakcie doczytywania zostanie wykryta w następnym cyklu.
  const incoming = await loadSince(fetchPage, since, update);
  return (current) => mergeFeed(current, incoming, keepUrls);
}
