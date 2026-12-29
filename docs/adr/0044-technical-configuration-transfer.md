# ADR-0044 — Configuration technique portable

## Métadonnées

- Statut : Proposé
- Date : 2026-12-29
- ADR associés : 0035, 0029

## Contexte

Le navigateur et le wrapper macOS n'utilisent pas le même stockage. Un professeur qui change d'installation veut retrouver ses connexions IA, options, modèles et Whisper sans déplacer les copies. Le fichier de sauvegarde intégrale n'est pas adapté à ce besoin et exclut volontairement les préférences vocales propres à l'appareil.

## Alternatives envisagées

Sauvegarde intégrale ou synchronisation distante ; fichier JSON dédié, créé et lu exclusivement sur l'appareil.

## Décision

Le shell expose un port de transfert de configuration à part. Le format versionné `compagnon-configuration` contient uniquement la configuration de correction (connexions, modèles, transcription et méthodes personnelles), la configuration et les profils IA du laboratoire, les préférences de dictée mémorisées et l'adresse du relais QR si connue. Les profils existants de laboratoire sont fusionnés par identifiant. Les méthodes publiées/validations et historiques restent des données distinctes. Les secrets mémorisés sont omis par défaut et uniquement inclus si l'utilisateur le choisit explicitement. Les jetons QR de session et les secrets non mémorisés ne sont jamais exportés.

## Conséquences positives

Un petit fichier transférable entre navigateur, PWA et application macOS sans déplacer les devoirs ni l'IndexedDB ; aucune transmission réseau ajoutée.

## Compromis et limites

L'import remplace les réglages techniques présents, après prévisualisation et confirmation suivie d'un rechargement. Les certificats restent dans le trousseau/les réglages système : aucun certificat ou clé privée n'est exporté. Un JSON avec jetons est lisible en clair et doit rester privé. Les options de correction personnelles sont portables ; les méthodes publiées issues des campagnes ne sont pas incluses. Une adresse QR doit avoir été utilisée avec succès depuis la version mémorisant cette adresse.

## Garde-fous et tests

Format et version vérifiés, taille maximale 2 Mio, projection de champs techniques connus, URL HTTP(S) sans identifiants intégrés ni query/fragment, contraintes HTTPS du relais, jetons existants conservés uniquement pour la même adresse et le même fournisseur si applicables. Aucune lecture des copies, aucune écriture IndexedDB ou modification du carnet. Retour aux valeurs précédentes en cas d'échec de persistance dans la mesure permise par le navigateur. Tests unitaires de round-trip, omission/opt-in secrets, rejet, conservation du carnet, rollback et parcours navigateur sur deux contextes isolés.

## Références

- [Guide de transfert de configuration](../guides/configuration-transfer.md)
- [ADR-0035](0035-macos-desktop-wrapper.md)
