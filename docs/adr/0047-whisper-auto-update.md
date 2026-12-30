# ADR-0047 — Mise à jour ciblée de Whisper.cpp au démarrage

## Métadonnées

- Statut : Proposé
- Date : 2026-12-29
- PR de référence : feat/whisper-auto-update
- ADR associés/remplacés : [ADR-0033](0033-macos-local-services.md)

## Contexte

Le professeur souhaite éviter de mettre à jour manuellement Whisper.cpp sur son Mac mini. Les modèles et certificats existants doivent rester valides.

## Alternatives envisagées

Une mise à jour générale de Homebrew ferait évoluer arbitrairement les autres logiciels. Télécharger un nouveau modèle ou une archive de Compagnon à chaque démarrage n'est pas nécessaire.

## Décision

Compagnon Services propose une mise à jour automatique activée par défaut du moteur Whisper.cpp déjà installé via Homebrew, au lancement du groupe de dictée. Un superviseur Python standard vérifie les métadonnées Homebrew et limite la commande de mise à jour à la formule whisper.cpp. Durées bornées, pas de sudo ni nettoyage automatique ; les dépendances nécessaires peuvent cependant évoluer. Il vérifie la disponibilité locale du binaire avec le modèle existant, en réessayant l'ancien binaire conservé si la nouvelle version ne répond pas. Le dernier chemin fonctionnel et la version rejetée sont enregistrés sous Application Support, validés dans le Cellar Whisper.cpp. Aucune modification du modèle, du jeton, du Caddyfile ni du certificat.

## Conséquences positives

Le professeur voit la version réellement démarrée et les erreurs, sans ouvrir de Terminal ni télécharger un nouveau ZIP pour chaque version de Whisper. Le contrôle automatique est désactivable.

## Compromis et limites

Le démarrage du service Whisper peut prendre plus longtemps pendant la mise à jour. La restauration du binaire précédent est tentée mais ne garantit pas la disponibilité si un nettoyage externe a retiré le binaire ou ses dépendances. Aucun test de qualité de transcription n'est déduit du contrôle de disponibilité. Les installations non Homebrew ne sont pas mises à jour.

## Garde-fous et tests

Tester les commandes ciblées, l'absence de réseau, le désactivé, la validation de chemin, la nouvelle version indisponible et le retour effectif à la version précédente. Tester le superviseur via un vrai serveur HTTP synthétique local, et ces mêmes contrôles sur le fichier intégré à l'archive macOS signée. Le test ne modifie aucun paquet de la machine CI.

## Références

[Manuel Homebrew](https://docs.brew.sh/Manpage) · [Guide Compagnon Services](../../tools/companion-local-mac/README.md)
