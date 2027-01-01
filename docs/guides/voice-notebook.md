# Essayer le Carnet vocal de correction

Le pilote est destiné aux **données fictives**. Le professeur lit la copie sur papier et
décide des points. La dictée en facilite la saisie ; elle ne corrige jamais à sa place.

En mode Professeur, la roue dentée du carnet ouvre les **Paramètres généraux**.
Vous y retrouvez les **Réglages IA** ainsi que la version et les mises à jour dans **À propos**.
La cloche du carnet affiche les notifications.

## Corriger un devoir de biologie

Dans **Saisie des notes**, choisissez **Corriger avec l’IA**. Importez un fichier
par étudiant ou regroupez plusieurs pages pour une même copie. Si les questions
figurent sur les copies, choisissez **Questions intégrées à la copie**. Sinon,
choisissez **Sujet fourni séparément** puis **Importer le sujet**. Le PDF ou les
photos du sujet sont communs au lot. Vous pouvez les choisir après les copies.
Vérifiez le modèle
et le serveur dans **Réglages IA** avant le premier envoi de copies. Le mode
Laboratoire reste facultatif.

**Retour à la saisie des notes** permet de continuer au clavier ou à la voix.
**Suivi des copies** rouvre le lot en cours. Examinez les réponses et ajustez les
points avant de valider. La dernière validation ramène à la ligne de l’étudiant.
Les questions reconnues comme des schémas restent à noter dans le carnet.

**Exporter vers Excel** propose un nouveau classeur créé localement, sans IA,
ou le remplissage d’une copie du classeur fourni. Dans le nouveau fichier,
une note absente et le total d’une copie incomplète restent vides. Les copies
encore dans la file et sans ligne au carnet ne figurent pas dans ce fichier.

## Saisir directement les notes

1. Créez un devoir et choisissez **Préparer le barème**, puis **Saisir les notes**.
   Pour reprendre un devoir déjà préparé, le bouton **Saisir les notes**
   est aussi disponible dans **Mes devoirs**.
2. Dans **Copies du devoir**, saisissez le nom puis validez avec **Entrée** ou
   **Ajouter**. Si la dictée est configurée, maintenez **Espace** dès l’ouverture de la
   nouvelle copie pour dicter ses points, puis relâchez pour terminer. Pour l’essai, ajoutez
   Mia et Noah, puis sélectionnez Mia. Pour retirer une copie, ouvrez-la et
   utilisez **Supprimer la copie** à côté de son total. La confirmation indique
   combien de notes seront retirées avec elle.
3. Pour saisir au clavier, entrez des points ; un champ vide ne vaut pas zéro.
4. Pour la voix, configurez le [relais Whisper sur votre Mac mini](../../tools/voice-relay/README.md).
   Dans **Réglages IA → Connexion de dictée**, renseignez l’adresse HTTPS du relais et son jeton.
   Vérifiez l’adresse LM Studio, puis cliquez sur **Détecter les modèles LM Studio**. Le test lit
   son catalogue sans envoyer de dictée ni lancer de génération. Le modèle déjà compatible avec
   ce catalogue reste sélectionné ; un modèle unique est choisi automatiquement. Si plusieurs
   modèles sont proposés sans sélection valide, choisissez-en un dans la liste.
   La configuration principale LM Studio sert de point de départ sans être modifiée.
   Les adresses et le modèle sont conservés dans ce navigateur. Par défaut, les jetons
   restent en mémoire pour la session. Sur un appareil personnel, cliquez sur
   **Mémoriser le jeton Whisper sur cet appareil** pour éviter la ressaisie, ou sur
   **Oublier le jeton Whisper** pour l’effacer. Ce stockage local n’est pas un coffre-fort.
   Les préférences et le jeton mémorisé ne sont ni synchronisés ni inclus dans les sauvegardes.
   Le jeton LM Studio reste en mémoire ; un changement d’adresse retire le jeton correspondant.
