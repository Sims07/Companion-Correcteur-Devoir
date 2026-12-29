# Règles de contribution et de collaboration avec l’assistant IA

Ce document définit les règles à respecter pour toute évolution de Companion Correcteur Devoir, qu’elle soit réalisée par un développeur ou avec l’aide d’un assistant IA. Il sert de référence persistante entre les sessions de travail.

## 1. Workflow GitHub obligatoire

- Toute modification du code ou de la documentation passe par une branche dédiée et une Pull Request (PR).
- Ne pas considérer une modification comme terminée simplement parce que le code a été écrit ou commité.
- Attendre que les contrôles CI pertinents soient terminés et **verts sur le dernier commit de la PR** avant d’annoncer que le travail est validé.
- Si un test ou un contrôle échoue, examiner les logs, corriger le problème sur la branche concernée, puis attendre le résultat de la nouvelle exécution.
- Ne jamais annoncer que les tests passent sur la base d’une exécution ancienne, d’un résultat encore en cours ou d’une supposition.
- Ne pas fusionner une PR sans instruction explicite du responsable du projet.
- Dans les comptes rendus, distinguer clairement ce qui est modifié, ce qui a été testé, ce qui reste en cours et ce qui est effectivement validé.

### Périmètre des contrôles natifs

Les tests métier sélectionnent les contextes touchés et le socle commun.
Les workflows natifs utilisent en plus le [planificateur de dépendances](../../scripts/native_ci_scope.py)
(voir [ADR-0041](../adr/0041-native-ci-scope.md)). Un changement web sans
dépendance du scan/bridge ne démarre ni compilation Rust, ni runner macOS.
Les recettes HTTPS réelles, les tests Rust et les contrôles des deux
applications macOS restent activés pour leurs propres dépendances. Les
modifications de la CI et le lancement manuel conservent une validation
complète des contrôles concernés ; une comparaison Git impossible déclenche
la suite de secours.

## 2. Chaque changement doit être couvert par des tests

- Toute modification fonctionnelle ou structurelle doit inclure les tests qui la couvrent dans la même PR.
- Ajouter les tests au moment du changement, et non dans une étape ultérieure oubliée.
- Choisir le type de test selon le comportement ou la propriété réellement vérifiés, pas selon le fichier où le test est placé.
- Privilégier des tests robustes et utiles qui vérifient le comportement observable. Les assertions sur le texte du code source peuvent servir de garde-fous ciblés, mais ne remplacent pas des tests d’exécution lorsqu’un comportement peut être testé directement.
- Ne pas affaiblir ou supprimer des tests existants uniquement pour faire passer la CI. Toute modification d’un test existant doit rester justifiée par le comportement attendu.

### Où ajouter un test

Tous les tests du projet vivent sous `tests/`.

| Outil | Emplacement | Exemple |
| --- | --- | --- |
| Vitest | Sous-dossier correspondant au code testé, suffixe `.test.ts` ou `.test.tsx` | `src/correction/domain/scientificDiagram.ts` → `tests/domain/correction/scientificDiagram.test.ts` |
| Playwright | `tests/e2e/*.spec.ts` | Parcours de correction enseignant |
| unittest | `tests/python/test_*.py` | Lanceur HTTPS pour LM Studio |

Chaque suite est découverte directement par son outil. Importer les fonctions ou fixtures partagées depuis un module auxiliaire, jamais depuis une autre suite. La CI compare les fichiers de tests versionnés à la collecte de Vitest et de Playwright et vérifie la convention Python. Pour reproduire ce contrôle après avoir indexé les nouveaux fichiers, lancer `python3 scripts/check_test_discovery.py` depuis la racine.

## 3. Pyramide de tests

Respecter la pyramide de tests : beaucoup de tests unitaires rapides, des tests d’intégration ciblés, puis un nombre plus limité de tests de bout en bout lorsque cela apporte une réelle valeur.

- **Tests unitaires** : vérifier une fonction, une règle métier ou un composant isolé avec ses dépendances contrôlées.
- **Tests d’intégration** : vérifier les interactions entre plusieurs composants, ports, adaptateurs ou systèmes intégrés.
- **Tests de bout en bout (E2E)** : vérifier un parcours utilisateur complet, de manière ciblée, pour les scénarios critiques.
- **Tests d’interface** : pour un comportement React, tester si possible le rendu, les interactions, l’état accessible et les changements visibles plutôt que seulement la présence de chaînes dans le fichier source.
- Choisir le niveau le plus simple qui prouve correctement la propriété ; ne pas transformer chaque vérification en test E2E.

## 4. Les tests d’architecture ont un périmètre précis

Les tests d’architecture ne sont pas des tests fonctionnels ou des tests d’interface.

Dans ce projet, ils doivent notamment vérifier que l’architecture hexagonale est respectée et que les règles de dépendances entre les couches sont préservées.

Exemples de responsabilités adaptées aux tests d’architecture :
- empêcher le domaine de dépendre de détails d’infrastructure ou d’adaptateurs ;
- contrôler le sens autorisé des dépendances entre domaine, ports, cas d’usage et adaptateurs ;
- détecter les imports interdits et les régressions de frontières entre couches.

Exemples qui **ne sont pas** des tests d’architecture :
- vérifier que la vue enseignant est sélectionnée par défaut ;
- vérifier qu’un bouton change le mode d’interface ;
- vérifier qu’un panneau de configuration IA est visible ou masqué ;
- vérifier qu’un texte d’accueil change selon l’état de l’interface.

Ces derniers relèvent des tests unitaires, de composants ou d’interface, selon leur implémentation.

**Règle impérative : ne pas ajouter des tests de comportement UI dans `tests/architecture.test.ts` simplement parce que ce fichier existe déjà.** Créer ou utiliser un fichier de tests adapté au sujet testé.

