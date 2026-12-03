# ADR-0013 — Publier depuis la campagne du Radar

## Métadonnées

- Statut : Accepté
- Date : 2026-12-03
- PR de référence : [#664](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/664)

## Contexte

Les campagnes du Radar et les versions expérimentales possédaient des historiques distincts. Un réglage expert peut changer après la mesure.

## Alternatives envisagées

Le workflow de validation par brouillon demandait une campagne dédiée. Reconstruire un profil depuis l’éditeur pouvait attribuer à une mesure une configuration jamais testée.

## Décision

Le Laboratoire rapproche chaque mesure de ses paramètres appliqués et demande au moteur de vérifier le profil portable. L’utilisateur confirme la publication dans le Radar. Le catalogue expose les versions disponibles et conserve les identifiants historiques. Correction adopte explicitement une version et vérifie les capacités de ses connexions locales.

## Conséquences positives

La campagne, le domaine et le modèle restent attachés à la version. Le verrou inter-onglets sérialise l’écriture du catalogue local. Une version antérieure peut être réactivée.

## Compromis et limites

Un rapport ancien peut contenir des mesures sans conserver tous les réglages. Le Radar le garde consultable et indique les limites de promotion. Un score partiel renseigne sur le corpus effectivement évalué.

## Garde-fous et tests

Les tests vérifient la projection, les champs autorisés, la compatibilité, la déduplication et la persistance du catalogue. Le parcours navigateur couvre la confirmation puis l’adoption.

## Références

- [Profils et expérimentations](../experiments/laboratoire-validation.md)
- [Séparation des usages](0011-teacher-laboratory.md)
