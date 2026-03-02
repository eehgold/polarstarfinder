# Telescope Pointer

Mini site web mobile pour lire les capteurs d’orientation du téléphone, faire une calibration simple et guider le tube vers la Polaire depuis un Mac sur le réseau local.

La guidance ne repose plus sur l’approximation `altitude = latitude / azimut = nord`. L’app calcule désormais la position horizontale de Polaris automatiquement à partir :

- des coordonnées équatoriales de Polaris embarquées dans l’app
- de l’heure courante
- de la latitude/longitude du téléphone, récupérées via la géolocalisation si possible

## Fichiers

- `index.html`: interface mobile plein écran.
- `style.css`: styles mobile-first, gros boutons et compas SVG.
- `app.js`: permissions capteurs, filtrage, calibration et guidance.
- `server.py`: serveur HTTPS local bindé sur `0.0.0.0`.

## Préparer les certificats HTTPS

Le serveur est maintenant prévu pour tourner en HTTPS, ce qui est nécessaire en pratique pour iPhone / Safari et préférable sur Android.

### Option recommandée: `mkcert`

1. Installez `mkcert` sur le Mac.
2. Initialisez l’autorité locale :

```bash
mkcert -install
```

3. Trouvez l’IP locale du Mac.
4. Générez un certificat incluant `localhost`, `127.0.0.1` et votre IP LAN :

```bash
cd telescope-pointer
mkdir -p certs
mkcert -cert-file certs/lan-cert.pem -key-file certs/lan-key.pem localhost 127.0.0.1 IP_DU_MAC
```

Exemple :

```bash
mkcert -cert-file certs/lan-cert.pem -key-file certs/lan-key.pem localhost 127.0.0.1 192.168.1.24
```

### Option fallback: certificat auto-signé OpenSSL

Si vous ne voulez pas installer `mkcert`, vous pouvez générer un certificat auto-signé :

```bash
cd telescope-pointer
mkdir -p certs
openssl req -x509 -newkey rsa:2048 -sha256 -nodes -days 365 \
  -keyout certs/lan-key.pem \
  -out certs/lan-cert.pem \
  -subj "/CN=IP_DU_MAC" \
  -addext "subjectAltName=IP:IP_DU_MAC,DNS:localhost,IP:127.0.0.1"
```

Cette option suffit pour un test rapide, mais le téléphone affichera souvent un avertissement de confiance.

## Lancer le serveur local HTTPS

Depuis le dossier du projet :

```bash
cd telescope-pointer
python3 server.py --port 8443
```

Le serveur écoute par défaut sur `0.0.0.0`, donc il est accessible depuis les autres appareils du même Wi-Fi/LAN.
Par défaut, il attend :

- `certs/lan-cert.pem`
- `certs/lan-key.pem`

Vous pouvez aussi fournir des chemins explicites :

```bash
python3 server.py --port 8443 --certfile certs/lan-cert.pem --keyfile certs/lan-key.pem
```

## Trouver l’IP du Mac

Sur macOS, essayez :

```bash
ipconfig getifaddr en0
```

Si `en0` ne correspond pas à l’interface active, testez aussi :

```bash
ipconfig getifaddr en1
```

Sinon, l’IP locale est visible dans Réglages Système > Réseau.

## Ouvrir depuis le téléphone

Une fois le serveur lancé, ouvrez dans le navigateur du téléphone :

```text
https://IP_DU_MAC:8443
```

Exemple :

```text
https://192.168.1.24:8443
```

Le téléphone et le Mac doivent être sur le même réseau local.

## Utilisation

1. Ouvrez la page sur le téléphone.
2. Touchez `Activer capteurs`.
3. Touchez `Ma position` pour remplir automatiquement latitude et longitude, ou laissez les valeurs manuelles.
4. Vérifiez que les capteurs bougent puis suivez l’étape proposée par l’app.
5. Étape 1 : posez le téléphone à plat sur une table et validez. L’app enregistre l’horizontale.
6. Étape 2 : sur cette même table, orientez le téléphone vers le nord et validez. Le nord reste manuel pour éviter les erreurs de boussole près du métal.
7. Étape 3 : fixez le téléphone dans la longueur du tube, mettez le tube horizontal, puis validez. Cette étape apprend le biais mécanique téléphone/tube, surtout utile pour l’altitude.
8. Cherchez Polaris en n’utilisant que les deux vis d’altitude et d’azimut de la monture EQ2.
9. Quand Polaris entre dans le viseur, touchez `Polaris dans le viseur`. Cette étape mémorise une référence de départ pour la suite.

Optionnel : activez `Son guidance`. Les bips deviennent plus rapprochés quand le téléphone pointe plus près de Polaris.

La cible altitude/azimut de Polaris est recalculée en continu selon la position et l’heure.

