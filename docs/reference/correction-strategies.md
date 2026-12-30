# Stratégies de correction — plan progressif et invariants

Décisions d’architecture associées : [ADR-0007](../adr/0007-correction-strategies.md), [ADR-0012](../adr/0012-human-grading.md).

## Invariants

- **Classique par défaut** : chaque ancienne configuration et chaque ancien profil, même sans champ `correctionMethod`, conserve le comportement génératif actuel.
- **Ne pas confondre le parcours** (une copie / série) **avec la stratégie d'analyse** (générative / décisionnelle). La vision et la correction des schémas sont des phases indépendantes.
- **Pas de repli silencieux** : un choix décisionnel non supporté doit produire une erreur explicite avant tout appel réseau ; il ne doit pas masquer une exécution classique.
- **Même contrat métier** : critères, sous-critères, preuves, notes plafonnées et revue du professeur sont conservés pour les deux stratégies.
- **Schémas scientifiques** : conserver, dans un premier temps, la classification et l'analyse graphique existantes, puis introduire les décisions par attendu seulement si une preuve visuelle suffit ; aucun double comptage avec le texte.
- **CPU local** : ne jamais faire cohabiter deux moteurs en mémoire sans mesurer les coûts de changement ; sérialiser le traitement par copie et conserver la politique de keep-alive existante.
- **Données privées** : ne transmettre qu'au fournisseur explicitement configuré ; aucune API publique ni bascule implicite.

## Lot 1 — Socle sans changement de comportement

Le type de stratégie est défini dans le domaine, transmis en option au port IA et persisté dans les profils locaux. La stratégie décisionnelle était initialement affichée comme indisponible dans l'IHM ; le fournisseur refusait son activation tant qu'un adaptateur testé n'existait pas. Couverture : migration des configurations, choix par défaut, compatibilité du port, garde-fou HTTP et contrat UI.

## Lot 2 — Décisions par attendus

- Introduire le contrat `CriterionDecision` : `present | partial | absent | uncertain` avec preuve de la copie, sans convertir une pseudo-probabilité non calibrée en points.
- Barème déterministe : seuls les points définis par les attendus sont attribués ; les situations incertaines demandent une vérification, pas un zéro automatique.
- Première implémentation via prompts fermés et LLM d'analyse actuel, sans exiger un second modèle en RAM. Les preuves positives sont vérifiées contre la transcription. Les réponses partielles ou incertaines restent en statut not-evaluated, à vérifier par le professeur.
- Comparer sur un même jeu de copies et de barèmes avec le mode classique (précision, temps, tokens, taux d'alertes).
- Activer le choix dans la configuration IA *uniquement après tests verts* et conserver les résultats classiques. Les copies mises en file mémorisent leur méthode au moment de l'ajout.

## Lot 3 — Schémas, modèles spécialisés et optimisation

- Pour les schémas : réutiliser l'interprétation visuelle existante, puis appliquer les décisions sur les seuls attendus explicitement liés au schéma. Chaque preuve ambiguë reste vérifiable par le professeur.
- Ajouter un adaptateur spécialisé System One / Decision Model uniquement s'il est compatible avec les versions Ollama réellement utilisées ; ne jamais forcer une API non supportée.
- Mesurer les temps de chargement, de lecture, d'analyse, le débit, les appels et les coûts de changement de modèle sur 30 copies ; optimiser le contexte sans réduire la qualité scientifique.
- Observabilité et évaluations comparatives par stratégie, sans métriques techniques dans l'écran enseignant.

Chaque lot passe par une PR indépendante, les tests unitaires du domaine puis les tests d'intégration et quelques parcours Playwright ciblés. Fusion uniquement après CI verte et revue.

## Contrat de routage Ollama (novembre 2026)

- Le choix explicite **Classique** sélectionne `/api/chat` pour l’analyse / notation.
- Le choix explicite **Décisionnelle — décisions par attendu** sélectionne `/v1/systemone` pour l’analyse / notation, **indépendamment du nom du modèle** (y compris `kev:latest`). Un modèle incompatible produit une erreur explicite, sans repli automatique vers Chat.
- Les photos restent lues par le modèle Vision via `/api/chat`; les appels auxiliaires de lecture ne doivent pas être confondus avec la notation.
- Le fournisseur OpenAI compatible ne propose pas l’API native Ollama System One : le mode décisionnel y est refusé avec un message explicite plutôt que redirigé silencieusement.
- La correction en série regroupe tous les critères restants en un appel natif décisionnel pour une copie, tout en conservant le traitement séquentiel des copies.

## QCM sur copie annotée par l’étudiant

La lecture Vision généraliste transcrit les choix imprimés et conserve séparément les marques de sélection (lettres entourées, coches, croix ou soulignements) avec le numéro de question. Elle indique les choix multiples sous « Réponse sélectionnée : », distingue une absence de sélection réellement observable d’une sélection incertaine et ne déduit jamais la réponse de sa justesse scientifique. La séparation des annotations professorales préserve ces marques lorsqu’elles appartiennent à l’étudiant. La notation générative complète et par critère utilise les sélections transcrites ; une lecture ambiguë demande une vérification. Les prompts des OCR spécialisés restent inchangés. Pour une copie déjà corrigée, l’action Recorriger repart des images locales et n’utilise pas l’ancienne transcription. La précision de détection reste dépendante de la qualité de lecture du modèle.
