# ADR-0034 — Prototype Continuité et enveloppe macOS

## Métadonnées

- Statut : Proposé
- Date : 2026-12-27
- ADR associés : 0004, 0031, 0032, 0033

## Contexte

La numérisation iPhone via QR et PDF fonctionne. Apple propose Continuité pour scanner directement depuis une application AppKit à proximité, sans opération manuelle dans Fichiers.

## Alternatives envisagées

Réécriture de toute l'interface et du métier en SwiftUI (risque important, perte de la PWA Windows) ; application iOS spécifique VisionKit (installation et signature plus complexes) ; enveloppe native macOS conservant React et un adaptateur de capture AppKit.

## Décision

Réaliser un premier POC isolé installé comme application macOS universelle. Le scénario Apple déclenche le menu de Continuité public d'AppKit. Le PDF multipage arrive via le pasteboard, PDFKit mesure les pages, le pont WebKit transmet les octets par blocs et React confirme leur empreinte. Une base IndexedDB de recette vérifie écriture et relecture. Après le premier test de file:// qui n’a pas donné de stockage exploitable, l’application sert son HTML immuable via une origine HTTP stable et strictement boucle locale (127.0.0.1:18764), sans exposer de PDF ni API. Aucune connexion au Compagnon réel ni écriture de son stockage.

## Conséquences positives

Affronter le risque technique du véritable workflow iPhone avant de modifier le front ou les données existantes. Conserver une base React réutilisable en PWA et dans un éventuel wrapper.

## Compromis et limites

Le POC exige des appareils proches sur le même compte Apple, Wi-Fi, Bluetooth et Continuity compatibles. Le navigateur embarqué peut avoir un stockage distinct de Safari et l'origine file:// doit être validée. La signature de l'application est ad hoc. Le menu Apple reste une action native ; l'accès depuis un unique bouton React sera étudié après la recette. Ne pas supposer que le transfert a fonctionné sur un iPhone réel simplement parce que la fixture CI fonctionne.

## Garde-fous et tests

Aucun appel réseau externe de la page, origine boucle locale stricte, messages du bridge explicitement autorisés ; PDF limité à 20 Mio et 20 pages ; empreinte contrôlée, aucune conversion en JPG de la première page ; test d'écriture/lecture local, données fictives uniquement. Tests de blocs et de l'intégrité, compilation et test de transfert du pasteboard natif dans un vrai WKWebView, puis relance indépendante et contrôle de l’intégrité du PDF persisté. Acceptation matérielle à fournir par l'utilisateur.

## Références

[Guide du POC](../../tools/companion-desktop-poc/README.md) et [API publique Apple](https://developer.apple.com/documentation/appkit/supporting-continuity-camera-in-your-mac-app).