## 5. Critères de validation d’une PR

Avant de déclarer une PR validée, vérifier au minimum :
- le lint (`npm run lint`) ;
- le typecheck ;
- la suite de tests ;
- les contrôles de couverture configurés dans le dépôt ;
- le build ;
- les autres contrôles CI pertinents pour les fichiers modifiés.

La validation doit porter sur le commit le plus récent de la branche. Si un nouveau commit est poussé après un résultat vert, attendre les contrôles correspondant à ce nouveau commit.

## 6. Principes propres au projet

- Préserver l’architecture hexagonale et ses règles de dépendance.
- Maintenir la séparation entre l’interface destinée aux enseignants et les outils de diagnostic technique de l’IA lorsque ces deux modes sont concernés.
- Préserver la confidentialité des copies : favoriser le traitement local via LM Studio et ne pas envoyer de copies vers un service cloud sans décision explicite et transparente de l’utilisateur.
- L’IA assiste l’enseignant ; elle doit signaler ses incertitudes et demander des précisions quand nécessaire. Le professeur garde la maîtrise du barème et de la décision finale.
- Toute évolution de ces comportements doit être couverte par des tests adaptés.

## 7. Compte rendu de fin de travail

Un compte rendu doit donner :
1. le lien de la PR ;
2. les changements principaux ;
3. les tests ajoutés ou adaptés et ce qu’ils vérifient ;
4. l’état réel des contrôles CI sur le dernier commit ;
5. les éventuels points non validés ou risques restants.

Ne jamais utiliser « terminé », « validé » ou « tout est bon » tant que les vérifications exigées ne sont pas vertes. Si la CI est encore en cours, le dire explicitement.

## 8. Dépendances reproductibles

- Installer avec `npm ci` en développement et en CI ; versionner `package-lock.json`.
- Toute dépendance directe doit avoir une version exacte, sans `latest`, `^` ou `~` ; mettre à jour le manifeste et le lockfile dans la même PR (`npm install --save-exact ...`, ou `--save-dev --save-exact`).
- Vérifier le lint, le typecheck et les tests après chaque mise à jour. Ne jamais fabriquer le lockfile manuellement.
- ESLint bloque les usages de `debugger`, de `var`, le code inaccessible et les violations des règles d’appel et de dépendances des hooks React. TypeScript strict reste obligatoire. Étendre les règles par petits lots, sans désactiver les erreurs existantes pour faire passer la CI.

## Gouvernance documentaire et ADR

- Consulter l’[index documentaire](../README.md) et le [registre des ADR](../adr/README.md) avant toute décision structurante.
- Toute décision durable touchant les frontières, dépendances, stockage, confidentialité, transport IA ou contrats transversaux reçoit un ADR dans la même PR ; utiliser le [modèle](../adr/0000-template.md). Une expérimentation seule reste documentée dans `docs/experiments/`.
- Un ADR accepté est historique : pour changer la décision, créer un nouvel ADR, relier les deux et marquer le précédent comme remplacé. Ne pas inventer les alternatives ni les dates historiques ; indiquer les informations non établies.
- La documentation vivante décrit le fonctionnement courant et référence les ADR ; ne pas recopier une décision intégralement. Conserver les mesures et protocoles historiques.
- Exécuter `python3 scripts/check_documentation.py` et les tests Python. La CI vérifie les liens Markdown relatifs (y compris les ancres de titres), la structure, les identifiants et l’index des ADR. La revue humaine vérifie la pertinence et les sources des décisions ; les tests d’architecture contrôlent les règles exécutables.

## Tests CI par contexte

Les modifications de Correction, du Laboratoire (`evaluation`) et du moteur IA
(`ai-engine`) font tourner les tests des seuls contextes modifiés et du socle
commun, sur les PR comme sur `main`. Une modification exclusivement partagée
lance les tests du socle. Le registre [test-scopes.json](../../scripts/test-scopes.json)
attribue chaque test à son contexte ; un test de contrat peut appartenir à deux
contextes. Ajouter ou retirer l’entrée en même temps que le fichier de test.
La collecte et les contrôles de lint, de types, de documentation et de build
restent globaux.

Toute modification de `src/shell/ui/App.tsx` déclenche la suite complète,
car ce composant orchestre tous les contextes, notamment le carnet et la dictée.

L’onglet de synthèse du workflow affiche les contextes et le nombre de fichiers.
Un changement sans périmètre métier fiable (par exemple dépendances, configuration
de CI ou aide de test commune non rattachée) exécute la suite complète, comme
le bouton manuel **Run workflow** de **Tests**. La couverture globale et son
badge sont calculés uniquement sur une suite complète, sans interpréter une
couverture partielle comme couverture de l’application.

Pour simuler le périmètre local avant la PR, après avoir commité sur la branche :

```sh
python3 scripts/ci_scope.py plan --base "$(git merge-base HEAD origin/main)" --output /tmp/companion-test-plan.json
python3 scripts/ci_scope.py run unit --plan /tmp/companion-test-plan.json
python3 scripts/ci_scope.py run e2e --plan /tmp/companion-test-plan.json
```

## Outils de compilation et de contrôle

Utiliser `npm ci`, puis `npm run typecheck` pour invoquer explicitement le compilateur TypeScript 7 installé sous l’alias `typescript-compiler`. Le parseur ESLint 8.76 et les tests d’architecture utilisent encore l’API de TypeScript 6. Retirer cet alias quand le parseur acceptera la version 7. Ne pas dépendre de l’ordre de création du lien `node_modules/.bin/tsc`.

La CI contrôle les dépendances de production à chaque passage. Le lundi, elle inclut les outils de développement et sélectionne toute la suite. Relire les PR Dependabot par famille avant fusion.
