import Link from 'next/link';
import Logo from '../layout/Logo';
import { ThemeIconButton } from '../theme/ThemeToggle';

/** Header of the public content pages (guides). The landing page has its own, with in-page anchors. */
export default function SiteHeader() {
    return (
        <header className="sticky top-0 z-40 border-b border-line/70 bg-canvas/80 backdrop-blur">
            <div className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-4 sm:gap-6 md:px-6">
                <Logo href="/" compact />
                <nav className="flex items-center text-sm text-fg-muted" aria-label="Site">
                    <Link href="/guides" className="inline-flex h-10 items-center rounded-md px-2 hover:text-fg">Guides</Link>
                </nav>
                <div className="ml-auto flex items-center gap-1.5">
                    <ThemeIconButton />
                    <Link href="/login" className="btn-ghost hidden sm:inline-flex">Se connecter</Link>
                    <Link href="/register" className="btn-primary whitespace-nowrap !px-2.5 sm:!px-4">Créer un compte</Link>
                </div>
            </div>
        </header>
    );
}
