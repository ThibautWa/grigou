import type { MetadataRoute } from 'next';
import { GUIDES } from '@/content/guides';

// Only public, indexable pages. Bump LAST_UPDATE when their content changes.
const LAST_UPDATE = new Date('2026-12-05');

export default function sitemap(): MetadataRoute.Sitemap {
    return [
        { url: 'https://grigou.fr/', lastModified: LAST_UPDATE, changeFrequency: 'monthly', priority: 1 },
        { url: 'https://grigou.fr/guides', lastModified: LAST_UPDATE, changeFrequency: 'monthly', priority: 0.8 },
        ...GUIDES.map((g) => ({
            url: `https://grigou.fr/guides/${g.slug}`,
            lastModified: new Date(g.updated),
            changeFrequency: 'yearly' as const,
            priority: 0.7,
        })),
        { url: 'https://grigou.fr/register', lastModified: LAST_UPDATE, changeFrequency: 'yearly', priority: 0.6 },
    ];
}
