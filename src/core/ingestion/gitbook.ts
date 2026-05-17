/**
 * GitBook API client for fetching space content.
 * Fetches all pages from a space, excluding drafts.
 */

import { config } from '../../config/index.js';
import { logger } from '../../shared/logger.js';

export interface GitBookPage {
  id: string;
  title: string;
  url: string;
  content: string; // markdown
  spaceId: string;
  spaceTitle: string;
  updatedAt: string;
}

export interface GitBookSpace {
  id: string;
  title: string;
  url: string;
}

async function gitbookFetch<T>(path: string): Promise<T> {
  const url = `https://api.gitbook.com/v1/${path}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${config.GITBOOK_API_TOKEN}`,
      'Content-Type': 'application/json',
    },
  });

  if (!res.ok) {
    throw new Error(`GitBook API error: ${res.status} ${res.statusText} for ${url}`);
  }

  return res.json() as Promise<T>;
}

export async function listSpaces(): Promise<GitBookSpace[]> {
  const data = await gitbookFetch<{ spaces: GitBookSpace[] }>(
    `organizations/${config.GITBOOK_ORG}/spaces`
  );
  return data.spaces;
}

/**
 * Filters out draft spaces based on title or URL.
 * Any space starting with "Drafts" or containing "draft" is excluded.
 */
export function isDraftSpace(space: GitBookSpace): boolean {
  const lower = space.title.toLowerCase();
  return lower.startsWith('drafts') || lower.includes('draft');
}

export async function getPagesInSpace(spaceId: string): Promise<GitBookPage[]> {
  const pages: GitBookPage[] = [];

  // Fetch first page
  let cursor: string | undefined;
  const spaceData = await gitbookFetch<{ space: { id: string; title: string; url: string } }>(
    `spaces/${spaceId}`
  );

  do {
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    const data = await gitbookFetch<{
      pages: Array<{
        id: string;
        title: string;
        url: string;
        updatedAt: string;
        content?: { markdown: string };
      }>;
      pagination?: { next?: string };
    }>(`spaces/${spaceId}/pages${query}`);

    for (const page of data.pages) {
      if (!page.content?.markdown) {
        logger.warn({ pageId: page.id, pageTitle: page.title }, 'Page has no markdown content, skipping');
        continue;
      }

      pages.push({
        id: page.id,
        title: page.title,
        url: page.url,
        content: page.content.markdown,
        spaceId,
        spaceTitle: spaceData.space.title,
        updatedAt: page.updatedAt,
      });
    }

    cursor = data.pagination?.next;
  } while (cursor);

  logger.info({ spaceId, pageCount: pages.length }, 'Fetched pages from space');
  return pages;
}

export async function fetchAllContent(): Promise<GitBookPage[]> {
  const spaces = await listSpaces();
  const nonDraftSpaces = spaces.filter((s) => !isDraftSpace(s));

  logger.info(
    { total: spaces.length, nonDraft: nonDraftSpaces.length },
    'Listed GitBook spaces'
  );

  const allPages: GitBookPage[] = [];
  for (const space of nonDraftSpaces) {
    try {
      const pages = await getPagesInSpace(space.id);
      allPages.push(...pages);
    } catch (err) {
      logger.error({ spaceId: space.id, spaceTitle: space.title, err }, 'Failed to fetch space pages');
    }
  }

  return allPages;
}