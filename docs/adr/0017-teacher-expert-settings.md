# ADR-0017 — Affichage expert et réglages personnels de correction

## Métadonnées

- Statut : Accepté
- Date : 2026-12-04

## Contexte

La promotion est utile pour figer une méthode expérimentale, mais elle complique
le choix de la stratégie de correction lorsqu’un professeur souhaite régler
directement les modèles et les paramètres d’inférence. Voir l’[ADR-0014](0014-correction-method-assignments.md).

## Alternatives envisagées

Réutiliser automatiquement la configuration du Laboratoire couplerait un essai à une
correction réelle. Faire du switch expert un sélecteur d’exécution rendrait la méthode
dépendante de ce qui est visible à l’écran et de la navigation du professeur.

## Décision

Le switch est une préférence d’affichage locale (sans effet sur la configuration
opérationnelle). Correction conserve séparément des réglages personnels validés en
lecture pour la biologie et les schémas, avec une activation explicite par catégorie.
Ils ne contiennent ni adresse, ni jeton, ni modèle propre : ils s’appliquent aux connexions
et modèles choisis dans les Réglages IA. Les méthodes personnelles locales empruntent
la même résolution de capacités que les publications, et l’instantané identifie la
source et les réglages appliqués. La vue simple affiche l’origine et le modèle
effectifs ainsi que le motif d’un repli éventuel.

Une édition inactive ne change pas la méthode utilisée. Une méthode personnelle activée
prime sur l’affectation du Laboratoire dans sa catégorie. Désactiver l’usage personnel
rend la main à l’affectation précédente ou au Standard. Une activation explicite
d’une promotion, un retour au Standard ou au profil précédent désactive l’usage
personnel dans la catégorie concernée sans effacer ses valeurs. Un profil mixte
explicitement publié, activé et compatible garde la priorité pour les devoirs mixtes.

En biologie générative, le professeur peut demander jusqu’à huit critères simultanés
par copie. Les résultats restent ordonnés par le barème et la file traite toujours
une copie à la fois. Avec l’option contexte mère et une adresse LM Studio locale
`/v1/responses`, la transcription et le sujet communs sont stockés côté serveur pour ce traitement, selon sa politique de conservation. Chaque
critère indépendant part du même contexte ; un contrat avec réponse ciblée conserve
son propre périmètre et n’utilise pas le contexte commun. Un contexte indisponible
est signalé dans l’inspecteur réseau et le critère peut être repris sans contexte
mère sur le même serveur. Ces réglages ne changent pas les méthodes du Radar.

## Conséquences positives

Le professeur peut modifier et évaluer son propre réglage sans faire une
promotion intermédiaire, et retrouver le même comportement une fois l’éditeur masqué.

## Compromis et limites

Seuls les paramètres de l’exécution réelle sont proposés : les stratégies
comparatives du Laboratoire ne sont pas exécutées en Correction. Une configuration
incompatible est expliquée, avec le Standard comme repli local ; aucun changement
automatique d’URL ou envoi vers une destination non locale.

## Garde-fous et tests

Persistance locale et restauration, résolution par catégorie, compatibilité du repli
et immutabilité de l’instantané. Le navigateur vérifie la présence du résumé, l’accès
aux paramètres, et l’absence de changement d’exécution après masquage et rechargement.


## Références

- [Séparation des usages Professeur et Laboratoire](0011-teacher-laboratory.md)
- [Affectation des méthodes par catégorie](0014-correction-method-assignments.md)
