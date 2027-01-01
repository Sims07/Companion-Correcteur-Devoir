# ADR-0051 — Bonus individuel du professeur

## Métadonnées

- Statut : Proposé
- Date : 2027-01-01
- PR de référence : feat/individual-teacher-bonus
- ADR associés/remplacés : [ADR-0036](0036-notebook-bonus.md), [ADR-0048](0048-cumulative-scale-justification.md)

## Contexte

Un professeur attribue occasionnellement un point supplémentaire à une bonne copie,
indépendamment des questions. Les autres copies sont déjà notées. L'utilisateur ne veut
ni réintroduire chaque note, ni faire passer le barème de 20 à 21.

## Alternatives envisagées

Une nouvelle question ordinaire augmente le maximum et nécessite de noter toutes les
copies. La transformation d'une question en bonus redistribue les points et ne répond
pas à ce cas. Un champ optionnel distinct conserve les critères originaux.

## Décision

Conserver un maximum optionnel au niveau du carnet et une valeur optionnelle par copie
(zéro si absente). Le professeur configure ce maximum dans le barème, puis saisit les
exceptions dans le carnet. Le bonus ne fait pas partie des critères IA, des lettres
vocales, ni des questions obligatoires. Il ne contribue qu'aux points restants jusqu'au
maximum officiel ; les points d'une question bonus explicitement non plafonnée restent
acquis. Calcul en millièmes, même règle pour les résultats, simulations et exports.
Les instantanés de justification gardent les bonus enregistrés au moment de validation.

## Conséquences positives

Aucune ressaisie des notes, aucune modification du barème de référence ; les données
locales et anciennes sauvegardes restent lisibles. Un étudiant sans bonus n'a pas de
nouvelle question obligatoire.

## Compromis et limites

Le bonus est saisi manuellement, indépendamment de la dictée et de la correction IA.
Un seul maximum facultatif par devoir ; sa réduction est refusée si une valeur existante
le dépasse. Le retrait est explicite et ne supprime aucune note ordinaire.

## Garde-fous et tests

Préservation des notes existantes, du zéro implicite et des copies partielles,
rechargement et sauvegarde, décimales, plafond, combinaison avec les questions bonus,
nouvelle validation IA, recherche de barème, export Excel et historique cumulatif.
Cas navigateur sur un devoir déjà noté.

## Références

[Guide du carnet](../guides/voice-notebook.md).
