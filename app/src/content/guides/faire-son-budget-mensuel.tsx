import Link from 'next/link';
import type { GuideMeta } from './types';

export const meta: GuideMeta = {
    slug: 'faire-son-budget-mensuel',
    title: 'Comment faire son budget mensuel en 5 étapes',
    shortTitle: 'Faire son budget mensuel',
    description:
        'Une méthode simple pour faire son budget mensuel : lister ses revenus, ses charges fixes et variables, fixer des plafonds, épargner en premier et suivre ses dépenses chaque semaine.',
    published: '2026-12-05',
    updated: '2026-12-05',
    readingMinutes: 5,
};

export default function Body() {
    return (
        <>
            <p className="lead">
                Faire son budget mensuel, ce n’est pas se priver : c’est décider à l’avance de ce que l’on fait de son
                argent, plutôt que de constater à la fin du mois qu’il a disparu. Cinq étapes suffisent, et la première
                fois prend moins d’une heure.
            </p>

            <h2>Étape 1 : partir de vos revenus réels</h2>
            <p>
                Notez tout ce qui entre sur votre compte chaque mois, en montant net : salaire, primes régulières,
                allocations, pensions, revenus d’un logement loué. Si vos revenus varient (indépendants, intérimaires),
                prenez la moyenne des six derniers mois, ou mieux, le mois le plus faible : un budget construit sur un
                mois creux tient toujours.
            </p>

            <h2>Étape 2 : lister vos charges fixes</h2>
            <p>
                Ce sont les dépenses qui reviennent chaque mois, au même montant ou presque : loyer ou crédit, charges,
                énergie, assurances, téléphone et box, abonnements, transports, remboursements de crédit. Reprenez trois
                relevés bancaires pour n’en oublier aucune.
            </p>
            <p>
                N’oubliez pas les dépenses annuelles (taxe foncière, assurance auto, cadeaux de fin d’année) : divisez-les
                par douze et traitez-les comme une charge fixe mensuelle.
            </p>

            <h2>Étape 3 : estimer vos dépenses variables</h2>
            <p>
                Courses, carburant, sorties, vêtements, santé : ces montants changent d’un mois à l’autre. Sur vos trois
                derniers relevés, additionnez-les par catégorie et faites la moyenne. Le chiffre surprend souvent,
                surtout pour les petites dépenses répétées.
            </p>

            <h2>Étape 4 : épargner en premier, puis fixer des plafonds</h2>
            <p>
                Revenus moins charges fixes, c’est votre « reste à vivre ». Avant de le répartir, décidez d’un montant
                d’épargne et mettez-le de côté dès que votre salaire arrive, par un virement automatique. Ce qui reste se
                répartit en plafonds par catégorie de dépenses variables.
            </p>
            <p>
                Si vous ne savez pas comment répartir, la <Link href="/guides/regle-50-30-20">règle 50/30/20</Link> donne
                un bon point de départ : 50 % pour les besoins, 30 % pour les envies, 20 % pour l’épargne.
            </p>

            <h2>Étape 5 : suivre chaque semaine et ajuster</h2>
            <p>
                Un budget n’est utile que s’il est suivi. Dix minutes par semaine suffisent : saisissez ou vérifiez vos
                dépenses, comparez-les aux plafonds, et regardez votre solde prévu pour la fin du mois. Si une catégorie
                dérape, compensez sur une autre tout de suite plutôt qu’à la fin du mois.
            </p>
            <p>
                Après deux ou trois mois, ajustez les plafonds à la réalité. Un budget trop serré est abandonné ; un
                budget réaliste est tenu.
            </p>

            <h2>Les erreurs les plus fréquentes</h2>
            <ul>
                <li>Oublier les dépenses annuelles, qui reviennent toujours au mauvais moment.</li>
                <li>Construire son budget sur un mois exceptionnel (prime, remboursement).</li>
                <li>Ne prévoir aucune marge pour les imprévus : gardez une ligne « divers » de 5 à 10 %.</li>
                <li>Faire le budget une fois et ne plus jamais le regarder.</li>
            </ul>

            <h2>Faire son budget avec Grigou</h2>
            <p>
                Dans <Link href="/">Grigou</Link>, les étapes 2 et 5 sont automatisées : vos charges fixes deviennent des
                transactions récurrentes, saisies une seule fois, et le solde prévu se met à jour à chaque dépense. Vous
                voyez à tout moment combien il vous restera le jour de votre choix. Pour comparer les outils possibles,
                lisez aussi <Link href="/guides/gestionnaire-de-budget">comment choisir un gestionnaire de budget</Link>.
            </p>
        </>
    );
}
