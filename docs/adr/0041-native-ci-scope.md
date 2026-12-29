# ADR-0041 — Limiter les contrôles natifs à leurs dépendances

## Métadonnées

- Statut : Accepté
- Date : 2026-12-29
- ADR associés : [ADR-0022](0022-ci-tests-par-contexte.md), [ADR-0031](0031-local-scan-relay.md), [ADR-0035](0035-macos-desktop-wrapper.md)

## Contexte

La PR de dictée iPhone et JSON local a modifié le laboratoire React, sans
toucher au serveur Rust ni au pont Swift. Le filtrage des workflows par
`src/**` ou par le composant commun du laboratoire a pourtant déclenché des
compilations macOS et des tests de transport non pertinents.

## Décision

Conserver la sélection des contextes métier et du socle commun de l'ADR-0022.
Pour les contrôles supplémentaires, calculer indépendamment les dépendances
Rust, le paquet des services locaux macOS, le transport HTTPS de numérisation
et le pont de l'application macOS. Le planificateur Python compare les chemins
modifiés pour chaque PR et push ; un job Linux léger affiche sa décision avant
qu'un runner macOS ou une compilation Rust puisse être réservé.

- Un changement Qwen/Whisper dans le laboratoire déclenche uniquement les
  tests web sélectionnés ; le montage des deux interfaces de scan est couvert
  dans le socle commun par Playwright, sans serveur.
- Le code Rust déclenche ses tests, la recette HTTPS réelle et la compilation
  native. Une interface de transfert modifiée déclenche la recette HTTPS
  (avec compilation du relais nécessaire), mais pas les tests unitaires Rust
  ni l'archive macOS.
- Le panneau de services ou le script Whisper embarqué déclenche la recette
  native du paquet, pas les suites unitaires Rust inchangées.
- Le pont Swift/React, les entrées de scan partagées, les dépendances communes
  réellement consommées et les ressources natives gardent leur contrôle.
- Seule une modification des entrées du paquet des services autorise une
  publication native. Une modification de la CI elle-même permet de vérifier
  tous les contrôles concernés sans publier un ZIP inutile. Une publication
  reste bloquée par tout contrôle applicable en échec ou annulé.
- Le lancement manuel, ou une comparaison Git impossible, conserve une
  exécution complète prudente. Les vérifications globales non fonctionnelles
  et la découverte des tests du frontend restent inchangées.

## Garde-fous et limites

Des tests du planificateur rejouent les chemins de la PR Qwen et les familles
Rust, transport, Swift, dépendances communes, changements mixtes et repli.
Les tests navigateur Whisper et Continuité sont distincts du transport réel ;
les tests des deux parcours de scan appartiennent aussi au socle commun.
Un nouveau contrat natif doit être déclaré dans le planificateur avec son test.
La recette réelle sur un runner macOS reste nécessaire quand ce périmètre change.

## Références

- [Planificateur natif](../../scripts/native_ci_scope.py)
- [Planificateur métier](../../scripts/ci_scope.py)
- [Guide des tests](../guides/CONTRIBUTING_AI_AND_TESTING.md)
