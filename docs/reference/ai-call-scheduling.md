# Ordonnancement IA des schémas scientifiques

Décisions d’architecture associées : [ADR-0008](../adr/0008-ai-scheduling.md).

Le mode **Continu** reste le réglage par défaut. Le mode **Vagues synchronisées** soumet les appels disponibles dans l’ordre du barème. Il attend les réponses actives, puis examine les reprises, replis, réparations et inspections nécessaires avant la vague suivante. Une vague peut inclure plusieurs critères successifs. Le compteur d’appels n’est pas le compteur de sous-critères terminés.

Le réglage est disponible dans la configuration IA. Il s’applique à la correction directe des schémas, au traitement en arrière-plan et aux méthodes correspondantes du Radar. La file de copies en arrière-plan conserve son traitement d’une copie à la fois. Les appels du mode par vagues sont bornés par le niveau du profil et les analyses de zoom par le plafond d’inspection. Les niveaux ×12 et ×16 sont expérimentaux dans la comparaison sur Ollama lorsque la capacité du serveur est confirmée. LM Studio reste plafonné à ×8 dans cette campagne.

Sur une route Responses locale compatible, le réglage **Contexte mère en correction de schémas** crée un contexte côté serveur avec l’image originale et `store: true`. Chaque copie a son propre contexte, et les branches d’évaluation initiales référencent leur mère commune. Le contexte est distinct du cache KV. Pour les profils LogProbs, la comparaison utilise les requêtes indépendantes. Les sessions Responses restent soumises à la gestion des données du serveur local.

## Correction de biologie par critères

Dans **Réglages IA → Mode expert → Réglages personnels · Biologie classique**,
choisissez la méthode générative, activez les réglages personnels et choisissez
jusqu’à **×8** critères simultanés. La file continue à traiter une copie à la fois.
Un serveur configuré avec moins de créneaux peut exécuter moins d’appels en parallèle.

**Contexte mère partagé** est optionnel et exige un serveur LM Studio local sur
`/v1/responses`. Une demande prépare la transcription et le sujet communs ; chaque
critère compatible repart du même identifiant sans renvoyer le texte intégral.
Une question avec contrat conserve un contexte indépendant. L’inspecteur réseau
distingue la préparation, les branches et les analyses sans contexte mère.
Le partage n’implique pas que le serveur réutilisera son cache ni qu’il atteindra huit
générations actives. Les réglages du Radar et des schémas ne changent pas.

## Mesurer sur LM Studio

1. Dans **Laboratoire → Schémas scientifiques → Cache multimodal et contexte partagé**, sélectionner **Comparer les stratégies d’ordonnancement IA**.
2. Choisir le profil, le contexte, le zoom, les copies et les niveaux. Commencer par A, B et C et trois répétitions, puis élargir aux autres copies représentatives. Renseigner le moteur, la quantification et le décodage spéculatif pour reproduire la campagne.
3. Fixer le modèle, le serveur, l’API, le barème, le thinking et le budget de génération pour chaque paire. Les ordres des deux modes alternent. Après une réinitialisation manuelle du cache, lancer un seul essai et confirmer son état. Le préchauffage est disponible pour les mesures à chaud et sa durée est exclue des essais.
4. Comparer les temps, les scores de référence et le nombre d’échecs avant toute décision. Les résultats techniques de la CI utilisent un fournisseur simulé. Le seuil expérimental recherché reste un gain de 20 % pour certaines configurations, à vérifier sur la machine locale.

L’export JSON contient les essais, les appels, les vagues et les mesures disponibles. Le TTFT mesure le délai jusqu’au premier token de texte reçu. Le prefill provient uniquement des métriques déclarées par le fournisseur. Les écarts d’au moins 500 ms entre tokens sont observés côté client et ne sont attribués à aucune cause. Le temps à la barrière correspond à l’écart entre le premier et le dernier appel terminés dans une vague.

## Référence historique du 30 novembre 2026

Gemma 4 12B QAT, LM Studio Responses, contexte mère partagé, thinking désactivé, budget de 8192 tokens. Companion a demandé et observé ×8. LM Studio était réglé sur ×12 selon l’utilisateur. Le test utilisait les copies A, B et C.

| Méthode | Durée moyenne | Sous-critères exacts | Somme des écarts absolus, moyenne par copie |
| --- | ---: | ---: | ---: |
| Générative sans zoom | 76,5 s | 42/57 | 1,46 pt |
| Générative avec zoom | 92,4 s | 41/57 | 1,70 pt |
| Hybride sans zoom | 74,0 s | 40/57 | 1,82 pt |
| Hybride avec zoom | 82,2 s | 40/57 | 1,89 pt |

Les 12 essais ont produit 306 requêtes, 12 transmissions d’image originale et aucun recadrage transmis. Le taux de cache déclaré était d’environ 2,88 %. Cette série précède l’ajout de l’ordonnanceur et sert de point de référence historique.
