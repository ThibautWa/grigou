import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { GUIDES, getGuide } from '@/content/guides';

export const dynamicParams = false;

export function generateStaticParams() {
    return GUIDES.map((g) => ({ slug: g.slug }));
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const guide = getGuide((await params).slug);
    if (!guide) return {};
    const url = `/guides/${guide.slug}`;
    return {
        title: guide.title,
        description: guide.description,
        alternates: { canonical: url },
        openGraph: {
            type: 'article',
            title: guide.title,
            description: guide.description,
            url,
            siteName: 'Grigou',
            locale: 'fr_FR',
            publishedTime: guide.published,
            modifiedTime: guide.updated,
            images: [{ url: '/og-image.png', width: 1200, height: 630 }],
        },
    };
}

const dateFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export default async function GuidePage({ params }: Props) {
    const guide = getGuide((await params).slug);
    if (!guide) notFound();

    const url = `https://grigou.fr/guides/${guide.slug}`;
    const jsonLd = [
        {
            '@context': 'https://schema.org',
            '@type': 'Article',
            headline: guide.title,
            description: guide.description,
            inLanguage: 'fr-FR',
            datePublished: guide.published,
            dateModified: guide.updated,
            mainEntityOfPage: url,
            image: 'https://grigou.fr/og-image.png',
            author: { '@type': 'Organization', name: 'Grigou', url: 'https://grigou.fr/' },
            publisher: {
                '@type': 'Organization',
                name: 'Grigou',
                url: 'https://grigou.fr/',
                logo: { '@type': 'ImageObject', url: 'https://grigou.fr/dark-logo.png' },
            },
        },
        {
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Accueil', item: 'https://grigou.fr/' },
                { '@type': 'ListItem', position: 2, name: 'Guides', item: 'https://grigou.fr/guides' },
                { '@type': 'ListItem', position: 3, name: guide.shortTitle, item: url },
            ],
        },
    ];

    const others = GUIDES.filter((g) => g.slug !== guide.slug);
    const { Body } = guide;

    return (
        <div className="mx-auto max-w-3xl px-4 py-10 md:px-6 md:py-16">
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

            <nav aria-label="Fil d’Ariane" className="mb-6 text-sm text-fg-subtle sm:mb-8">
                <ol className="flex flex-wrap items-center gap-1">
                    <li><Link href="/" className="inline-flex min-h-10 items-center hover:text-fg sm:min-h-0">Accueil</Link></li>
                    <li aria-hidden><ChevronRight className="h-3.5 w-3.5" /></li>
                    <li><Link href="/guides" className="inline-flex min-h-10 items-center hover:text-fg sm:min-h-0">Guides</Link></li>
                </ol>
            </nav>

            <article>
                <header className="mb-10">
                    <h1 className="font-display text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
                        {guide.title}
                    </h1>
                    <p className="mt-4 text-sm text-fg-subtle">
                        Mis à jour le <time dateTime={guide.updated}>{dateFormat.format(new Date(guide.updated))}</time>
                        {' · '}{guide.readingMinutes} min de lecture
                    </p>
                </header>

                <div className="guide-prose">
                    <Body />
                </div>
            </article>

            <aside className="card mt-14 flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <p className="font-semibold">Essayez Grigou, c’est gratuit</p>
                    <p className="mt-1 text-sm text-fg-muted">Sans publicité, sans connexion bancaire, hébergé en France.</p>
                </div>
                <Link href="/register" className="btn-primary !px-5 !py-2.5">
                    Créer mon compte
                    <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
            </aside>

            <section className="mt-14" aria-labelledby="autres-guides">
                <h2 id="autres-guides" className="text-xl font-semibold">À lire aussi</h2>
                <ul className="mt-4 divide-y divide-line border-y border-line">
                    {others.map((g) => (
                        <li key={g.slug}>
                            <Link href={`/guides/${g.slug}`} className="flex min-h-12 items-center justify-between gap-4 py-3 hover:text-accent">
                                <span>{g.title}</span>
                                <ArrowRight className="h-4 w-4 shrink-0 text-fg-subtle" aria-hidden />
                            </Link>
                        </li>
                    ))}
                </ul>
            </section>
        </div>
    );
}
