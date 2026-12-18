# Expérience de correction : priorité au temps enseignant

Décisions d’architecture associées : [ADR-0012](../adr/0012-human-grading.md), [ADR-0011](../adr/0011-teacher-laboratory.md).

## Principe produit non négociable

**La correction générée doit être nettement plus rapide à lire que la copie originale.** L'application n'a pas pour objectif de produire un second devoir, ni un rapport académique destiné à un autre correcteur. Elle doit aider un enseignant expert de sa discipline à prendre rapidement des décisions fiables.

Chaque évolution de l'interface, du domaine, des prompts, des modèles et de la restitution doit répondre à cette question :

> Cette information aide-t-elle réellement l'enseignant à décider plus vite ou plus sûrement ? Si non, elle ne doit pas occuper l'espace principal de correction.

Ce principe s'applique à toutes les disciplines, avec une attention particulière aux exigences de rigueur scientifique des corrections universitaires en biologie.

## Modèle de lecture : les exceptions d'abord

Le parcours normal de correction doit mettre en évidence les éléments qui méritent une attention humaine, plutôt que dérouler toutes les explications produites par le modèle.

- **À examiner en premier :** points retirés, réponse partielle ou incorrecte, preuve absente, transcription incertaine, confiance faible, question explicite à l'enseignant, ambiguïté susceptible de changer la note.
- **Sans alerte :** résultat complet, étayé et de confiance élevée. Il est retenu par défaut et reste visible dans le récapitulatif ; aucune confirmation n'est demandée.
- **Toujours possible :** afficher tous les critères et ouvrir chaque justification, même lorsqu'elle n'est pas présentée par défaut.

Une déduction n'est jamais masquée comme un résultat banal : tout critère noté sous son maximum appartient à la liste des éléments à examiner. Une incertitude ou une preuve manquante reste prioritaire, même si la note proposée est maximale.

## Trois niveaux d'information

1. **Lecture immédiate (par défaut)** : note proposée, points par critère, raison courte de chaque alerte (une phrase, maximum 18 mots visibles), question concrète en cas de doute et action rapide pour retrouver la page. Un commentaire suggéré se copie en un clic sans afficher son texte complet. Les critères sans alerte restent regroupés avec leur preuve courte (12 mots maximum).
2. **Détail à la demande** : preuve complète, ventilation des schémas, repère de page et question ou texte long. Ces détails restent repliés.
3. **Diagnostic IA** : sorties brutes, prompts, confiance, comparaison de modèles, timings, stratégies expérimentales et arbitrage. Ces informations restent dans les espaces de diagnostic/observabilité et ne polluent pas l'interface enseignante.

## Règles de rédaction des résultats

- Une justification explique le fait décisif qui motive la note, en une phrase courte (cible : 18 mots maximum).
- Une preuve cite uniquement le fragment minimal utile, fidèle à la copie (cible : 12 mots maximum).
- Ne jamais paraphraser la réponse entière, recopier le barème ou raconter le raisonnement interne du modèle.
- Pour une réponse correcte, une confirmation très brève suffit.
- Pour une réponse partielle, nommer uniquement l'élément manquant ou incorrect.
- Pour une réponse incorrecte, nommer précisément l'erreur déterminante.
- Pour une absence, signaler ce qui manque sans inventer de preuve.
- Pour une ambiguïté, formuler une question concrète dont la réponse peut modifier la note.
- Pour une confiance faible ou une lecture illisible, demander une vérification humaine ; ne jamais transformer un doute de lecture en erreur scientifique.
- Un commentaire pédagogique destiné à être reporté sur la copie est distinct de la justification. Il est attendu lorsqu'une remarque concrète est utile ; il peut rester vide pour une note maximale de confiance élevée.
- Pour une note maximale avec confiance élevée, rationale peut être une chaîne vide ; evidence reste obligatoire et non vide.
- Les limites 18/12/12 mots sont mesurées sur le texte original du modèle, sans troncature ; les dépassements doivent rester visibles dans les diagnostics.

