# ADR-0032 — Import groupé de copies numérisées sur smartphone

## Métadonnées

- Statut : Proposé
- Date : 2026-12-26
- PR de référence : lot 2
- ADR associés/remplacés : ADR-0031, ADR-0030

## Contexte

Le POC de transfert local a été validé sur iPhone et Mac. Le scanner natif Fichiers produit des PDF multipages mais VisionKit n'est pas exposé dans la PWA. Un étudiant correspond à un PDF enregistré sur le téléphone. La préparation des fichiers peut se faire hors connexion, sans un QR par page ou étudiant.

## Alternatives envisagées

Une application native Swift/VisionKit (non retenue pour le moment), un scanner JavaScript (qualité non validée), l'import local après AirDrop (conservé), un transfert REST par lot sur le relais existant.

## Décision

Étendre le relais avec des sessions de lot distinctes de l'API v1. Le téléphone charge une page HTTPS, sélectionne plusieurs PDF et les envoie successivement par index. Le relais conserve les octets en RAM dans une session bornée. Companion attend la confirmation de fin du lot, reçoit chaque PDF, réutilise le parcours d'import existant et crée une copie par fichier, sans lancer l'IA. Le lot est lié au devoir à l'ouverture du QR ; il ne se reporte jamais implicitement sur un autre devoir. La session est nettoyée après import, interruption, échec ou expiration.

## Conséquences positives

Un QR par devoir, aucun dossier intermédiaire sur le poste, conservation de l'ordre des pages, pas de distribution d'application iOS. Le professeur peut continuer à importer classiquement sans relais.

## Compromis et limites

La numérisation et la compression restent celles de l'application de scan. Le choix « Sur mon iPhone » n'est pas une garantie contre les sauvegardes iCloud ; vérifier la politique de stockage avant toute copie réelle. L'import pilote requiert l'installation du nouveau binaire et la recette sur appareil réel. Si le devoir n'est plus ouvert, retourner au devoir pour finir l'import ; aucun transfert ne change de devoir. Limites initiales : 100 PDF, 20 Mio par PDF, 128 Mio par lot, 15 minutes. Aucune suppression automatique des originaux.

## Garde-fous et tests

Jetons courts et distincts, HTTPS local et origine bornée, contrôle du format, reprise idempotente par index, import sans correction automatique, stockage temporaire et nettoyage. Tests Rust, application et parcours Chromium/WebKit avec PDF fictifs multipages. Le lot 1 reste disponible dans le laboratoire.

## Références

- [Relais local](0031-local-scan-relay.md)
- [Installation et API](../../services/scan-server/README.md)
- [Étapes de correction et file de copies](0030-grading-stages.md)
