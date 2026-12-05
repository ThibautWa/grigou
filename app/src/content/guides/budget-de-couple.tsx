import Link from 'next/link';
import type { GuideMeta } from './types';

export const meta: GuideMeta = {
    slug: 'budget-de-couple',
    title: 'Gérer un budget de couple : trois méthodes qui marchent',
    shortTitle: 'Gérer un budget de couple',
    description:
        'Tout en commun, compte joint et comptes personnels, ou participation au prorata des revenus : trois façons de gérer un budget à deux, avec un exemple de calcul et nos conseils pour éviter les tensions.',
    published: '2026-12-05',
    updated: '2026-12-05',
    readingMinutes: 5,
};

export default function Body() {
    return (
        <>
            <p className="lead">
                L’argent est l’un des premiers sujets de tension dans un couple, souvent faute d’en parler clairement.
                Il n’existe pas de bonne méthode universelle, mais trois organisations reviennent le plus souvent. Le
                plus important est d’en choisir une ensemble et de la rendre visible pour les deux.
            </p>

            <h2>Méthode 1 : tout en commun</h2>
            <p>
                Les deux salaires arrivent sur un compte joint qui paie toutes les dépenses. C’est simple et cela reflète
                une vision « on forme une seule équipe ». La limite : chacun peut avoir l’impression de devoir justifier
                ses achats personnels. Prévoyez une petite enveloppe personnelle par personne, dépensée sans avoir à
                rendre de comptes.
            </p>

            <h2>Méthode 2 : un compte commun pour les charges, des comptes personnels pour le reste</h2>
            <p>
                Chacun verse chaque mois une somme fixe sur un compte commun, qui paie le loyer, les courses, l’énergie et
                les dépenses du foyer. Le reste de chaque salaire reste sur les comptes personnels. C’est l’organisation
                la plus répandue, car elle concilie projet commun et autonomie.
            </p>

            <h2>Méthode 3 : participer au prorata des revenus</h2>
            <p>
                Quand les salaires sont très différents, verser chacun la même somme pénalise celui qui gagne le moins.
                Le prorata corrige cela : chacun contribue en proportion de ses revenus.
            </p>
            <p>
                <strong>Exemple :</strong> Camille gagne 2 400 € nets, Sacha 1 600 €, soit 4 000 € à deux. Les dépenses
                communes s’élèvent à 2 000 €. Camille apporte 60 % des revenus et verse donc 1 200 € ; Sacha en apporte
                40 % et verse 800 €. Il reste 1 200 € à Camille et 800 € à Sacha pour leurs dépenses personnelles et leur
                épargne.
            </p>

            <h2>Nos conseils pour que ça tienne</h2>
            <ul>
                <li>
                    <strong>Faites un point mensuel de quinze minutes.</strong> Solde du compte commun, dépenses du mois,
                    gros achats à venir.
                </li>
                <li>
                    <strong>Fixez un seuil de concertation.</strong> Par exemple, tout achat commun au-delà de 150 € se
                    décide à deux.
                </li>
                <li>
                    <strong>Épargnez aussi ensemble.</strong> Un objectif partagé (vacances, apport immobilier) motive plus
                    qu’une contrainte.
                </li>
                <li>
                    <strong>Rendez le budget visible pour les deux.</strong> Le déséquilibre d’information (l’un gère,
                    l’autre subit) crée plus de tensions que le montant des dépenses.
                </li>
            </ul>

            <h2>Partager un budget avec Grigou</h2>
            <p>
                Dans <Link href="/">Grigou</Link>, chaque portefeuille peut être partagé avec votre conjoint, en lecture
                seule, en édition ou en administration. Un portefeuille « Compte commun » partagé et un portefeuille
                personnel chacun suffisent pour appliquer la méthode 2 ou 3, et la prévision de solde vous montre à tous
                les deux si le mois passera. Pour fixer le montant des enveloppes, inspirez-vous de la{' '}
                <Link href="/guides/regle-50-30-20">règle 50/30/20</Link>.
            </p>
        </>
    );
}