Ces limites de longueur sont des objectifs de lisibilité, pas une autorisation de supprimer une nuance nécessaire à la décision. La fidélité à la copie et au barème prime toujours.

## Actions humaines et sécurité de notation

- La proposition de l'IA est retenue par défaut dès que l'analyse complète est terminée : une copie sans alerte peut être validée en une seule action. S’il reste des critères évalués mais signalés, « Voir les points à vérifier » y conduit et la validation globale demande une confirmation explicite. Une note conservée de cette manière est archivée comme « Accepté sans vérification », jamais comme « Vérifié ». Le raccourci de validation suit la même règle. L’archivage ne publie aucune note.
- Cette acceptation par défaut est un état de travail, pas une publication ni une communication automatique de la note à l'étudiant. Le professeur reste libre de modifier les points et commentaires avant de reporter la note sur la copie.
- Les notes proposées mais signalées peuvent être acceptées en une fois, avec confirmation, sans parcourir chaque carte. Depuis le carnet, cela valide la copie et revient à la saisie des notes. Les éléments qui n’ont pas de note exploitable restent à noter.
- Un sous-critère non évalué est affiché avec sa proposition chiffrée et sa question. Il doit être tranché avant de valider la copie, sauf si l'enseignant saisit explicitement une note globale pour son critère.
- Lorsqu’une note est ventilée sur les sous-critères du barème, le professeur modifie les points ligne par ligne et la note du critère se recalcule. Une note globale sans ventilation exploitable reste modifiable en bloc ; aucune répartition ne se fait automatiquement. Le professeur peut aussi ajouter un commentaire.
- Une correction active privilégie les exceptions ; une correction archivée affiche tous les critères par défaut.
- Le calcul des totaux, plafonds et cohérences reste déterministe côté application, jamais délégué au texte explicatif du modèle.

## Principes d'interface

- Donner la priorité visuelle à la note et aux décisions en attente, pas aux paragraphes explicatifs.
- Ne pas afficher en permanence les preuves, justifications, commentaires suggérés et ventilations détaillées. Les détails des sous-critères et des schémas sont repliés par défaut, même lorsqu'un point est signalé.
- Conserver la copie originale comme source de vérité et rendre les preuves localisables sur la page.
- Distinguer dans le bilan une note de critère à examiner d'un sous-critère à trancher. Ne pas compter les deux pour une même décision.
- Regrouper les preuves, le barème et l'analyse détaillée derrière « Détails du barème et de l’analyse ». La synthèse brute de l'IA reste dans l'export JSON, pas au-dessus des notes.
- Permettre d'ouvrir tous les critères sans perdre les modifications déjà effectuées.
- Les libellés doivent être compréhensibles par un professeur, sans vocabulaire de laboratoire IA.
- Le mode Diagnostic IA reste séparé du parcours enseignant.

## Mesure de réussite

Une évolution de la correction doit être évaluée selon :
- le temps nécessaire pour comprendre la proposition et finaliser une copie ;
- le nombre de mots affichés avant interaction, comparé au volume de la copie (texte utile des critères : titres, scores, raisons, justifications et commentaires, hors navigation) ;
- le nombre de critères et de points à examiner, et le nombre de notes ajustées par l'enseignant ;
- le taux de modification des propositions de l'IA après vérification ;
- le taux de corrections humaines des propositions et les erreurs détectées ;
- la capacité à retrouver rapidement la preuve originale d'une décision.

Le succès n'est pas la quantité de texte générée ni le nombre de justifications affichées. C'est la réduction du temps de lecture et de décision, sans perte de fiabilité pédagogique.

## Ajouter des copies et les restituer

