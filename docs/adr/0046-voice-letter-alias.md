# ADR-0046 — Lettres vocales des lignes notées

## Métadonnées

- Statut : Proposé
- Date : 2026-12-29
- PR de référence : feat/grade-thousandths (complément de dictée)
- ADR associés/remplacés : [ADR-0018](0018-voice-notebook-pilot.md), [ADR-0024](0024-hierarchical-rubric-notebook.md), [ADR-0045](0045-grade-thousandths.md)

## Contexte

La dictée de sous-questions numérotées 1.1, 1.2, etc., et de notes décimales multiplie les ambiguïtés de ponctuation.

## Alternatives envisagées

Un second numéro vocal resterait un nombre et risquerait d'être pris pour les points. Changer les numéros officiels casserait la lecture du barème et les correspondances Excel.

## Décision

Calculer une lettre A…Z, AA… à partir de l'ordre des feuilles notées du carnet, indépendamment du filtre d'affichage. Ne jamais donner de lettre au groupe ni à son sous-total. Afficher l'alias à côté du libellé et le présenter dans le contexte local. Appeler LM Studio pour interpréter les dictées, y compris les phrases explicites. Le contexte contient les lettres vocales et les numéros officiels. Le lecteur local indépendant contrôle les propositions explicites, distingue la ponctuation séparatrice de la virgule décimale et bloque les lettres inconnues. Le LLM traite les phrases libres et les regroupements explicites (par exemple zéro pour les trois premières questions). Le contrôle existant des maxima et la sauvegarde restent communs. Les dictées historiques par numéro restent disponibles. Le prompt de Whisper fournit un exemple fictif.

## Conséquences positives

Aucune migration ni nouveau paramétrage. Les exports et les identifiants persistés restent inchangés. Le LLM reste chargé de générer les commandes JSON, tandis que les références et points explicites peuvent être vérifiés indépendamment.

## Compromis et limites

L'ordre du barème détermine les lettres : une modification de cet ordre les recalcule. Une lettre mal transcrite par Whisper peut être une autre lettre valide ; le professeur conserve les retours visibles et l'annulation existante. Le contrôle indépendant des listes explicites concerne une copie à la fois ; le LLM garde les formulations libres et les changements de copie. Une recette réelle de prononciation reste nécessaire.

## Garde-fous et tests

Tester les frontières Z/AA, les sous-questions, l'indépendance du filtre et de la copie, les décimales, les valeurs non reconnues, les alias répétés, la non-régression des numéros, les limites du barème et les appels LM Studio et la vérification des propositions explicites, ainsi que les regroupements libres. Recette navigateur avec PDF fictif et transcription simulée.

## Références

[Guide du carnet](../guides/voice-notebook.md)
