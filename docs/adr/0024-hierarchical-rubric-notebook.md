# ADR-0024 — Barème hiérarchique partagé entre import, correction et carnet

## Métadonnées

- Statut : Accepté
- Date : 2026-12-17
- ADR associés : [ADR-0018](0018-voice-notebook-pilot.md), [ADR-0023](0023-validated-corrections-in-gradebook.md)

## Contexte

Dans les barèmes PDF issus de tableurs, une cellule peut regrouper plusieurs lignes
notées. Aplatir la structure perd l’appartenance à la question, au thème ou à la
partie. Ajouter en plus son total comme un critère fausse la note.

## Alternatives envisagées

Une liste plate perd les regroupements. Un deuxième barème réservé à la dictée
dupliquerait les données et introduirait deux façons de calculer le total.

## Décision

Le modèle de vision transcrit le rattachement visible dans les tableaux. La
structuration JSON conserve un niveau de sous-critères et la numérotation explicite.
La correction utilise le barème canonique existant. Si le maximum du groupe est
absent, il est calculé à partir des maxima des enfants ; un maximum explicite
incohérent fait échouer la validation avant remplacement du barème.

Le carnet projette uniquement les lignes notables ; les métadonnées des parents
servent à l’affichage du sous-total. Le recalcul, les statistiques et les exports
utilisent les mêmes lignes, sans compter deux fois le groupe. Une note historique
déjà saisie sur le parent n’est pas distribuée arbitrairement en sous-notes.

## Conséquences positives

La correction et la dictée utilisent le même barème, sans resaisie ni double
comptage. Les devoirs sans regroupement gardent leur fonctionnement.

## Compromis et limites

L’import dépend de la lisibilité du tableau et de la capacité du modèle de vision
à reconnaître la fusion ; une proximité de lignes seule ne suffit pas. Le
professeur peut contrôler et modifier le résultat avant la saisie.

## Garde-fous et tests

Réponse JSON hiérarchique validée, totaux contradictoires signalés, révisions et
notes anciennes préservées, et scénario navigateur PDF → dictée → sous-total
avec une page PDF de test et des fournisseurs simulés.

## Références

- [Guide du carnet](../guides/voice-notebook.md)
