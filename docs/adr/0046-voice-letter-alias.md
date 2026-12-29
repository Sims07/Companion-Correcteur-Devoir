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

Calculer une lettre A…Z, AA… à partir de l'ordre des feuilles notées du carnet, indépendamment du filtre d'affichage. Ne jamais donner de lettre au groupe ni à son sous-total. Afficher l'alias à côté du libellé et le présenter dans le contexte local. Pour une dictée contenant explicitement « ligne », reconnaître localement le lot complet avec des références exactes et des points jusqu'à trois décimales ; refuser les inconnues, doublons et formulations indécidables sans appel génératif. Le contrôle existant des maxima et la sauvegarde restent communs. Les dictées historiques par numéro restent disponibles. Le prompt de Whisper fournit un exemple fictif.

## Conséquences positives

Aucune migration ni nouveau paramétrage. Les exports et les identifiants persistés restent inchangés. La dictée explicite ne nécessite pas une génération JSON par le LLM après transcription.

## Compromis et limites

L'ordre du barème détermine les lettres : une modification de cet ordre les recalcule. Une lettre mal transcrite par Whisper peut être une autre lettre valide ; le professeur conserve les retours visibles et l'annulation existante. Les listes vocales explicites concernent une copie à la fois, contrairement à certaines formulations libres historiques. Une recette réelle de prononciation reste nécessaire.

## Garde-fous et tests

Tester les frontières Z/AA, les sous-questions, l'indépendance du filtre et de la copie, les décimales, les valeurs non reconnues, les alias répétés, la non-régression des numéros, les limites du barème et la non-utilisation de LM Studio pour les lettres. Recette navigateur avec PDF fictif et transcription simulée.

## Références

[Guide du carnet](../guides/voice-notebook.md)
