# ADR-0015 · Distinguer une batterie Radar du test d’un profil enregistré

- Statut : Accepté
- Date : 2026-12-04
- Liens : [Laboratoire](0011-teacher-laboratory.md), [Promotion](0013-radar-promotion.md)

## Contexte

Les protocoles du Radar comparent les méthodes d’un modèle, et imposent parfois la stratégie, le transport, le zoom ou le parallélisme. Ils ne constituent pas une preuve que les réglages enregistrés ont été exécutés.

## Décision

Le Laboratoire lance une batterie de notation distincte, sur les huit dessins de référence, en figeant le profil sélectionné. Les réglages automatiques sont résolus une fois pour cette batterie, les combinaisons incompatibles sont refusées sans conversion, et la notation passe par le même parcours que la correction scientifique directe. Seuls le dessin et la référence associée changent d’un passage à l’autre ; la référence n’est jamais envoyée au modèle. Une variante nécessitant volontairement une stratégie différente reste dans la comparaison de protocoles.

Le rapport de campagne distingue la configuration enregistrée, le plan appliqué et les mesures observées. La présence d’un contexte mère ne prouve pas l’utilisation de tokens mis en cache et un résultat synthétique ne constitue pas une validation pédagogique. La campagne est conservée dans l’historique expérimental sans modifier les scores des protocoles ni activer un profil professeur.

## Alternatives

Modifier tous les protocoles Radar pour qu’ils suivent le profil aurait changé la signification des comparaisons existantes. Dupliquer le moteur aurait créé un écart supplémentaire entre le test et Correction.

## Conséquences

Un même modèle peut apparaître dans les deux parcours avec des résultats différents, désormais attribués à des réglages et à un corpus identifiables. Les mesures dépendent notamment du serveur, de la quantification et du niveau de parallélisme réellement observé.

## Vérification

Les tests de plan couvrent le profil figé et les incompatibilités. Les tests navigateur vérifient les requêtes Responses d’un profil hybride à ×8, avec contexte mère activé et zoom désactivé sur toute la batterie.
