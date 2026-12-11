# ADR-0018 — Carnet vocal : interpréter les décisions du professeur

## Métadonnées

- Statut : Proposé
- Date : 2026-12-10
- PR de référence : lot pilote Carnet vocal
- ADR associés/remplacés : [ADR-0003](0003-local-first-privacy.md), [ADR-0012](0012-human-grading.md)

## Contexte

Les enseignants continuent de lire et d'annoter les copies sur papier. Le pilote
teste si dicter les points évite une ressaisie. Il ne lance aucune correction
assistée et n'importe ni scan ni annotation de copie.

## Alternatives envisagées

Une application à part dupliquerait les devoirs et barèmes. Un seul modèle
audio→JSON réduit le nombre d'appels mais rend les erreurs de transcription et
d'interprétation difficiles à dissocier. La dictée intégrée au navigateur ou une
transcription cloud imposerait des garanties supplémentaires de confidentialité.

## Décision

Dans **Mes devoirs**, ouvrir le Carnet en parallèle du parcours existant. Réutiliser
l'identité du devoir et ses critères, dont le Carnet prend un instantané. Le
navigateur enregistre un extrait court, un relais HTTPS authentifié sur le Mac mini
demande la transcription à Whisper en boucle locale, puis LM Studio interprète
le texte avec un schéma de commandes. Depuis la décision produit du 11 décembre,
la fin de la dictée déclenche directement la saisie, sans écran de confirmation.
La saisie directe dans les champs suit les mêmes contrôles et conserve les mêmes données. Le retour visuel
distingue les notes enregistrées des champs encore vides ; un lot ambigu ne
provoque ni écriture ni dialogue. Le professeur peut corriger les champs et
annuler la dernière dictée tant que les notes n’ont pas été modifiées depuis.

Le domaine vérifie tout le lot avant une écriture atomique. Une copie ou une
question incertaine bloque l’ensemble. Un dépassement sur une question identifiée
écarte seulement cette note : les autres notes valides sont enregistrées ensemble.
Un zéro reste distinct d’une absence. Une rectification
remplace une valeur ; aucun score ne s'additionne. Les copies vocales ne sont
ni des propositions du moteur de correction, ni des copies numériques archivées.

Un nouveau devoir classique propose le barème simple : un intitulé et un
maximum par question, avec l’import documentaire existant et accès direct
au Carnet. La vue IA repliable édite le même objet `Rubric` : ni duplication,
ni migration des identifiants, ni effacement des sous-critères ou des contrats.
La disponibilité du Carnet se vérifie sur sa projection (identifiants,
intitulés et maximums), indépendamment des validations propres à la correction
IA. Quand le Carnet contient des notes, l'éditeur simple passe en lecture
seule pour ne pas rendre ces notes incompatibles avec leur barème source.

Le professeur peut ajuster les maximums du Carnet depuis les résultats. Le
barème source reste inchangé pour le devoir et la correction automatique ; le
Carnet conserve son barème effectif et une copie du barème source pour détecter
les modifications externes. La modification et le recalcul des notes sont une
seule écriture. Pour éviter la dérive lors de changements répétés, conserver le
couple (points, maximum) de la dernière attribution et n’arrondir que la note
affichée et enregistrée sur le nouveau barème. Une saisie qui change une note
fixe un nouveau rapport ; un blanc reste non noté, un zéro reste zéro. Les
relevés précédents ne sont pas recalculés sans données par question : ils sont
conservés sous leur barème d’origine et la courbe repart après révision.


## Conséquences positives

Le Carnet ne change ni l'adoption des profils, ni le démarrage de corrections,
ni les campagnes du Laboratoire. Le même contrat de commandes permet de tester
un autre moteur vocal sans modifier les règles de saisie.

## Compromis et limites

Pilote : critères positifs ou nuls au niveau question, roster de copies renseigné
manuellement, pas de réaffectation automatique si le
barème source change et pas d’écriture dans le classeur d’origine. Les points sont stockés avec les
sauvegardes locales existantes ; ni l'audio ni le texte de la dictée ne sont
archivés. Des tests sur le Mac mini cible avec extraits fictifs doivent mesurer
le temps de réponse et les erreurs avant emploi avec des notes réelles.

## Garde-fous et tests

Audio court en mémoire, transport explicite et HTTPS hors boucle locale, jeton
dédié pour Whisper, origines CORS explicites, délais bornés, pas de fallback
cloud. Les adresses et le modèle de dictée sont des préférences locales. Le jeton
Whisper peut être mémorisé explicitement sur un appareil personnel ; il est lié
à l’adresse du relais, distinct des sauvegardes et effaçable. Le jeton LM Studio
de dictée n’est jamais écrit par cet adaptateur. La trace d’une dictée est
facultative, temporaire et distincte de l’historique réseau ; une interprétation
forcée depuis le diagnostic ne peut pas écrire de note. HTTP 200 et JSON valide
ne garantissent pas la fidélité à la parole. Le domaine impose une validation
atomique, refuse les commandes vocales d’effacement et laisse les corrections
manuelles disponibles. Les tests couvrent score nul, rectification, changement
de copie, annulation, refus et absence d’écriture si une réponse arrive trop tard.

## Export vers un classeur existant

Le contexte Correction détermine des correspondances de noms et une liste
d’écritures numériques, sans laisser un modèle choisir les lignes d’élèves.
L’adaptateur XLSX transforme uniquement les cellules vides admissibles de la
feuille choisie et rend une nouvelle archive, en préservant les autres parties
OOXML. Cela évite de reconstruire les styles, formules et feuilles du professeur
avec un moteur de calcul distinct. Le ZIP et l’XML sont bornés et analysés en
mémoire ; les classeurs protégés, signés ou avec macros ne sont pas modifiés.
L’aide LM Studio est explicite et facultative, restreinte aux en-têtes et au
barème. Les suggestions ne déclenchent aucune écriture et ne remplacent pas
les associations existantes. L’utilisateur valide les colonnes et prévisualise
avant le téléchargement. Les tests emploient uniquement des classeurs fictifs.

## Références

- [Installer et raccorder le relais Mac mini](../../tools/voice-relay/README.md)
- [Mode d'emploi du pilote](../guides/voice-notebook.md)
