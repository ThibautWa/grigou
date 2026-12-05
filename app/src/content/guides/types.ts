import type { ComponentType } from 'react';

export interface GuideMeta {
    slug: string;
    /** <title> and H1. */
    title: string;
    /** Short label for footers and lists. */
    shortTitle: string;
    description: string;
    /** ISO dates (YYYY-MM-DD). Bump `updated` when the text changes: it feeds the sitemap. */
    published: string;
    updated: string;
    readingMinutes: number;
}

export interface Guide extends GuideMeta {
    Body: ComponentType;
}
