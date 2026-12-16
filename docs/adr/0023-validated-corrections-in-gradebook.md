# ADR-0023 — Projection des corrections validées dans le carnet

## Métadonnées

- Statut : Accepté
- Date : 2026-12-16
- PR de référence : lot de liaison des copies validées au carnet
- ADR associés : [ADR-0012](0012-human-grading.md), [ADR-0018](0018-voice-notebook-pilot.md), [ADR-0019](0019-voice-notebook-workbook-plan.md)

## Contexte

Les points validés de la correction assistée et les points saisis dans le carnet sont déjà stockés localement, mais leur séparation oblige le professeur à ressaisir une note avant de calculer des statistiques ou de remplir son classeur.

## Alternatives envisagées

Écrire dans les deux stockages à chaque validation rendrait la reprise après interruption complexe et exclurait les copies archivées avant la migration. Agréger directement les PDF ignorerait les décisions de notation humaine et l’historique.

## Décision

Le contexte Correction construit à la lecture une vue du carnet avec les archives validées du devoir. Les points validés alimentent les mêmes statistiques, opérations de pondération et export Excel que la saisie manuelle. L’archive reste la source de l’état historique ; les retouches du professeur et les exclusions sont conservées dans le carnet. Une lignée de versions donne une seule ligne et conserve la dernière copie archivée. Un nom unique dans les deux listes permet de rapprocher une ligne existante ; en cas d’homonymie aucun rapprochement par nom n’est fait.

## Conséquences positives

Les archives existantes remontent sans migration destructive. Les statistiques et Excel utilisent le barème de travail, tandis que le PDF historique conserve sa note. Les pages originales sont chargées à la demande à partir du dépôt de corrections.

## Compromis et limites

Seuls les critères alignés par identifiants et maxima historiques sont importés ; en cas de divergence aucune note n’est devinée. La capacité du carnet reste de 100 copies. L’export du classeur continue de refuser les correspondances de noms ambigües.

## Garde-fous et tests

Vérifier la dernière version, le vrai zéro, les notes manuelles conservées, les homonymes, le retrait local, le recalcul et le plan Excel. Le navigateur doit couvrir le retour au carnet et la réouverture d’une correction déjà validée.

## Références

[Parcours de correction](../product/correction-experience.md)

## Précision sur les réponses écrites

Le carnet réutilise la file locale du devoir et capture la portée écrite au lancement.
Une archive issue de ce parcours porte le marqueur facultatif `notebookTextOnly`
et conserve le barème entier. Toutes les réponses écrites doivent être validées.
La projection laisse uniquement les critères visuels hors de cette validation.
Les archives historiques conservent leur exigence de complétude. Un export neuf
est une lecture du carnet courant et ne fait appel à aucun modèle.
