# ADR-0042 — POC Apple Intelligence pour la dictée de notes

## Métadonnées

- Statut : Proposé
- Date : 2026-12-29
- PR de référence : feat/apple-notes-shortcut-poc
- ADR associé : [ADR-0040](0040-local-json-probe.md)

## Contexte

Sur iPhone 17 Pro, le POC Qwen 0,5B ONNX q8 dans Safari a provoqué un
rechargement de page à 100 % du chargement. La cause exacte n'a pas été mesurée
sur cet appareil. Sur ordinateur Linux, quatre exports ONNX ont été réellement
chargés via Transformers.js et ORT CPU : SmolLM2 135M q8, Gemma3 270M q4,
LFM2.5 350M q4 et Qwen2.5 0,5B q8. Aucun n'a fourni une interprétation
JSON fiable sur les dictées fictives testées. Ce benchmark n'est pas une
mesure de Safari.

À l'inverse, le test manuel sur iPhone via Raccourcis et Apple Intelligence
Cloud a retourné exactement les deux objets JSON fictifs
`{"Q1":1,"Q2":2,"Q3":3}` et `{"Q1":1.75,"Q2":0,"Q3":2.5}`.
Le responsable du produit a autorisé la piste en ligne pour la saisie de notes.
Le mode local Apple reste une variante à tester séparément.

## Alternatives envisagées

Charger encore des modèles ONNX plus petits malgré leurs résultats négatifs,
exposer le Mac mini, intégrer une clé API dans la PWA ou réécrire en Swift.
La piste Raccourcis permet un test ciblé sans serveur supplémentaire, clé API
dans le navigateur ni nouvelle installation native.

## Décision

POC isolé dans le laboratoire, via un raccourci iOS nommé Compagnon Notes.
Une action volontaire copie un prompt fictif, précédé d'une marque de protocole,
dans le presse-papiers et ouvre le raccourci via le schéma URL documenté
`shortcuts://run-shortcut?name=Compagnon%20Notes&input=clipboard`. Aucun
contenu de la dictée, note, nom ou identifiant n'est placé dans l'URL.
Le raccourci vérifie la marque, appelle le modèle explicitement choisi,
puis copie le JSON résultant. Le navigateur importe le texte seulement sur
action volontaire. Le retour éventuel par URL est une adresse constante
vers le laboratoire, sans données.

La PWA affiche la réponse brute, valide les clés, les notes numériques,
les limites du barème et l'exclusivité d'une clarification, refuse les clés
dupliquées, puis compare les résultats aux références fictives. Elle ne
modifie pas de note réelle et ne persiste pas les dictées ni les résultats.
Le modèle Cloud est explicitement en ligne ; aucune donnée d'élève n'est
autorisée dans ce POC.

## Conséquences positives

Le test de qualité et le test d'intégration sont distingués. Le modèle Apple
n'occupe pas la mémoire JavaScript de Safari. Les tests de navigateur peuvent
vérifier le contrat et le passage par presse-papiers sans simuler une
inférence réussie.

## Compromis et limites

L'installation du raccourci et son modèle sont à configurer une fois sur
l'iPhone. iOS peut exiger une ouverture ou autorisation de collage
supplémentaire ; le retour dans une PWA installée reste à vérifier.
Le test manuel Cloud réussi ne garantit ni la qualité sur une dictée libre,
ni la réussite sur le modèle Sur l'appareil, ni une génération contrainte.
Un vrai parcours enseignant nécessiterait une corrélation fiable des requêtes,
une revue de confidentialité et un retour de résultat sans ambiguïté.
Aucune note n'est appliquée à ce stade.

## Garde-fous et tests

Les deux résultats manuels sont des références fixes de test. Vérifier les
décimales, zéro, le dépassement du barème, les inconnues, doublons, erreurs
de syntaxe et la protection des URLs. Le parcours navigateur simule le
presse-papiers ; seul l'iPhone peut valider l'ouverture réelle du raccourci,
la réponse Cloud et le retour. Le raccourci doit arrêter avant l'appel IA
si l'entrée ne commence pas par COMPAGNON_POC_V1.

## Références

- [Exécution d'un raccourci via URL](https://support.apple.com/en-ie/guide/shortcuts/apd624386f42/10.0/ios/27)
- [Apple Intelligence dans Raccourcis](https://support.apple.com/guide/shortcuts/use-apple-intelligence-in-shortcuts-tpg3vrvwmclv/ios)
- [Poc JSON local](0040-local-json-probe.md)