5. Cliquez sur le micro, annoncez les points, puis cliquez sur le carré pour terminer.
   Chaque ligne notée possède automatiquement une lettre vocale dans l’ordre du barème
   (A, B, C… Z, AA, AB…). Les titres de parties et les sous-totaux n’en ont pas.
   Dites simplement « A 0, B 2, C 1,165 ». Ni « ligne » ni « point » ne sont nécessaires. « Ligne 2 3 » signifie 3 points pour la deuxième ligne notée (B), pas la question officielle 2.
   Whisper reçoit les lettres des lignes notées présentes dans le carnet, sans intitulés ni noms. Les exemples de notes restent fictifs. Si « G 0,5 point » est transcrit « J’ai 0,5 point », la note n’est pas appliquée au hasard : redictez « ligne G, zéro virgule cinq ». Le contexte améliore les chances de reconnaissance mais ne garantit pas la transcription.
   Les lettres ne changent pas en filtrant les questions ou en changeant de copie.
   Elles sont recalculées si l’ordre ou le contenu du barème est modifié, sans changer l’identité des notes.
   Une lettre inconnue ou une note ambiguë refuse la dictée entière : redictez les lignes concernées. Le LLM comprend aussi « zéro pour les trois premières questions » et applique la note à chacune des trois premières lignes ; une rectification explicite remplace la note précédente. Le LLM est toujours appelé pour une dictée valide. Si une liste courte est entièrement explicite et que le modèle demande inutilement une précision ou se trompe, les paires vérifiées localement sont utilisées. Les formulations libres continuent à dépendre du modèle, sans inventer de notes.
   Les numéros officiels restent utilisables. Les lettres ne figurent pas dans les exports.
   L’onde indique le niveau sonore pendant l’enregistrement.
   Les notes reconnues et validées par le barème sont enregistrées directement.
   Une coche signale les notes saisies par dictée ; un point d’exclamation indique les champs
   à compléter. En cas d’ambiguïté, aucune note du lot n’est modifiée et aucun
   dialogue ne s’ouvre. Si une note est supérieure au barème, le message précise
   la question, les points dictés et le maximum. Saisissez ou corrigez les points
   directement sur la copie.
   Si seule une note dépasse le maximum, les autres notes valides sont
   enregistrées. La note refusée garde sa précédente valeur ou reste vide, avec
   un avertissement à côté de la question.
   **Annuler la dernière dictée** rétablit les notes précédentes tant qu’aucune
   nouvelle saisie ne les a modifiées. Sans micro, saisissez directement les points dans leurs cases.
   Si aucune note ne peut être enregistrée, le carnet affiche le motif en français
   quand il est identifié (copie, question ou points manquants ou ambigus, par
   exemple). Le modèle renvoie un code et Companion l’explique sans afficher
   le raisonnement du modèle. En l’absence de motif précis, le carnet le signale
   sans inventer d’explication. La dictée demande à LM Studio de désactiver le
   raisonnement, sans changer les réglages de correction du devoir.
6. Fermez puis rouvrez le Carnet pour vérifier les notes enregistrées. Les sauvegardes Companion
   incluent les points du Carnet. Supprimer le devoir retire ses données du Carnet sans supprimer
   les corrections assistées déjà archivées. Même le dernier devoir ou un devoir entièrement noté
   peut être supprimé après confirmation. Le carnet reste alors vide, y compris après actualisation.

## Préparer le barème

Sur **Mes devoirs → Créer un devoir**, renseignez le nom et, si vous le souhaitez,
la classe et la date. **Préparer le barème** ouvre la vue simple pour un nouveau
devoir classique. Choisissez **Ajouter une question** pour renseigner un intitulé
et un maximum, ou **Importer un barème depuis un document** si vous en avez déjà un. Le total se met à jour. Sélectionnez
**Saisir les notes**, puis ajoutez une copie et commencez la saisie ou la dictée.

