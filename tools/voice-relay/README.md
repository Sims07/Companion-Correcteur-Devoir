# Relais de dictée Whisper sur le Mac mini

Companion enregistre un extrait court. Au clic **Terminer et appliquer**, le navigateur
envoie le formulaire audio au relais HTTPS. Le relais convertit l’extrait **en mémoire**
en WAV mono 16 kHz, appelle Whisper en français sur le Mac et rend `{"text":"…"}`.
Companion envoie ensuite le texte à LM Studio avec le contexte du barème. Le relais
n’a pas accès à LM Studio, aux copies, au stockage du carnet ni à Excel.

Le relais transmet un court exemple de dictée de notation dans le champ `prompt`
de Whisper.cpp. Il aide à transcrire « point » et « points » comme des mots,
pas comme des signes de ponctuation. Ce contexte ne contient ni nom de copie,
ni note réelle, et ne modifie pas le texte de sortie. Un extrait totalement
silencieux est refusé avant la transcription. Le contexte ne garantit pas
la reconnaissance des nombres : pour une dictée fictive, comparer le texte brut
dans **Suivi & diagnostic → Inspecteur réseau** et contrôler les points et les
numéros de question. Pour activer cette évolution sur un Mac déjà configuré,
mettre à jour `relay.py` et relancer le lanceur existant ; ni le modèle, ni le
jeton, ni les réglages de Companion ne doivent être remplacés.

## Installation sur le Mac mini

Il faut Python 3.10+ avec sa bibliothèque standard (aucun paquet pip), FFmpeg et
[Whisper.cpp](https://formulae.brew.sh/formula/whisper.cpp). Dans Terminal :

```bash
brew install ffmpeg whisper.cpp
mkdir -p "$HOME/Library/Application Support/Companion-Voice"
curl --fail --location --output "$HOME/Library/Application Support/Companion-Voice/ggml-small.bin" \
  https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin
```

Dans un premier Terminal, charger le modèle **multilingue** (pas `small.en`) :

```bash
whisper-server --host 127.0.0.1 --port 8081 --language fr --no-timestamps \
  --model "$HOME/Library/Application Support/Companion-Voice/ggml-small.bin"
```

Ne pas ajouter `--convert` (écriture de fichiers temporaires par Whisper), ni d’options
d’affichage des transcriptions. N’exposer ni ce serveur ni son port sur le réseau.

Dans un deuxième Terminal, depuis un clone du dépôt, saisir l’origine **exacte** de
la PWA (schéma et hôte, sans le chemin du site ni barre oblique finale) et créer un
jeton **distinct de celui de LM Studio** :

```bash
export COMPANION_VOICE_ORIGIN='https://sims07.github.io'
export COMPANION_VOICE_TOKEN="$(openssl rand -hex 32)"
printf 'Jeton à reporter dans Companion : %s\n' "$COMPANION_VOICE_TOKEN"
python3 tools/voice-relay/relay.py
```

Garder ce jeton privé, hors du dépôt et des journaux, et les deux processus en cours.
Si le port est occupé, `COMPANION_VOICE_PORT` ou `COMPANION_WHISPER_PORT` permettent de
l’adapter (par défaut : **8091** et **8081**). Reporter alors le même changement dans
Caddy ou dans la commande de Whisper, respectivement.

## Raccorder le HTTPS existant

Dans le site Caddy **déjà approuvé par le navigateur**, ajouter ce bloc et conserver
le routage LM Studio actuel pour tous les autres chemins. Le relais reste sur
`127.0.0.1` et le navigateur n’appelle que Caddy :

```caddyfile
@companionVoice path /v1/audio/transcriptions
handle @companionVoice {
    reverse_proxy 127.0.0.1:8091
}
```

Si le Caddyfile utilise un bloc `route`, placer ce `handle` avant le traitement de
secours. Ne pas utiliser `handle_path` ni retirer le chemin. Les intercepteurs
`OPTIONS`, en-têtes CORS ou règles d’authentification destinés à LM Studio ne doivent
pas s’appliquer sur cette route : le relais traite lui-même la prérequête, la liste
d’origine exacte et le jeton. Garder les journaux d’accès pour cette route désactivés
et ne pas désactiver la vérification TLS du navigateur. Valider le fichier
(`caddy validate --config /chemin/vers/Caddyfile`) avant de recharger Caddy. Ce guide
ne modifie ni ne redémarre automatiquement la configuration existante.

Dans **Réglages IA → Connexion de dictée**, renseigner l’URL complète, par exemple
`https://mac-mini.local:8443/v1/audio/transcriptions`, et le jeton du relais. Conserver
la connexion et le modèle texte LM Studio existants. Le certificat doit être en
confiance et le navigateur peut demander une permission d’accès au réseau local,
séparément de la permission microphone.

## Vérifier avant une dictée réelle

Avec le jeton toujours dans l’environnement, utiliser un court enregistrement avec
**des prénoms fictifs** :

```bash
curl --fail-with-body --max-time 60 \
  'https://mac-mini.local:8443/v1/audio/transcriptions' \
  -H "Origin: $COMPANION_VOICE_ORIGIN" \
  -H "Authorization: Bearer $COMPANION_VOICE_TOKEN" \
  -F 'file=@exemple-fictif.wav;type=audio/wav' -F 'language=fr'
```

La réponse attendue contient `text`. Un `401` indique le jeton, un `403` l’origine,
un `413` la taille ou la durée, un `422` un extrait illisible et un `502`/ `504`
l’indisponibilité ou l’attente excessive de la chaîne locale. Une réponse vide ne
doit entraîner aucun changement dans le carnet.

Le relais accepte WebM/Opus, MP4/AAC, OGG et WAV, dans la limite de **30 secondes**
et **4 Mio** pour le formulaire. Une transcription à la fois, sans file d’attente.
Pas de stockage ni de journalisation par le relais de l’audio ou du texte, pas de
bascule cloud. L’audio quitte le navigateur pour le Mac mini : garder le service sur
un réseau approuvé et ne pas le publier sur Internet. Arrêter les deux processus
quand le pilote n’est pas utilisé.

## Tests automatisés

Depuis la racine :

```bash
python3 -m unittest discover -s tests/python -p 'test_voice_relay.py' -v
```

Tests sans données réelles : navigateur/formulaire synthétique, isolation du serveur
Whisper, normalisation bornée, authentification, CORS et erreurs. Ils ne mesurent pas
la reconnaissance du français ni le délai sur le Mac mini réel.
