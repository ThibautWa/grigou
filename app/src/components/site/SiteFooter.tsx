import Link from 'next/link';
import Logo from '../layout/Logo';
import { GUIDES } from '@/content/guides';

/** Footer shared by the landing page and the guides: gives every public page a crawlable link to the others. */
export default function SiteFooter() {
    return (
        <footer className="border-t border-line">
            <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 text-sm md:grid-cols-[1fr_2fr] md:px-6">
                <div className="space-y-3">
                    <Logo href="/" size={22} />
                    <p className="max-w-xs text-fg-subtle">
                        Grigou, le gestionnaire de budget personnel gratuit, sans publicité et hébergé en France.
                    </p>
                </div>
                <nav aria-label="Guides du budget">
                    <p className="eyebrow mb-2">Guides du budget</p>
                    <ul className="grid gap-x-8 sm:grid-cols-2">
                        {GUIDES.map((g) => (
                            <li key={g.slug}>
                                <Link href={`/guides/${g.slug}`} className="inline-flex min-h-10 items-center text-fg-muted hover:text-fg">
                                    {g.shortTitle}
                                </Link>
                            </li>
                        ))}
                        <li>
                            <Link href="/guides" className="inline-flex min-h-10 items-center text-fg-muted hover:text-fg">
                                Tous les guides
                            </Link>
                        </li>
                    </ul>
                </nav>
            </div>
        </footer>
    );
}