Un import réussi remplace les questions et sous-questions, sans modifier les
informations du devoir. Une erreur ou une annulation conserve le barème précédent.
Sur un barème encore modifiable, **Supprimer toutes les questions** permet aussi
de repartir de zéro, après confirmation. Si des notes ont déjà été saisies,
utilisez **Ajuster le barème** pour recalculer les points sans nouvelle correction.
Pour ajouter une question sans modifier les lignes déjà notées, choisissez **Ajouter une question**
dans le barème verrouillé. La question est ajoutée à la fin et ses notes restent vides.
Avec des copies importées, **Recorriger les copies** ouvre la consigne et permet
de relancer la série avec le barème étendu, sans réimporter les copies.

Avec LM Studio ou une API compatible OpenAI, la structuration du barème
utilise la limite de génération du serveur, sans plafond fixé par Companion.
La lecture des pages et les réglages des autres parcours sont inchangés.
Si le serveur coupe la réponse, l’import le signale sans remplacer le barème
existant par une liste incomplète.
Si le modèle boucle sur les zéros d’une décimale, l’import le signale également
sans appliquer de résultat partiel. Les valeurs telles que 0,75 et 1,5 restent prises en charge.

Un PDF issu d’un tableau peut regrouper plusieurs lignes sous une cellule fusionnée
(question principale, partie ou thème). Vérifiez le regroupement et les maxima après import.
Une colonne distincte de partie ou de thème peut aussi indiquer ce rattachement,
même si son libellé est répété d’une ligne à l’autre ou sur deux pages. Un simple
préfixe commun dans les intitulés ne suffit pas à créer un groupe.
Dans le carnet, attribuez les points à chaque sous-question, par exemple « un point pour
1a, deux points pour 1b ». Le sous-total de la partie se calcule automatiquement :
il n’est pas à saisir et ne compte pas une deuxième fois dans la note du devoir.

**Détails pour la correction IA** montre la description, les sous-critères et
les autres réglages du même barème, sans les modifier en les repliant. Un devoir
existant peut adopter cette présentation via **Afficher le barème simple**.
Après la saisie de notes, le tableau simple est conservé en lecture seule :
passez par **Résultats détaillés → Ajuster le barème** pour recalculer les notes.

## Suivre les résultats du devoir

Sur l’écran de dictée, **Copies du devoir** affiche la note de chaque copie terminée
et l’avancement des copies en cours. Cliquez sur une ligne pour ouvrir la copie.
La **Moyenne du devoir** et sa courbe s’actualisent à l’enregistrement des points.
Ouvrez **Résultats détaillés** pour voir l’écart-type et la répartition des copies
terminées en quatre tranches égales du barème. Par exemple, pour une note sur
20 : 0 à moins de 5, 5 à moins de 10, 10 à moins de 15 et 15 à 20.
La répartition et la réussite par question se lisent côte à côte sur ordinateur et l’une sous l’autre sur téléphone.
Les barres sont vertes à partir de 70 %, orange de 50 à 69 %, rouges en dessous de 50 %. Ces repères visuels ne modifient aucune note.
Ouvrez **Statistiques détaillées** pour consulter la boîte à moustaches sur un écran dédié.
À partir de deux copies terminées, elle présente la médiane,
les quartiles (rangs arrondis à l’entier supérieur) et les notes minimale et
maximale. Elle utilise l’échelle entière du barème et complète l’écart-type,
qui reste affiché en points. **Retour aux résultats** permet de retrouver la recherche en cours.
La saisie manuelle et la dictée acceptent jusqu’à trois décimales (par exemple 1,125). Les totaux et les exports conservent les millièmes. Une quatrième décimale est refusée dans le carnet. Une question sans note ne compte jamais comme zéro. La courbe dans le carnet
conserve les 200 derniers relevés où le nombre
de copies terminées ou la moyenne a changé, après enregistrement des notes. Pour un
carnet existant, le premier relevé reflète l’état actuel sans inventer d’historique.

