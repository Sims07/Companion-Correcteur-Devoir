# Espaces de travail

Correction, Laboratoire et Suivi & diagnostic partagent un même cadre de page afin de conserver une identité visuelle cohérente, sans mélanger les usages des professeurs et ceux du développeur.

## Règles communes

- Canevas desktop centré de 1 560 px maximum.
- Gouttières horizontales fluides sur desktop et 16 px sur mobile.
- Même hauteur de référence pour l'en-tête global.
- Espacement vertical généreux entre l'en-tête de page, la navigation et le contenu.
- Les panneaux utilisent les mêmes tokens, rayons et règles de densité du design system.

## Variantes métier

- **Correction** conserve une navigation latérale persistante pour le devoir, les étapes et le suivi du traitement. Le contenu principal bénéficie d'une colonne flexible et de panneaux plus spacieux.
- **Laboratoire** regroupe les expériences, leurs résultats et les radars. **Suivi & diagnostic** donne accès à l’Inspecteur réseau et à l’Observabilité. Chaque outil garde son historique.
- **Paramètres généraux → Fonctionnalités avancées** permet de passer en mode Professeur ou de masquer indépendamment les Radars et l’Observabilité. Les chemins existants vers les outils masqués redirigent vers la Correction ou, pour un Radar masqué dans le Laboratoire, vers les Campagnes.
- Les campagnes en cours, la collecte des traces et les données locales sont conservées. Le mode Professeur garde l’accès aux notifications de correction et à la sauvegarde.
- Les libellés de confidentialité suivent le transport effectivement configuré : un profil Ollama local et un profil API compatible OpenAI n'ont pas les mêmes garanties de localisation des données.
- La capture réseau est désactivée par défaut, y compris après une mise à jour. Pour reproduire un incident, activez **Paramètres généraux → Diagnostic réseau → Enregistrer les requêtes réseau** avant de relancer. Ce choix est mémorisé sur cet appareil. Le suivi des copies et des corrections ne dépend pas de ce réglage ; désactiver la capture ne supprime pas l’historique déjà enregistré.
- Le dépannage commence dans Observabilité par les exécutions en échec, avec accès direct à leur trace. Un raccourci ouvre l'Inspecteur réseau filtré sur les erreurs HTTP, sans prétendre corréler automatiquement une requête à une exécution. Les boutons de navigation classiques conservent la consultation complète. Dans le suivi des corrections, les prompts et réponses restent repliés par défaut. Dans l’Inspecteur réseau, sélectionner un appel IA ouvre **Message** (le texte du modèle). **Response** montre le flux HTTP brut, et **Détails techniques** regroupe les informations de génération et de validation, sans masquer le message.
- Un bouton « Copier un diagnostic technique » permet au professeur, à la demande du développeur, de partager un résumé exploitable sans extraire les copies : dates, statuts, durées, modèles et codes HTTP seulement. Aucun nom d'étudiant/devoir, note, barème, transcription, prompt, réponse brute, URL, en-tête ou corps réseau. Le contenu est généré localement uniquement après action de l'utilisateur et doit être relu avant partage.

Les layouts partagent les dimensions et le rythme, pas les composants métier. Éviter de fusionner les parcours dans un composant conditionnel géant.

## Responsive

À 980 px, la sidebar de correction se compacte. À 720 px, elle devient une navigation supérieure et les deux espaces utilisent des gouttières mobiles de 16 px.

Toute évolution de ces cadres doit préserver les navigations propres à chaque parcours et être couverte par les tests de contrat UI.

## Bibliothèque des devoirs

La gestion multi-devoirs est accessible dans un espace enseignant pleine largeur « Mes devoirs », distinct du canevas de correction. La bibliothèque présente les devoirs sous forme de cartes, permet la recherche par titre, description ou formation et propose des filtres par état de préparation et présence de corrections archivées. La barre latérale de correction conserve un accès compact au devoir actif et un raccourci vers cette bibliothèque.

Les profils de devoirs et les corrections archivées restent stockés localement dans le navigateur. La bibliothèque ne crée aucune synchronisation distante.
