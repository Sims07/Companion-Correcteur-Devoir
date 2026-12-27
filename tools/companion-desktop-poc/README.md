# Compagnon · POC Continuité macOS

Prototype séparé du produit : bundle `fr.compagnon.continuity.poc`, interface React embarquée et pont AppKit/WebKit. Le carnet de production, le site GitHub Pages et le relais Scan ne sont pas modifiés. Le PDF ne quitte pas les appareils locaux dans ce prototype ; aucun appel LLM ni API externe n'est effectué. Un hôte HTTP embarqué et limité à 127.0.0.1:18764 sert exclusivement le HTML signé de l'interface, pas les documents. Les métadonnées de Continuité relèvent des mécanismes Apple.

## Recette sur MacBook/iPhone

1. Vérifier la connexion au même compte Apple avec authentification à deux facteurs, Wi-Fi et Bluetooth sur les deux appareils, suffisamment proches et non verrouillés. Utiliser uniquement des feuilles fictives.
2. Télécharger le ZIP construit par la CI, décompresser, déplacer Compagnon Continuite POC.app dans Applications. Autoriser ce programme précis dans Confidentialité et sécurité si Gatekeeper le bloque : signature ad hoc, non notariée.
3. Cliquer **Préparer le scanner iPhone**, puis dans la barre de menus native du Mac **Fichier → Importer depuis l'iPhone → Scanner des documents**. La sélection du périphérique est fournie par macOS. Sur l'iPhone scanner deux pages dans le même lot et toucher Enregistrer.
4. Le Mac doit recevoir un PDF de deux pages, confirmer son empreinte SHA-256 dans React, puis permettre l'aperçu natif de toutes les pages. S'il reçoit un autre format, le diagnostic liste les types de pasteboard ; aucun aplatissement des pages n'est réalisé.
5. Le test IndexedDB tente une écriture et une relecture dans une base de recette isolée. Fermer puis rouvrir l'application pour vérifier la réapparition du document. L’origine WebKit stable http://127.0.0.1:18764 est indépendante du chemin d’installation et du chemin de page unique à chaque lancement. En cas d’indisponibilité, le diagnostic l’indique ; la CI exige toutefois que la copie de synthèse soit conservée et relue après un nouveau processus. Effacer le test ensuite.

## Architecture

AppKit utilise uniquement `NSMenuItem.importFromDeviceIdentifier`, `validRequestor(forSendType:returnType:)` et `NSServicesMenuRequestor.readSelection(from:)`. Le POC met le récepteur au premier plan via un message JavaScript autorisé ; le menu natif déclenche Continuité. Il ne prétend pas pouvoir ouvrir arbitrairement le scanner d'iOS via une API privée.

Le document PDF original est validé avec PDFKit (limite 20 pages/20 Mio), envoyé à la page locale par chunks ≤ 256 Kio via les arguments de `WKWebView.callAsyncJavaScript`, contrôlé par SHA-256 et transformé en Blob. Le front React s'appuie sur les styles partagés et une base IndexedDB de recette. Le serveur n’écoute que sur l’interface et l’adresse boucle locale, accepte seulement GET de la page embarquée avec Host exact et un chemin aléatoire, ne sert ni documents ni API. Un conflit de port empêche le chargement plutôt que de se connecter à un service inconnu. Navigation et messages du bridge limités à l’URL exacte, politique CSP interdisant les connexions réseau de la page, aucun bridge privilégié.

La CI compile React et Swift pour les deux architectures Mac et teste la réception d'un PDF fictif de deux pages via le même récepteur pasteboard et un vrai WKWebView. La CI ferme ensuite le premier processus, relance l’application signée avec la même origine et un chemin différent, relit la copie et contrôle le SHA-256. Cela ne teste ni la présence de l'iPhone, ni l'interface de scanner d'iOS, ni le transport Apple réel. La recette matérielle reste nécessaire.

## Suite

Si Continuité et transfert PDF sont validés sur le MacBook, introduire un port de capture native dans le Compagnon existant, un adaptateur Swift/React et une distribution WebView isolée ; garder l'adaptateur QR/Rust pour le web. Tester au préalable la reprise de données via export/import et les performances réelles. Ne pas faire migrer les données de Safari sans validation.