Dans **Résultats détaillés → Ajuster le barème**, modifiez le maximum d’une
question dans la fenêtre dédiée. Vérifiez le nouveau total, puis cliquez sur **Appliquer et recalculer**. **Annuler** ferme la fenêtre sans modifier les notes. Par exemple, passer de
4 à 8 transforme 2/4 en 4/8 sur chaque copie concernée. Les points sont
calculés sans dérive au fil des ajustements : une note ou un maximum initial au millième conserve trois décimales ; les proportions historiques au centième gardent leur arrondi. Un zéro reste zéro et
une case non notée reste vide. La moyenne et les totaux se mettent à jour.
La courbe du carnet repart avec le nouveau barème ; les anciens relevés restent
consultables dans **Historique des moyennes**. Ce réglage ne transforme ni le barème source ni les notes
des corrections assistées.

Après validation, **Justificatifs du barème** apparaît à côté d’**Ajuster le barème**.
Téléchargez le barème commun (aucune donnée nominative) ou les fiches par copie,
individuellement ou dans un PDF groupé réservé à l’enseignant. Chaque fiche
compare par défaut les points et maximums initiaux au dernier barème validé,
même après plus de cinq changements, en incluant les questions bonus, le plafond
et la note aux deux états. Une copie incomplète n’a pas de note finale ; une copie
notée après le premier ajustement n’a pas de note initiale inventée.
Les cinq derniers ajustements restent consultables individuellement. Lorsque
l’ancien historique était déjà tronqué, ou que la structure des questions a
changé, le PDF indique que seul le premier état comparable conservé est disponible. Une simulation annulée ne crée aucun justificatif. Les notes saisies
après une validation ne sont pas incluses dans son justificatif historique ;
aucun ancien relevé n’est reconstitué si les données n’existaient pas.
Les copies supprimées sont retirées des justificatifs conservés.

## Ce qui circule

L'extrait audio, la langue et un exemple de notation sans données de copies sont
envoyés au relais Whisper configuré, pas à LM Studio. Une liste
de lettres ou de numéros et de points est interprétée par LM Studio ; les formulations explicites reconnues localement servent de contrôle indépendant. LM Studio reçoit la transcription, les
libellés et identifiants des copies et des questions ainsi que les limites du barème. N'utilisez que des serveurs locaux que
vous contrôlez. Il n'y a pas de fournisseur de secours automatique. Une sauvegarde de
Companion contient les notes et les libellés de leurs copies : ne la partagez pas sans les protéger.

## Cas à vérifier sur le poste pilote

- Avec une copie sélectionnée : « 2 points pour la question 1 et 1 point pour la question 2 ».
- « Pour la copie de Lina, finalement je vais mettre deux points pour la question 1 » :
  remplacez uniquement la première note et vérifiez la note dans la copie de Lina.
- « Mia, question 1 : deux points ; question 2 : un point ».
- « Finalement, deux et demi à la deuxième ; je passe à Noah, un point à la première ».
- Une question qui n'existe pas, un score trop élevé et un changement de copie non identifié
  doivent laisser les notes déjà saisies intactes et signaler les champs encore vides.
- Chronométrez la durée entre la fin de la parole et l’enregistrement. Vérifiez le vrai Mac mini
  puis le navigateur utilisé, notamment Safari et les autorisations de réseau local.

Le pilote saisit les points par critère du barème, sans sous-critères ni malus. S'il
détecte un nouveau barème, il ne déplace ni ne recalcule les points automatiquement.
Le remplissage du classeur Excel est disponible depuis les résultats détaillés.

## Diagnostiquer une dictée

Pour enregistrer les prochains échanges, activez **Paramètres généraux → Diagnostic réseau → Enregistrer les requêtes réseau**. Dans **Suivi & diagnostic → Inspecteur réseau**, les appels Whisper, LM Studio
et Excel se trouvent dans le même fil que la correction et les autres requêtes
de l’application. Cherchez **Transcrire avec Whisper**, **Interpréter les notes**
ou **Repérer le tableau de notes** pour retrouver l’opération.

- **Payload** : texte, contexte et paramètres envoyés au modèle. Pour Whisper,
  seules la langue, le contexte de notation, la taille et le format du fichier
  sont affichés, jamais l’audio. Une relance par un ancien relais apparaît à part.
