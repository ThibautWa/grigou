import Link from 'next/link';
import type { GuideMeta } from './types';

export const meta: GuideMeta = {
    slug: 'regle-50-30-20',
    title: 'La règle 50/30/20 : répartir son budget, avec un exemple',
    shortTitle: 'La règle 50/30/20',
    description:
        'La règle 50/30/20 répartit vos revenus nets entre besoins (50 %), envies (30 %) et épargne (20 %). Explication, exemple chiffré avec 2 000 € et adaptations quand le loyer est élevé.',
    published: '2026-12-05',
    updated: '2026-12-05',
    readingMinutes: 4,
};

const EXAMPLE = [
    { label: 'Besoins (50 %)', amount: '1 000 €', detail: 'loyer, énergie, courses, transport, assurances' },
    { label: 'Envies (30 %)', amount: '600 €', detail: 'restaurants, sorties, abonnements, vacances' },
    { label: 'Épargne (20 %)', amount: '400 €', detail: 'épargne de précaution, projets, remboursement anticipé' },
];

export default function Body() {
    return (
        <>
            <p className="lead">
                La règle 50/30/20 est l’une des méthodes les plus simples pour répartir son budget. Popularisée en 2005 par
                Elizabeth Warren et Amelia Warren Tyagi dans leur livre <em>All Your Worth</em>, elle tient en une phrase :
                50 % de vos revenus nets pour vos besoins, 30 % pour vos envies, 20 % pour votre épargne.
            </p>

            <h2>Les trois enveloppes</h2>
            <h3>50 % pour les besoins</h3>
            <p>
                Tout ce que vous ne pouvez pas éviter : logement et charges, énergie, courses alimentaires, transport pour
                aller travailler, assurances, santé, remboursements de crédit minimum. La question à se poser : « si je
                perdais mes revenus demain, devrais-je encore payer ceci ? »
            </p>
            <h3>30 % pour les envies</h3>
            <p>
                Ce qui rend la vie agréable mais reste facultatif : restaurants, sorties, voyages, vêtements au-delà du
                nécessaire, abonnements de streaming, loisirs. C’est l’enveloppe qui s’ajuste en premier quand un mois est
                difficile.
            </p>
            <h3>20 % pour l’épargne</h3>
            <p>
                L’épargne de précaution d’abord (trois à six mois de dépenses), puis vos projets, et les remboursements
                anticipés de dettes coûteuses. Programmez un virement automatique le jour de la paie : ce qui n’est pas sur
                le compte courant ne se dépense pas.
            </p>

            <h2>Exemple avec 2 000 € nets par mois</h2>
            <div className="table-wrap">
                <table>
                    <thead>
                        <tr>
                            <th scope="col">Enveloppe</th>
                            <th scope="col">Montant</th>
                            <th scope="col">Exemples</th>
                        </tr>
                    </thead>
                    <tbody>
                        {EXAMPLE.map((row) => (
                            <tr key={row.label}>
                                <th scope="row">{row.label}</th>
                                <td className="amount">{row.amount}</td>
                                <td>{row.detail}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <h2>Et si mon loyer dépasse déjà 50 % ?</h2>
            <p>
                Dans les grandes villes, le logement seul peut absorber une bonne partie du salaire. La règle reste utile
                comme repère, à condition de l’adapter : 60/20/20, voire 70/20/10 le temps de stabiliser la situation.
                L’important est de garder une part d’épargne fixe, même modeste, et de connaître précisément vos
                dépenses de besoins pour chercher où réduire (énergie, assurances, abonnements).
            </p>

            <h2>Les limites de la méthode</h2>
            <ul>
                <li>La frontière entre besoin et envie est parfois floue : soyez honnête avec vous-même.</li>
                <li>Elle ne dit rien des dépenses irrégulières : lissez-les sur douze mois.</li>
                <li>Elle suppose des revenus stables ; avec des revenus variables, appliquez-la au mois le plus faible.</li>
            </ul>

            <h2>Appliquer la règle 50/30/20 avec Grigou</h2>
            <p>
                Dans <Link href="/">Grigou</Link>, créez vos catégories selon ces trois enveloppes (ou rattachez vos
                catégories habituelles à l’une d’elles) : la page d’analyses montre chaque mois la répartition de vos
                dépenses et votre taux d’épargne. Pour poser les bases, suivez d’abord notre méthode pour{' '}
                <Link href="/guides/faire-son-budget-mensuel">faire son budget mensuel</Link>.
            </p>
        </>
    );
}
