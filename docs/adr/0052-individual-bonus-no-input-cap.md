# ADR-0052 — Bonus individuel sans maximum de saisie

## Métadonnées

- Statut : Proposé
- Date : 2027-01-01
- PR de référence : fix/individual-bonus-no-input-cap
- ADR associés/remplacés : [ADR-0051](0051-individual-teacher-bonus.md)

## Contexte

Le maximum individuel configurable constituait une étape inutile : les professeurs
choisissent librement les points de bonus pour chaque élève.

## Alternatives envisagées

Augmenter le maximum par défaut ne supprime pas le réglage. Garder un maximum facultatif
introduit une complication non demandée.

## Décision

Remplacer le maximum de saisie par une simple activation du bonus individuel. Accepter
les points positifs ou nuls au millième, dans les limites de représentation numérique.
Migrer automatiquement les carnets de la version 0.5.3985 en conservant toutes les
valeurs déjà attribuées. Le plafond de la note finale du devoir, distinct du plafond
de saisie, demeure inchangé. Les anciennes preuves d'ajustement restent lisibles.

## Conséquences positives

Le professeur active le bonus en un clic et n'a plus de maximum à choisir.

## Compromis et limites

Le montant attribué peut dépasser les points restant jusqu'au maximum du devoir.
La note finale continue d'appliquer le plafond existant ; le montant attribué reste
visible dans le carnet, les statistiques détaillées et les exports.

## Garde-fous et tests

Migration d'un bonus existant, saisie supérieure à un point, conservation des notes,
décimales, rechargement, Excel et justificatifs historiques, et parcours navigateur
sur les deux écrans de barème.

## Références

[Guide du carnet](../guides/voice-notebook.md).