- **Response** : réponse du serveur ou aperçu de l’erreur. **Message** affiche
  le texte de la réponse LM Studio sans l’enveloppe HTTP. Un statut HTTP 200 ne
  garantit pas que Companion a accepté les notes ou le plan Excel.
- Si Companion reconnaît les notes seul, aucune requête **Interpréter les notes** n’apparaît.
- Lorsque la dictée est configurée, ouvrir le barème ou la saisie des notes lance **Préparer le modèle local**.
  Companion envoie uniquement « OK » à LM Studio et demande un seul jeton de réponse.
  Vous pouvez dicter immédiatement. Si la transcription nécessite le modèle, elle attend la fin
  de la préparation (jusqu’à trois minutes) avant le délai habituel de 60 secondes.
  En cas d’échec de la préparation, Companion tente quand même de lire la dictée.
  Après deux minutes, une nouvelle dictée ou une réouverture peut relancer la préparation.
  Aucune requête périodique ne maintient le modèle chargé.
  Le Carnet affiche le résultat de la validation et de l’enregistrement.

Ces échanges peuvent montrer des noms, notes et transcriptions. Ils restent
dans l’onglet courant et ne sont ni sauvegardés ni exportés. Les jetons et
les fichiers sont masqués. Effacez le fil avec **Effacer l’historique**.

## Remplir automatiquement un classeur de notes

Dans **Résultats détaillés → Remplir mon classeur Excel**, chargez votre fichier
`.xlsx` (5 Mo maximum). LM Studio, configuré dans **Réglages IA → Dictée**,
identifie le tableau et les colonnes correspondant au barème dès l'import.
Le professeur n'a pas à choisir les colonnes ou à confirmer les correspondances.
Seuls les en-têtes, le barème et des compteurs de rapprochement sont envoyés
au serveur configuré ; les lignes d'élèves et leurs notes restent dans le navigateur.

- Modèle avec en-têtes mais sans liste d'élèves : Companion ajoute les copies
  notées et remplit les colonnes reconnues. Si LM Studio ne retient aucun tableau,
  Companion peut reprendre les en-têtes d’un modèle unique dont toutes les
  questions sont reconnues sans ambiguïté.
- Feuille entièrement vide : Companion fournit les en-têtes correspondant au
  barème et crée les lignes des copies notées.
- Classeur avec des élèves : Companion remplit les lignes qui correspondent
  de manière unique à un libellé de copie. Les homonymes et les copies sans
  ligne identifiable sont signalés et ne reçoivent pas de note.

Pour réutiliser un classeur déjà rempli, cochez **Mettre à jour les notes déjà
présentes dans la copie**. Les notes numériques qui diffèrent sont remplacées,
les cases vides sont complétées et les notes identiques sont ignorées. Dans une
liste simple à une colonne de nom, les élèves identifiés sans ambiguïté et absents
sont ajoutés après les lignes existantes. Aucun identifiant ni nom/prénom séparé
n’est inventé ; les tableaux structurés ou filtrés ne sont pas agrandis.

Téléchargez une copie `-rempli.xlsx` ou `-mis-a-jour.xlsx`. Les formules, cellules
non ciblées, autres feuilles et le fichier source restent intacts. Zéro est exporté ; une
question non notée reste vide ; une copie incomplète ne reçoit pas de total.
Il n'y a pas de conversion implicite du barème. Les feuilles protégées et
masquées sont exclues. Pour un tableau déjà renseigné, une colonne d'identité
reconnue (par exemple **Élève**, **Copie**, **Nom complet**, **Nom** et **Prénom**
ou **Identifiant**) reste nécessaire dans les 40 premières lignes.

## Reprendre un devoir et consulter les résultats

Dans **Mes devoirs**, la dernière session permet de retrouver la copie active. Les filtres et la pagination portent sur les devoirs. Toutes les questions restent disponibles par défilement dans une même copie.

Utilisez **Activer la dictée** si le micro n’est pas encore configuré. Sélectionnez une copie dans la liste ou cliquez sur une zone vide du carnet, puis maintenez **Espace** pour parler. Relâchez pour terminer ou utilisez **Échap** pour annuler. Le bouton du micro reste disponible.

