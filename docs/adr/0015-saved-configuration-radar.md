# ADR-0015 — Distinguer une batterie Radar du test d’un profil enregistré

## Métadonnées

- Statut : Accepté
- Date : 2026-12-04
- ADR associés : [Laboratoire](0011-teacher-laboratory.md), [Promotion](0013-radar-promotion.md)

## Contexte

Les protocoles du Radar comparent les méthodes d’un modèle, et imposent parfois la stratégie, le transport, le zoom ou le parallélisme. Ils ne constituent pas une preuve que les réglages enregistrés ont été exécutés.

## Décision

Le Laboratoire lance une batterie de notation distincte, sur les huit dessins de référence, en figeant le profil sélectionné. Les réglages automatiques sont résolus une fois pour cette batterie, les combinaisons incompatibles sont refusées sans conversion, et la notation passe par le même parcours que la correction scientifique directe. Seuls le dessin et la référence associée changent d’un passage à l’autre ; la référence n’est jamais envoyée au modèle. Une variante nécessitant volontairement une stratégie différente reste dans la comparaison de protocoles.

Dans **Tester les traits D/E en un clic**, la notation reprend aussi le niveau de raisonnement du profil enregistré, sans modifier la méthode, les dessins ni le barème. Le comparatif explicite Think OFF/ON garde ses deux réglages imposés. Les rapports déjà enregistrés conservent les paramètres effectivement envoyés.

Le rapport de campagne distingue la configuration enregistrée, le plan appliqué et les mesures observées. La présence d’un contexte mère ne prouve pas l’utilisation de tokens mis en cache et un résultat synthétique ne constitue pas une validation pédagogique. La campagne est conservée dans l’historique expérimental sans modifier les scores des protocoles ni activer un profil professeur.

## Alternatives envisagées

Modifier tous les protocoles Radar pour qu’ils suivent le profil aurait changé la signification des comparaisons existantes. Dupliquer le moteur aurait créé un écart supplémentaire entre le test et Correction.

## Conséquences positives

Un même modèle peut apparaître dans les deux parcours avec des résultats différents, désormais attribués à des réglages et à un corpus identifiables.

## Compromis et limites

Les mesures dépendent notamment du serveur, de la quantification et du niveau de parallélisme réellement observé.

## Garde-fous et tests

Les tests de plan couvrent le profil figé et les incompatibilités. Les tests navigateur vérifient les requêtes Responses d’un profil hybride à ×8, avec contexte mère activé et zoom désactivé sur toute la batterie.

## Références

- [Guide du Laboratoire](../experiments/laboratoire-validation.md)
- [PR #669](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/669)
