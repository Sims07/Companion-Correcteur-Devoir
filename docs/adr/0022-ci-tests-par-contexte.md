# ADR-0022 — Sélection des tests CI par contexte

## Métadonnées

- Statut : Accepté
- Date : 2026-12-14
- ADR associés/remplacés : [ADR-0002](0002-bounded-contexts.md)

## Contexte

Les suites fonctionnelles globales, surtout navigateur, retardaient chaque
évolution. Les frontières métier existent dans le code, mais les fichiers de
test historiques et E2E ne suivent pas tous cette arborescence.

## Alternatives envisagées

Continuer à tester tous les contextes pour chaque changement ou déduire
l’appartenance des tests uniquement de leur nom. La première solution coûte
du temps ; la seconde ne distingue pas les contrats et intégrations.

## Décision

Comparer les chemins modifiés à la base de la PR ou au précédent état de
`main`. Exécuter les tests déclarés pour les contextes modifiés et le socle
commun, sans ajouter de parallélisme. Un test de contrat peut avoir plusieurs
appartenances. Une modification exclusivement partagée ne sélectionne que le
socle. Conserver les vérifications globales non fonctionnelles.

Toute modification de `src/shell/ui/App.tsx` déclenche la suite complète,
car ce composant orchestre tous les contextes, notamment le carnet et la dictée.

## Conséquences positives

Une modification du carnet n’exécute plus les campagnes Radar. Le workflow
affiche le périmètre sélectionné et les tests restent découvrables en entier.

## Compromis et limites

Le registre exige d’attribuer les nouveaux tests. Sur changement de
l’infrastructure de tests ou lorsque le périmètre est inconnu, la suite
complète reste la solution prudente. Elle reste aussi disponible à la demande.
La couverture publiée reste celle de la dernière mesure complète.

## Garde-fous et tests

Le registre doit correspondre exactement aux fichiers versionnés. Des tests
déterministes vérifient les sélections par contexte, les contrats partagés,
les fichiers retirés et la suite de secours.

## Références

- [Guide des tests](../guides/CONTRIBUTING_AI_AND_TESTING.md)
- [Registre des tests](../../scripts/test-scopes.json)