Dans **Résultats détaillés**, la moyenne, la médiane et la réussite par question portent sur les copies terminées. La réussite mesure la part moyenne des points obtenus. Un tiret indique une valeur absente ou un pourcentage impossible à calculer. Cliquez sur un élève pour rouvrir sa copie. **Exporter vers Excel** mène au remplissage d’un classeur existant.

## Préparer une classe

En mode Professeur, dépliez **Créer un devoir** sur l’accueil. Les numéros du barème sont modifiables (par exemple 1.1 et 1.2) et doivent être uniques. Les en-têtes Excel utilisent ces numéros ; la dictée accepte aussi les lettres vocales affichées dans la saisie des notes. Dans **Ajouter des élèves**, collez une colonne de noms, un par ligne. Deux homonymes doivent être distingués. Pour corriger le nom d’un étudiant, sélectionnez sa copie et utilisez le crayon **Modifier le nom de l’étudiant** à côté de la note. Les points restent attachés à la même copie. Le carnet garde les notes des élèves déjà saisis quand la liste est réordonnée. Pour supprimer une copie notée, utilisez la confirmation individuelle dans le carnet.

## Lire la progression dans Mes devoirs

Dans le parcours professeur sans Laboratoire, la date est celle du devoir. Un tiret indique une date non renseignée.

| Filtre | Quand le devoir apparaît |
| --- | --- |
| Barème à préparer | Le barème ne permet pas encore la saisie des notes. |
| Notes à saisir | Le barème est prêt et aucun point n’a été saisi, même si les noms sont déjà renseignés. |
| Saisie en cours | Au moins un point a été renseigné et il reste des questions sans note. |
| Notes complètes | Toutes les questions de chaque copie enregistrée ont une note, avec au moins une copie. |

Un zéro compte comme une note. Le compteur indique les copies entièrement notées parmi les copies enregistrées. Ajouter une copie vierge après la saisie remet le devoir dans **Saisie en cours**. Le remplissage d’un classeur Excel ne change jamais cette progression.

### Simuler un barème

Dans les résultats, « Ajuster le barème » compare les copies terminées sur 20, même si le total change. Déplier les baisses pour repérer les passages sous 10. Réinitialiser restaure les valeurs à l’ouverture. Seul « Appliquer et recalculer » modifie le carnet, y compris les points déjà saisis des copies partielles.

### Analyser une question

Dans « Analyse par question », la colonne « Classe entière » regroupe les copies terminées. La colonne « Meilleures copies » regroupe les 25 % des copies les mieux notées sur les autres questions, ex æquo inclus. « Comment lire ce tableau ? » explique les pourcentages et, si une question est surlignée, les seuils utilisés. Il faut quatre copies complètes et un groupe distinct. Dès huit copies, les taux arrondis ≤ 40 % pour la classe et ≤ 50 % pour ce groupe signalent une question à examiner. Ces seuils sont des repères pédagogiques proposés, sans diagnostic automatique de la cause.

Les simulations répartissent les points libérés au prorata des autres maxima positifs, au centième près (au millième si le barème en contient). « Simuler sans cette question » met son maximum à zéro en conservant le total initial. Les notes déjà saisies gardent leur proportion d’origine pour un éventuel rétablissement du maximum.

### Rechercher une moyenne sur 20

Dans « Ajuster le barème », ouvrir « Objectif de moyenne ». La recherche repart du barème enregistré. Les contraintes portent sur les copies terminées et les notes ramenées sur 20. Désactiver la conservation du total autorise aussi un changement du maximum global. Le classement strict préserve les ex æquo.

Le calcul local explore un ou deux transferts par scénario, sans neutraliser de question. Il propose au plus trois améliorations en privilégiant la proximité de la cible, puis le nombre de baisses, le nombre de questions touchées et l’amplitude des modifications. Une absence de résultat ne prouve pas qu’aucune solution mathématique n’existe. « Prévisualiser les impacts » remplace les valeurs du brouillon manuel avant validation.

