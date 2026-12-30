# ADR-0049 — Dictée libre et références courtes

## Métadonnées

- Statut : Proposé
- Date : 2026-12-30
- PR de référence : feat/compact-voice-grading
- ADR associés/remplacés : [ADR-0046](0046-voice-letter-alias.md)

## Contexte

Le premier enseignant a tenté « ligne A 0, ligne 2 3 » et souhaite dicter « A 0, B 2, C 1,165 ». Le LLM demandait parfois inutilement l'unité. Chaque professeur doit pouvoir parler naturellement.

## Alternatives envisagées

Imposer ligne et point alourdit la saisie ; imposer une grammaire stricte empêcherait les corrections et les regroupements naturels. Confier une liste explicite au seul LLM laisse un risque de refus ou d'association erronée.

## Décision

Raccourcir le prompt à l'intention de notation et au résultat JSON : retrouver l'identifiant de chaque question et sa note par référence, numéro, ordre ou titre. Aucune syntaxe ni unité obligatoire. Appeler le LLM avec la transcription originale. Pour une liste courte intégralement vérifiable, reconnaître indépendamment les paires et utiliser ce résultat seulement si la réponse du LLM ne correspond pas à la liste ou demande une précision inutile. Ne pas traiter une phrase libre comme une liste partielle. Après « ligne », un entier est un rang de ligne, distinct du numéro officiel de question. Les contrôles existants de maxima et d'enregistrement demeurent communs.

## Conséquences positives

Saisie plus rapide, zéros et millièmes conservés, aucune modification du barème ou des identifiants. Le LLM reste libre sur les formulations non reconnues comme listes explicites.

## Compromis et limites

Une lettre transcrite comme une autre lettre valide demeure un risque de transcription. Les ambiguïtés explicites, doublons, références inconnues et précision invalide sont bloqués. Une panne réseau ou une annulation n'est pas transformée en réussite. Le passage audio réel nécessite un essai du professeur.

## Garde-fous et tests

Tester les phrases du professeur, alias doubles, zéros, trois décimales, mots français, rang numérique, valeurs hors barème, refus du modèle, mauvaise association, ambiguïtés, absence de réponse ou annulation, et formulations libres. Tester le parcours navigateur avec transcription et réponse LLM simulées.

## Références

[Guide du carnet](../guides/voice-notebook.md)
