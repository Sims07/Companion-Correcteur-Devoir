# ADR-0043 — POC de dictée audio Apple sans collage entrant

## Métadonnées

- Statut : Proposé
- Date : 2026-12-29
- PR de référence : feat/apple-audio-shortcut-poc
- ADR associé : [ADR-0042](0042-apple-intelligence-notes-poc.md)

## Contexte

Le parcours texte de l'ADR-0042 a été validé sur iPhone par le responsable
produit, y compris le bouton de récupération du JSON. Les autorisations de
collage à l'aller et au retour sont néanmoins jugées laborieuses. Un
raccourci indépendant a aussi réellement enregistré et transcrit une dictée
avec iOS, puis interprété les notes via Apple Intelligence Cloud :
`{"Q1":1.5,"Q2":2.5}`. Les deux démonstrations sont distinctes ; le parcours
audio complet depuis la PWA reste à tester.

## Alternatives envisagées

Conserver le clavier et le presse-papiers à l'aller, utiliser un serveur
de relais, ou une application native supplémentaire. Un retour x-callback-url
avec les notes dans result serait contraire à la confidentialité des URLs.
Un raccourci sans aucune entrée enlèverait les autorisations de collage
mais ne permettrait pas de distinguer de manière fiable deux dictées.

## Décision

Nouveau POC isolé dans Laboratoire, sans modifier le raccourci texte.
Le bouton ouvre Compagnon Notes Audio via un schéma Shortcuts documenté
(input=text), avec uniquement une marque aléatoire non sensible de 128 bits.
Aucun texte dicté, score, barème ou identifiant d'élève/devoir dans l'URL.
Le raccourci vérifie la marque, enregistre et transcrit l'audio, transmet
le texte avec un prompt fixe fictif au modèle choisi, puis copie un texte
à deux parties : la marque d'entrée inchangée sur la première ligne,
puis le JSON brut du modèle. La marque ne transite pas par le modèle.
Notification générique, retour PWA volontaire et lecture du presse-papiers
sur geste utilisateur uniquement. Le modèle Cloud traite des données en
ligne ; le mode local n'est pas encore validé.

Le navigateur vérifie la marque exacte, la durée de validité (10 minutes),
et réutilise le validateur strict de l'ADR-0042. Une annulation invalide
la marque et un nouveau lancement en génère une autre. Seule la session
temporaire (marque, index du cas fictif, horodatage) est conservée dans
sessionStorage pour supporter une navigation ou recharge de la même PWA.
Ni contenu, ni réponse, ni note n'est persisté ou appliqué.

## Conséquences positives

Pas de clavier ni de presse-papiers à l'aller, pas de nouveau téléchargement
de modèle dans Safari et pas de relais ou clé API. La réponse ne peut pas
être confondue par erreur avec celle d'un précédent lancement annulé.

## Compromis et limites

L'utilisateur configure une copie du raccourci une fois. Le prompt fictif
fixe affiché dans l'application est une exception strictement expérimentale :
un vrai barème dynamique et les instructions de production restent gérés
par Compagnon, et nécessiteraient un contrat de transport distinct. iOS peut
encore demander une ouverture ou une autorisation de collage au retour ;
une PWA ouverte dans un autre contexte Safari peut ne pas partager sa session.
La durée affichée mesure seulement le parcours complet, pas l'inférence.
Annulation côté PWA ne stoppe pas une action déjà lancée dans Raccourcis.

## Garde-fous et tests

Tester les marqueurs aléatoires, l'absence de notes et de prompt dans l'URL,
les réponses périmées, la recharge, l'annulation durant une lecture, les
décimales, zéro et les bornes. Le navigateur simule le presse-papiers mais
ne simule pas la qualité du modèle. Tester sur iPhone le déclenchement audio,
la notification, la récupération après retour, deux runs de suite, annulation
et le cas hors barème avec des notes fictives exclusivement.

## Références

- [Exécution d'un raccourci via URL](https://support.apple.com/en-kg/guide/shortcuts/apd624386f42/ios)
- [Appel x-callback-url](https://support.apple.com/en-asia/guide/shortcuts/apdcd7f20a6f/ios)
- [Apple Intelligence dans Raccourcis](https://support.apple.com/guide/shortcuts/use-apple-intelligence-in-shortcuts-tpg3vrvwmclv/ios)
- [Permissions presse-papiers WebKit](https://webkit.org/blog/10855/async-clipboard-api/)