Dans « Suivi des copies », un PDF multipage reste une copie. Pour un devoir scanné en plusieurs photos, choisissez « Plusieurs fichiers pour une copie » et vérifiez l’ordre des fichiers à l’aide des flèches. « Ajouter sans corriger » n’envoie rien au modèle et garde les copies en attente, même après rechargement. Ouvrez l’aperçu pour vérifier ou pivoter les pages, puis cliquez sur « Démarrer les corrections ». « Ajouter et corriger » démarre directement l’analyse et nécessite un modèle utilisable.

Pendant la relecture, seuls les repères numérotés restent sur la copie. Le texte des annotations se lit à côté de la page, ou sous la page si la fenêtre est étroite. Le numéro conserve le lien avec l’emplacement annoté. Le bouton « Générer » reprend le réglage de raisonnement de la correction (biologie ou schémas scientifiques), sans modifier la note ni le serveur utilisé.

Après validation, « Télécharger la copie corrigée » est accessible même si l’éditeur d’annotations est désactivé. Le PDF inclut la note validée, les pages ainsi que l’appréciation et les annotations présentes, y compris les suggestions IA. Pour garder une annotation à l’écran sans l’imprimer, choisissez « Exclure du PDF » dans sa liste. « Inclure dans le PDF » annule ce choix. Les pages annotées sont élargies pour afficher les remarques à droite sans réduire le scan ; les remarques ne sont pas répétées en première page. Une remarque sans repère apparaît dans la marge de la page liée au critère. Sans page connue, elle apparaît en marge de la dernière page comme remarque générale. Un repère n’est jamais inventé. Si la marge est pleine, les remarques continuent sur la page qui suit immédiatement le scan concerné.

## Retrouver les corrections dans le carnet

Le barème, le suivi des copies et la vérification d’une copie ouverte depuis le carnet restent dans le même carnet, y compris au rechargement. Quand des notes existent déjà, « Ajuster le barème » depuis l’intercalaire ouvre le recalcul des notes du carnet sans modifier les corrections archivées. La liste avancée conserve son propre parcours.

À la fin d’une correction lancée depuis le carnet, « Valider et revenir aux notes » ouvre la saisie dans le même carnet, sur la copie validée, même après avoir repris la vérification avec le Laboratoire activé.

Après validation, les points par critère apparaissent dans le carnet du même devoir, y compris pour les corrections antérieures. Dans les résultats, « Copie corrigée » rouvre le document historique et son PDF. Ajuster les maxima dans le carnet recalcule les statistiques et les points envoyés au classeur Excel du professeur, sans modifier la correction archivée. Une nouvelle version de correction reste sur la même ligne ; les points saisis ou effacés dans le carnet restent prioritaires. Si les critères ou leurs maxima d’origine ne correspondent pas au carnet, la copie reste dans « Suivi des copies » et aucun point n’est réaffecté automatiquement.

Dans la saisie des notes, le crayon **Renommer le devoir** à côté du titre modifie
le devoir de travail. Vous pouvez aussi utiliser **Barème → Intitulé du devoir**,
même après la consultation d’une copie corrigée. Le nouveau titre apparaît
dans la liste et la saisie des notes, sans modifier les corrections archivées.

## Recorriger une copie déjà validée

Une validation enregistre une version immuable de la note et du barème, en local. L’action « Recorriger » crée une nouvelle tentative persistée à partir des pages de travail archivées : elle ne supprime ni ne modifie cette version et n'exige pas de réimporter les images. Cette tentative utilise le **barème actuel du devoir** (pas le barème historique affiché en consultation). Elle part sans proposition, transcription ni note réutilisée et suit le même parcours de vérification que toute autre copie. Seule sa validation crée une nouvelle version de correction liée à la précédente. Les versions historiques restent consultables.

Une copie sans images conservées, un barème invalide ou une archive appartenant à un autre devoir ne peuvent pas être recorrigés. Les images sont toujours stockées localement, et seul le fournisseur IA explicitement configuré les analyse. L’action doit être disponible aussi bien depuis le suivi que dans la correction archivée.

## Exigences de tests

