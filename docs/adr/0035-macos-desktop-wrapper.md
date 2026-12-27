# ADR-0035 — Le Compagnon dans une enveloppe macOS

## Métadonnées

- Statut : Proposé
- Date : 2026-12-27
- ADR associé : 0034

## Contexte

La recette matérielle du POC a confirmé le PDF iPhone multipage, son intégrité et la restauration IndexedDB après redémarrage. Le POC reste inchangé.

## Alternatives envisagées

Réécriture SwiftUI, bundle React servi sur une nouvelle origine locale (configuration CORS et relais à modifier), enveloppe WebKit sur l'origine HTTPS existante.

## Décision

Le wrapper AppKit charge strictement la page HTTPS GitHub Pages existante, pour préserver le code React, le design system, les URL de service et le CORS actuellement configuré. Le front web reste autonome. Le bridge versionné ne transfère un PDF que pour une demande active de l'écran d'import dans le devoir. Un document multipage correspond à une copie, sans lancer l'IA. Utiliser le parcours existant de sauvegarde/restauration pour transférer les données vers le stockage WebKit distinct.

## Conséquences positives

Une seule publication React, un seul parcours d'import et la Continuité sans relais Rust ni QR dans le wrapper.

## Compromis et limites

Le premier chargement et les mises à jour nécessitent le site HTTPS. L'application n'est pas une copie hors ligne autonome ; la disponibilité hors ligne doit être vérifiée. Les données Safari et WebKit sont séparées, pas de synchronisation automatique. Signature ad hoc. Les services de correction/dictée restent configurés comme aujourd'hui. La migration n'est jamais implicite : sauvegarder la source puis restaurer manuellement, sans effacer Safari.

## Garde-fous et tests

Le bridge limite origine, chemin et frame, requête UUID, taille et nombre de pages, blocs et SHA-256 ; annulation et refus de réponses tardives. Les téléchargements passent par le dialogue de sauvegarde natif. CI : compilation universelle, test de bridge, vraie UI React dans WKWebView de test (origine locale compilée uniquement dans le binaire de recette), PDF fictif multipage ajouté au devoir et restauré après actualisation. Recette réelle : sauvegarde synthétique, import iPhone, export, réglages IA et dictée.

## Références

[ADR-0034](0034-continuity-native-shell-poc.md) et [guide de recette](../../tools/companion-desktop-mac/README.md).