Les scénarios apparaissent automatiquement à l’ouverture et après chaque modification. Les boutons − et + changent la moyenne souhaitée de 0,25 sur 20. La cible initiale proposée est 11 sur 20 ou, si la moyenne atteint déjà 11, un demi-point de plus que la moyenne actuelle dans la limite de 20.

« Garder le devoir sur 21 points », par exemple, redistribue les points entre questions. Le choix « Ajuster les questions par tranches de » règle la taille de chaque changement du barème. Par quarts de point, une question sur 5 peut passer à 5,25 ou 5,50. La variation de la moyenne dépend des notes obtenues à chaque question.

## Dicter le barème

Dans **Préparer le barème**, le curseur est déjà dans le premier intitulé. Vous pouvez écrire, importer un document ou utiliser la connexion de dictée des notes.

- Sur un barème vierge, maintenez **Espace**, parlez puis relâchez. Pendant la saisie d’un intitulé, la touche conserve son rôle habituel. Sur écran tactile ou en cours de saisie, utilisez **Dicter le barème** puis **Terminer la dictée**.
- Dites par exemple « Mon barème comporte trois questions. Question 1, mitose, deux points. Question 2, méiose, quatre points. » Puis « Question 3, schéma, quatre virgule cinq points ». Chaque enregistrement dure au maximum 25 secondes.
- Pour corriger une valeur, dites « Finalement, la question 2 vaut trois points ». Pour ajouter une question, dites « Ajoute une question sur la fécondation à deux points ». Précisez l’unité « points ». Les intitulés et maxima manquants restent à compléter avant la saisie des notes.
- **Échap** ou **Arrêter** interrompt la dictée. **Annuler la dernière dictée** restaure le barème précédent jusqu’à la prochaine modification ou sortie de l’écran. Vérifiez le résultat, notamment les numéros et les décimales.
- Le modèle reçoit la transcription et les numéros, intitulés et points du barème courant. Les copies et leurs notes restent hors de cette demande. Dès que des notes ont été saisies, utilisez l’ajustement du barème dans les résultats détaillés.

## Mon carnet de notes

En mode professeur, choisir l’année universitaire (septembre à août), le niveau puis la classe ou le groupe. Les intercalaires séparent contrôle continu, TP et examen final. Les dossiers sans date restent dans « Sans date ». « À classer » conserve les anciennes évaluations sans type. Pour changer la catégorie d’un devoir, ouvrez son détail puis cliquez sur le crayon à côté de « Type d’évaluation ». La liste des corrections ne contient pas de sélecteur. En revenant au carnet, vous retrouvez le devoir dans sa nouvelle rubrique.

« Nouvelle correction » reprend la rubrique sélectionnée. Saisir l’intitulé et vérifier la date, le niveau et le groupe, puis préparer le barème. Dans « Corrections », ouvrir la saisie ou les statistiques de l’évaluation. La barre d’espace commande la dictée dans la copie, hors des champs de saisie, une fois le microphone configuré. Le tableau affiche jusqu’à cinq évaluations à la fois, avec leur propre barème. Un zéro est une note, un tiret indique une copie incomplète et « N/A » indique une copie absente de la liste.

Les listes d’étudiants sont locales à chaque correction. Utiliser le même libellé distinct pour chaque étudiant dans les différentes évaluations du groupe. Les libellés différents restent séparés. En cas d’homonymie, ajouter un identifiant distinctif. Les données restent dans le stockage local existant.

Si le Laboratoire est activé, ouvrir « Mon carnet de notes » depuis « Mes devoirs ». Le bouton « Retour à la liste avancée » redonne accès au suivi des corrections automatiques.

## Passer une question en bonus

Dans **Statistiques détaillées → Analyse par question**, choisissez **Passer en bonus**.
Depuis **Ajuster le barème**, ouvrez **Questions bonus** pour choisir la question,
modifier le plafond ou retirer le dernier bonus.