Toute modification liée à cette expérience doit couvrir :
- les règles de domaine qui classent les critères sans alerte et les exceptions ;
- l'acceptation par défaut des propositions, la conservation des alertes et l'absence de blocage lors du passage à la copie suivante ;
- les contrats de prompt et les bornes de concision ;
- le contrat UI (détails repliés par défaut, alertes visibles, accès à tous les critères) ;
- le parcours navigateur de revue facultative des exceptions et d'ajout immédiat d'une copie suivante, sans confirmation obligatoire.

Respecter la pyramide : tests unitaires du domaine d'abord, intégration des adaptateurs ensuite, puis un nombre ciblé de tests Playwright pour les parcours réels. Les tests ne doivent pas dépendre d'une formulation complète fragile lorsque le comportement sémantique peut être vérifié autrement.


## Correction individuelle et correction en série

Le parcours enseignant propose deux façons d'alimenter le même moteur de correction :

- **Correction individuelle** : l'enseignant ajoute une copie, suit sa correction et peut immédiatement passer à une autre copie sans attendre de validation ou de fermeture de la précédente.
- **Correction en série** : l'enseignant choisit comment regrouper les fichiers : soit un fichier sélectionné correspond à une copie, soit plusieurs fichiers sélectionnés constituent ensemble les pages d'une seule copie. Dans le second cas, chaque nouvelle sélection ajoute un nouveau groupe (une nouvelle copie). Un PDF multipage reste un seul fichier dont les pages restent groupées. La préparation des groupes est séquentielle pour limiter les pics de mémoire dans le navigateur.

Les deux modes utilisent la même file persistée et le même ordonnanceur. Les copies sont traitées séquentiellement, dans leur ordre d'ajout, sans lancer plusieurs générations en parallèle. Une copie prête à réviser ou nécessitant une intervention humaine ne bloque jamais le traitement des suivantes.

Le suivi doit rendre le traitement explicite : nombre de copies terminées, en cours et en attente ; copie active ; étape de lecture ou d'analyse ; progression des pages et critères ; erreurs et action de reprise. La file est un outil de suivi, pas une étape administrative à valider pour autoriser la suite.

Les fichiers et images restent préparés et conservés localement ; seul le contenu nécessaire à l'inférence est transmis au fournisseur configuré par l'enseignant. Le mode série ne doit jamais changer silencieusement la configuration du fournisseur.

### Contrats de tests du mode série

- En mode « un fichier = une copie », chaque fichier sélectionné produit un job distinct.
- En mode groupé, tous les fichiers d'une même sélection produisent un seul job, avec toutes leurs pages dans l'ordre de sélection.
- Chaque nouvelle sélection en mode groupé crée un nouveau job indépendant.
- Les pages issues d'un même PDF restent dans le job correspondant au fichier sélectionné.
- La préparation des fichiers est séquentielle ; une erreur de préparation ne doit pas créer un job vide.
- Le traitement des jobs reste séquentiel et la revue humaine d'un job terminé ne bloque pas les suivants.


### Choix explicite du parcours enseignant

À l'étape « Ajouter une copie », le professeur choisit explicitement entre deux parcours visuellement distincts :

- **Correction individuelle** : conserve l'écran de préparation d'une seule copie, son aperçu, puis le bouton « Corriger ». Le professeur garde la main sur le passage à la copie suivante.
- **Correction en série** : remplace cet écran par une session dédiée. Le professeur choisit entre un fichier par copie et un groupe de plusieurs fichiers par copie ; chaque nouvelle sélection groupée ajoute un étudiant distinct. Il visualise les compteurs (terminées, en cours, en attente, à vérifier), suit l'état de chaque copie et peut ouvrir une correction prête ou reprendre une copie en erreur.

Le choix est réversible à tout moment. Les deux parcours partagent le barème, les réglages du fournisseur et le moteur séquentiel. La correction individuelle n'affiche pas les commandes de mise en file d'arrière-plan ; celles-ci appartiennent au parcours en série.


