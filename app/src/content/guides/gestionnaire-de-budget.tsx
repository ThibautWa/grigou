import Link from 'next/link';
import type { GuideMeta } from './types';

export const meta: GuideMeta = {
    slug: 'gestionnaire-de-budget',
    title: 'Gestionnaire de budget : comment choisir le bon outil',
    shortTitle: 'Choisir un gestionnaire de budget',
    description:
        'Tableur, application de votre banque, application connectée ou saisie manuelle : comparez les types de gestionnaire de budget et choisissez celui qui vous fera vraiment tenir vos comptes.',
    published: '2026-12-05',
    updated: '2026-12-05',
    readingMinutes: 6,
};

export default function Body() {
    return (
        <>
            <p className="lead">
                Un gestionnaire de budget sert à une chose : savoir où part votre argent et combien il vous restera à la fin
                du mois. Le meilleur outil n’est pas le plus complet, c’est celui que vous ouvrirez encore dans trois mois.
                Voici les grandes familles d’outils, leurs forces et leurs limites.
            </p>

            <h2>Ce qu’on attend d’un gestionnaire de budget</h2>
            <p>Quel que soit l’outil, il doit vous permettre au minimum de :</p>
            <ul>
                <li>enregistrer vos revenus et vos dépenses, rapidement, y compris depuis votre téléphone ;</li>
                <li>classer chaque opération dans une catégorie (logement, courses, transports, loisirs…) ;</li>
                <li>gérer les dépenses qui reviennent chaque mois sans les ressaisir : loyer, abonnements, crédit, salaire ;</li>
                <li>voir votre solde actuel et, idéalement, votre solde prévu dans quelques semaines ;</li>
                <li>comparer les mois entre eux pour repérer ce qui dérape.</li>
            </ul>
            <p>
                Le dernier point, la prévision, est souvent négligé. C’est pourtant lui qui évite les découverts : savoir le
                10 du mois que le 28 sera serré laisse le temps d’ajuster.
            </p>

            <h2>Les quatre grandes familles d’outils</h2>

            <h3>1. Le tableur (Excel, LibreOffice, Google Sheets)</h3>
            <p>
                C’est la solution la plus souple : vous construisez exactement le tableau que vous voulez. En contrepartie,
                tout est à faire à la main, des formules aux graphiques, et la saisie sur téléphone est pénible. Les
                tableurs conviennent bien à ceux qui aiment construire leurs outils et font leurs comptes une fois par
                semaine devant un ordinateur.
            </p>

            <h3>2. L’application de votre banque</h3>
            <p>
                La plupart des banques classent désormais vos opérations par catégorie. C’est gratuit et automatique, mais
                limité à vos comptes dans cette banque, et la prévision se résume souvent aux prélèvements déjà connus.
                Difficile aussi d’y suivre un budget vacances ou un budget partagé avec quelqu’un qui n’est pas client.
            </p>

            <h3>3. Les applications connectées à vos comptes</h3>
            <p>
                Grâce à la directive européenne DSP2, des applications peuvent lire les opérations de vos différentes
                banques et les regrouper. Le gain de temps est réel. Les contreparties : vous confiez un accès à vos
                données bancaires à un tiers, la synchronisation se coupe régulièrement et demande de se réauthentifier,
                et beaucoup de ces services se financent par un abonnement ou par des offres commerciales.
            </p>

            <h3>4. Les applications à saisie manuelle</h3>
            <p>
                Vous notez vous-même chaque dépense. Cela paraît plus contraignant, mais c’est précisément ce qui rend
                ces outils efficaces : saisir une dépense, c’est en prendre conscience. Aucun accès bancaire n’est
                nécessaire, et vous pouvez suivre n’importe quel budget, même en espèces. Avec des transactions
                récurrentes bien réglées, il ne reste souvent que quelques saisies par semaine.
            </p>

            <h2>Les critères pour choisir</h2>
            <ul>
                <li>
                    <strong>Le prix et le modèle économique.</strong> Un outil gratuit doit bien se financer quelque part :
                    publicité, revente de données, offres partenaires. Vérifiez lequel.
                </li>
                <li>
                    <strong>La confidentialité.</strong> Où sont hébergées vos données ? L’outil a-t-il besoin de vos accès
                    bancaires ? Y a-t-il des traceurs publicitaires ?
                </li>
                <li>
                    <strong>La prévision.</strong> Pouvez-vous voir votre solde à une date future, en tenant compte des
                    charges récurrentes ?
                </li>
                <li>
                    <strong>Le partage.</strong> Si vous gérez un budget à deux ou en famille, chacun doit pouvoir consulter
                    ou saisir, avec des droits adaptés.
                </li>
                <li>
                    <strong>La simplicité.</strong> Si ajouter une dépense prend plus de dix secondes, vous arrêterez au bout
                    de deux semaines.
                </li>
            </ul>

            <h2>Grigou, un gestionnaire de budget gratuit et sans connexion bancaire</h2>
            <p>
                Nous avons conçu <Link href="/">Grigou</Link> autour de ces critères : c’est une application de gestion de
                budget gratuite, sans publicité ni pistage, hébergée en France. Vous saisissez vos opérations, déclarez vos
                charges récurrentes une seule fois, et Grigou calcule votre solde, classe vos dépenses par catégorie et
                projette votre solde des mois à venir. Chaque portefeuille (compte courant, épargne, vacances) peut être
                partagé avec un proche.
            </p>
            <p>
                Pour bien démarrer, lisez notre méthode pour{' '}
                <Link href="/guides/faire-son-budget-mensuel">faire son budget mensuel en cinq étapes</Link>, puis
                choisissez une règle de répartition comme la <Link href="/guides/regle-50-30-20">règle 50/30/20</Link>.
            </p>
        </>
    );
}