Chaque étudiant garde ses points, y compris les points partiels. Pour une question
sur 2 dans un devoir sur 20, le carnet propose de répartir 2 points entre les
deux autres questions les mieux réussies en proportion sur les copies terminées.
En cas d’égalité, l’ordre du barème départage les questions. Sans copie terminée,
le partage est égal entre toutes les autres questions actives. Les ajouts sont
modifiables jusqu’au millième et leur somme doit correspondre au maximum redistribué.

Contrôlez les notes et la répartition avant de valider. Par défaut le carnet
plafonne les notes à 20. Décochez cette option pour autoriser 22/20.
Répétez la procédure pour cumuler les bonus. Le retrait rétablit les pondérations
précédant le dernier bonus et annule les changements de poids intervenus depuis.
La recherche de moyenne conserve les bonus et le total hors bonus.
Le PDF depuis le carnet distingue la note ajustée et la correction initiale pour
les copies complètes. Les corrections archivées restent intactes.

## Vérifier si une proposition est optimale

Dans **Ajuster le barème**, choisissez **Objectif de moyenne** ou **Questions bonus**.
La proposition rapide reste disponible par défaut. Pour vérifier si une meilleure
solution existe, cliquez sur **Rechercher une meilleure solution**. Le calcul se
déroule sur votre appareil, sur les copies terminées. Il peut durer plusieurs
minutes, voire beaucoup plus sur un grand devoir ou avec un total variable.

- **Moyenne**. Companion cherche la moyenne la plus proche de la cible sur 20,
  avant arrondi de la moyenne affichée. Les notes de chaque question sont arrondies
  selon la précision de la proportion initiale, jusqu’au millième comme dans le carnet. Les poids positifs évoluent par multiples du
  pas choisi en restant strictement positifs, jusqu’à 10 000 points par question.
  Les questions à zéro et les bonus sont fixes. À écart égal, Companion minimise
  successivement le nombre de baisses, le nombre de questions modifiées, la somme
  des changements de poids en valeur absolue et le plus grand gain individuel.
- **Bonus**. Companion répartit le maximum de la question au centième (ou au millième selon le maximum ou les ajouts saisis) entre les
  autres questions actives, de manière à maximiser la moyenne après application
  du plafond choisi. Tous les points peuvent aller à une seule question.
  La répartition saisie sert de point de départ. Le professeur peut la modifier
  après le calcul, ce qui retire la mention d’optimalité.

**Arrêter et conserver la proposition** garde le dernier résultat reçu, sans
garantie d’optimalité. **Solution optimale démontrée** signifie que le calcul
a exclu toute meilleure solution selon les règles ci-dessus. Une cible exacte
peut être inaccessible, même si la moyenne affichée paraît identique au centième.
La pertinence pédagogique du barème reste à vérifier avant de l’appliquer.

### Bonus individuel du professeur

Dans **Barème → Ajouter un bonus individuel**, indiquez le nombre maximal de points
(ex. 1), même si les copies sont déjà notées. Le champ facultatif **Bonus professeur**
apparaît dans la saisie des notes, à zéro par défaut pour chaque copie, existante ou
nouvelle. Seuls les élèves concernés nécessitent une saisie. Les notes des questions,
le total de référence, les lettres de dictée et le barème de correction IA ne changent pas.
Le bonus individuel est plafonné au nombre de points restant avant le maximum du devoir :
une copie à 19,5/20 avec 1 point de bonus devient 20/20. Les éventuels points de question
bonus déjà autorisés au-delà du maximum restent acquis, sans cumul supplémentaire du
bonus individuel au-delà de celui-ci.

Dans les résultats et le fichier Excel, une colonne distincte rend les bonus visibles ;
les notes finales et statistiques incluent les bonus attribués. Une copie incomplète
reste incomplète. Le PDF de la copie corrigée indique le bonus et la note du carnet ;
les justificatifs de modification du barème conservent les bonus tels qu'enregistrés
lors de chaque validation, sans réécrire les anciennes preuves.
Pour réduire le maximum, ramenez d'abord les bonus concernés sous ce maximum.
Le retrait de l'option demande confirmation et efface les seuls bonus individuels.