### Constitution et suivi des copies en série

- Après chaque ajout, le sélecteur est réinitialisé afin de permettre l'ajout immédiat des pages de la copie suivante.
- La liste des copies affiche le nom, le nombre de pages, le statut et un aperçu miniature de chaque page.
- Une copie qui n'est pas en cours de traitement peut être retirée de la session ; une copie en cours est protégée contre la suppression.
- Le bouton de lancement explicite le nombre de copies en attente et le fait que le traitement est séquentiel.

## Parcours unique d'ajout et revue de décision

Dans le suivi, le professeur ajoute les copies depuis un seul panneau : un fichier par copie, ou toutes les pages d'une copie. La préparation fine d'une copie reste accessible à la demande. Le suivi rappelle en priorité les copies à examiner, en cours et à reprendre ; les pages détaillées sont repliées.

Dans la revue, la copie originale reste visible, la note proposée est distincte des alertes, et un critère sans alerte ne déclenche aucune confirmation. Une seule action d'archivage/passage à la suivante est affichée, sans bouton redondant dans l'en-tête. La proposition de l'IA n'est jamais confondue avec une publication de note. La totalité des justifications, suggestions pédagogiques, schémas et transcriptions demeure consultable sur demande, sans perte de contenu.


## Remettre une copie corrigée en PDF

Depuis la vérification ou la correction archivée, ouvrez **Exporter la copie annotée**
ou **Télécharger la copie corrigée**. Le PDF commence par la correction : note,
appréciation générale facultative, puis barème détaillé avec les points et leurs
justifications. Si le barème est long, le détail se poursuit avant le début de la copie.
En correction générative de biologie, les justifications des sous-notes sont
demandées dans la même réponse que leurs points. L’option **Justifications
détaillées** augmente le niveau de détail. Les anciennes corrections sans raison
individuelle peuvent afficher l’élément relevé, identifié comme tel, sans nouvel
appel. Une note modifiée ne reprend pas une justification de la note initiale.

Le budget de sortie automatique d’un critère de biologie tient compte de ses
sous-critères et des justifications détaillées, même sans Thinking. Si le
serveur indique « completed » mais coupe un JSON illisible au budget demandé,
Companion l’identifie comme une limite de génération et recommence le même
critère une fois avec plus de marge, sans tenter de réparer le fragment.
Un plafond de sortie choisi dans les réglages IA reste prioritaire : s’il est
atteint, l’application le signale sans refaire la requête au même plafond.


Les pages de la copie suivent, avec les remarques dans leurs marges. La synthèse
d'une correction archivée reprend les notes enregistrées pour cette copie, pas
un recalcul ultérieur du carnet.

Lorsqu’une sous-note chiffrée respecte le barème mais que le contrôle textuel ne
retrouve pas de preuve suffisante, le professeur peut confirmer toutes les
propositions et revenir aux notes. La confirmation garde les points et conserve
la trace des preuves incertaines, sans les marquer comme vérifiées. Une sous-note
réellement manquante, hors barème ou dont le total est incohérent bloque encore
la validation.

Dans **Suivi des copies → Consigne du devoir**, la consigne est enregistrée pour le devoir. **Enregistrer et recorriger** reprend les copies importées, y compris les corrections validées, sans demander les fichiers une seconde fois. Une correction déjà enregistrée reste consultable ; valider une nouvelle proposition fait de celle-ci la version courante. Les anciennes versions ne constituent pas des copies supplémentaires à traiter.

Dans le barème verrouillé du carnet, **Ajouter une question** ajoute une ligne sans modifier les identifiants, les notes ou les plafonds existants. Avant validation d’une recorrection, les notes des questions inchangées restent consultables et la nouvelle question n’a pas de note. **Recorriger les copies**, depuis le barème, ouvre le même dialogue que **Consigne du devoir**.