## Détails techniques

- Les mises à jour sont limitées à environ 5 Hz.
- Un lissage simple par moyenne glissante réduit le bruit.
- La calibration est stockée en `localStorage`.
- `absolute` est affiché seulement si le navigateur le fournit.
- Un avertissement apparaît si le téléphone est en paysage.
- La position horizontale de Polaris est calculée localement depuis ses coordonnées équatoriales J2000 et l’heure sidérale locale.
- La géolocalisation navigateur est utilisée si l’utilisateur l’accepte, sinon les champs manuels restent disponibles.
- Une guidance sonore Web Audio peut être activée manuellement ; sa cadence augmente quand l’erreur angulaire diminue.
- Le flux de calibration est guidé étape par étape.
- La validation des étapes attend automatiquement une mesure stable avant d’enregistrer les offsets.
- L’étape `Nord` est manuelle par choix, car le compas navigateur d’un téléphone fixé sur la monture est trop sensible au métal et aux perturbations locales.
- L’étape 3 suppose que le tube est mis horizontal avant validation afin de corriger le biais mécanique du montage du téléphone, en particulier sur l’altitude.
- La guidance vers Polaris ne démarre qu’après confirmation que le téléphone est fixé sur le tube.
- Quand l’utilisateur confirme `Polaris dans le viseur`, l’app mémorise un offset pratique de départ pour les étapes suivantes.
- Un mode “proche de la cible” simplifie l’écran quand l’erreur devient très faible.
- Les coordonnées, l’état des panneaux, la préférence audio et la préférence Wake Lock sont mémorisés localement.
- La phase finale est pensée pour une monture EQ2 : réglage des vis d’altitude/azimut puis verrouillage.
- Si le téléphone est scotché au tube, l’application part d’un montage “dans la longueur” puis affine sa référence quand Polaris est confirmée dans le viseur.

## HTTP, HTTPS et capteurs

Les capteurs d’orientation peuvent être limités hors contexte sécurisé.

- Le site doit être ouvert en HTTPS pour viser un contexte sécurisé.
- Sur iOS / Safari, l’accès aux capteurs requiert généralement :
  - une interaction utilisateur explicite
  - `DeviceOrientationEvent.requestPermission()`
  - un certificat accepté par l’appareil
- Sur Android / Chrome, HTTPS reste la voie recommandée.

### Confiance du certificat sur le téléphone

- Avec `mkcert`, le Mac fera confiance au certificat, mais votre téléphone devra aussi faire confiance à l’autorité locale si nécessaire.
- Si le téléphone refuse toujours le certificat, il faut soit :
  - installer et faire confiance à l’autorité `mkcert` sur le téléphone
  - utiliser un certificat/chaîne déjà reconnue par l’appareil
- Avec un certificat auto-signé OpenSSL, un avertissement de sécurité est attendu.

## Troubleshooting

### Permission capteurs iOS

- Le bouton `Activer capteurs` doit être pressé manuellement.
- Safari peut refuser les capteurs si la page n’est pas en HTTPS ou si le certificat n’est pas accepté.
- Si la permission a déjà été refusée, vérifiez les réglages Safari puis rechargez la page.
- Si le certificat n’est pas jugé fiable, Safari peut bloquer l’accès avant même la demande de permission.

### Boussole / yaw instable près du métal

- Éloignez le téléphone des montures, moteurs, batteries, trépieds massifs et masses métalliques.
- Le champ magnétique local peut rendre le yaw instable ou faux.
- Le mode `Nord` est manuel, donc recalibrez si l’environnement change.

### Calibration à refaire

- Refaire la calibration si le téléphone est repositionné sur le tube.
- Refaire la calibration après un changement de support, de coque ou d’orientation.
- Refaire la calibration si les offsets affichés deviennent incohérents.

### Position automatique indisponible

- Autorisez l’accès à la localisation dans le navigateur si vous voulez le calcul automatique de la cible Polaris.
- En cas de refus ou de GPS imprécis, saisissez latitude et longitude manuellement.
- La cible Polaris dépend de l’heure et de la longitude, pas uniquement de la latitude.

### Aucun capteur détecté

- Essayez un vrai téléphone plutôt qu’un desktop.
- Essayez Safari récent sur iPhone/iPad ou Chrome récent sur Android.
- Certains navigateurs intégrés dans des apps exposent mal `deviceorientation`.
- Vérifiez aussi que vous êtes bien sur `https://...` et non sur `http://...`.

## Remarques

- `pitch`, `roll` et `yaw` restent des estimations pratiques pour un MVP.
- La Polaire est visée avec un calcul astronomique local plus réaliste, basé sur heure + latitude + longitude.
- Ce guide ne remplace pas un alignement polaire précis pour l’astrophotographie longue pose.
