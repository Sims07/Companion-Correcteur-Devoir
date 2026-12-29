# ADR-0037 — Vérification locale des propositions de barème

## Métadonnées

- Statut : Proposé
- Date : 2026-12-29
- PR de référence : feat/optimisation-bareme
- ADR associés/remplacés : [ADR-0021](0021-target-average.md), [ADR-0036](0036-notebook-bonus.md)

## Contexte

Les enseignants souhaitent conserver la réponse immédiate et pouvoir vérifier si une meilleure proposition existe.

## Alternatives envisagées

La recherche rapide explore quelques transferts. Un solveur externe demanderait de reproduire les arrondis du carnet dans son modèle et de maintenir un second environnement d’exécution.

## Décision

Utiliser un Worker dédié en TypeScript. Explorer par séparation et évaluation les répartitions entières de pas ou de centièmes. Le calcul réutilise les proportions ancrées du carnet. Pour un budget fixe de taille adaptée, une programmation dynamique borne les sommes restantes avant plafond. Le plafond donne une seconde borne supérieure. Désactiver le cache pour les grands budgets conserve toutes les branches admissibles.

Comparer les distances à la cible par produits croisés entiers, puis départager les ex æquo selon les critères du guide. Pour les bonus, maximiser uniquement la somme finale sur les copies terminées. La preuve porte sur ces critères et le domaine discret spécifié.

## Conséquences positives

La proposition rapide peut être améliorée progressivement. L’interruption termine le Worker et invalide ses messages tardifs sans modifier les notes enregistrées.

## Compromis et limites

Le coût maximal est combinatoire. Aucun délai de preuve garanti. Avant le lancement, la charge est indiquée à partir du nombre de variables, de copies terminées et du pas : l’estimation combinatoire ne mesure pas les branches réellement élaguées ni la vitesse de l’ordinateur. La recherche rapide reste recommandée. La durée maximale configurable (10, 30, 120 secondes ou sans limite, 30 secondes par défaut) termine le Worker au terme choisi sans certifier le résultat intermédiaire. L’enseignant peut interrompre le calcul à tout moment. Une modification manuelle invalide la preuve.

## Garde-fous et tests

Comparer à une énumération indépendante sur de petits devoirs. Tester les plafonds, égalités, poids non multiples du pas, annulations, erreurs et reprises. Le résultat final seul autorise la mention d’optimalité.

## Références

[Guide du carnet](../guides/voice-notebook.md)
