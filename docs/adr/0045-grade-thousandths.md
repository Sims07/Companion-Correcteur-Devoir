# ADR-0045 — Notes au millième

## Métadonnées

- Statut : Proposé
- Date : 2026-12-29
- PR de référence : feat/grade-thousandths
- ADR associés/remplacés : [ADR-0037](0037-scale-search.md)

## Contexte

Certains enseignants saisissent une note avec trois décimales. Le contrôle historique au centième refusait ces notes ou les arrondissait.

## Alternatives envisagées

Élargir seulement le champ n'éviterait ni la perte de précision dans le total, ni le rejet au rechargement. Imposer trois chiffres affichés à tous les enseignants alourdirait la lecture.

## Décision

Normaliser et additionner en millièmes entiers, accepter trois décimales dans le carnet et le barème, afficher jusqu'à trois décimales et préserver les valeurs numériques dans les exports. Les anciennes proportions au centième gardent leur arrondi ; une proportion dont la note ou le maximum initial comporte trois décimales utilise le millième. La recherche d'un objectif de moyenne garde sa cible au centième et son pas choisi. La recherche de bonus garde un pas de 0,01 sauf si le maximum ou les ajouts exigent 0,001.

## Conséquences positives

Une note de 1,125 reste 1,125 après rechargement, addition et export. Les anciennes notes enregistrées ne sont pas recalculées lors de la lecture.

## Compromis et limites

Une grille de recherche de bonus au millième est plus coûteuse ; l'estimation et le budget de calcul existants restent applicables. Les interprétations expérimentales du téléphone ne changent pas.

## Garde-fous et tests

Tester la saisie avec virgule et point, le refus d'une quatrième décimale, les totaux, le rechargement, l'export Excel, les ratios et la recherche avec des maxima au millième. Conserver la compatibilité des carnets déjà ajustés.

## Références

[Guide du carnet](../guides/voice-notebook.md)
