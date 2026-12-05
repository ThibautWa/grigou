import type { Guide } from './types';
import GestionnaireDeBudget, { meta as gestionnaireMeta } from './gestionnaire-de-budget';
import BudgetMensuel, { meta as budgetMensuelMeta } from './faire-son-budget-mensuel';
import Regle503020, { meta as regleMeta } from './regle-50-30-20';
import BudgetCouple, { meta as coupleMeta } from './budget-de-couple';

export type { Guide, GuideMeta } from './types';

/** Public guides, in display order. Each one is a page at /guides/<slug> and an entry of the sitemap. */
export const GUIDES: Guide[] = [
    { ...gestionnaireMeta, Body: GestionnaireDeBudget },
    { ...budgetMensuelMeta, Body: BudgetMensuel },
    { ...regleMeta, Body: Regle503020 },
    { ...coupleMeta, Body: BudgetCouple },
];

export function getGuide(slug: string): Guide | undefined {
    return GUIDES.find((g) => g.slug === slug);
}
