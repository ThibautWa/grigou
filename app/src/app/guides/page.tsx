import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { GUIDES } from '@/content/guides';

export const metadata: Metadata = {
    title: 'Guides pour gérer son budget',
    description:
        'Nos guides pratiques pour gérer son budget : choisir un gestionnaire de budget, faire son budget mensuel, appliquer la règle 50/30/20, gérer un budget de couple.',
    alternates: { canonical: '/guides' },
};

const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Accueil', item: 'https://grigou.fr/' },
        { '@type': 'ListItem', position: 2, name: 'Guides', item: 'https://grigou.fr/guides' },
    ],
};

export default function GuidesIndex() {
    return (
        <div className="mx-auto max-w-6xl px-4 py-14 md:px-6 md:py-20">
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
            <p className="eyebrow mb-3">Guides</p>
            <h1 className="max-w-3xl font-display text-3xl font-semibold leading-tight tracking-tight sm:text-4xl md:text-5xl">
                Gérer son budget, simplement
            </h1>
            <p className="mt-5 max-w-2xl text-lg leading-relaxed text-fg-muted">
                Des méthodes concrètes pour tenir ses comptes, anticiper les fins de mois et épargner, sans jargon.
            </p>

            <ul className="mt-12 grid gap-5 sm:grid-cols-2">
                {GUIDES.map((g) => (
                    <li key={g.slug}>
                        <Link
                            href={`/guides/${g.slug}`}
                            className="card group flex h-full flex-col p-6 transition-colors hover:border-line-strong"
                        >
                            <h2 className="text-xl font-semibold leading-snug">{g.title}</h2>
                            <p className="mt-2 flex-1 text-sm leading-relaxed text-fg-muted">{g.description}</p>
                            <span className="mt-5 inline-flex items-center gap-2 text-sm font-medium text-accent">
                                Lire le guide · {g.readingMinutes} min
                                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                            </span>
                        </Link>
                    </li>
                ))}
            </ul>
        </div>
    );
}
