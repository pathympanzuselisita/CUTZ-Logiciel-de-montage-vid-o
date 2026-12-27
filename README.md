<p align="center"><img src="assets/icon/logo.png" width="160" alt="Cutz"></p>

# Cutz

Logiciel de montage vidéo **libre, gratuit et hors ligne** pour ordinateur. Pas de compte, pas d'abonnement, pas de filigrane, pas de publicité. Vos fichiers restent sur votre ordinateur. Interface en français et en anglais.

*Free, open-source, offline desktop video editor. No account, no watermark, no limits. English and French UI.*

## Installer

Les installateurs ne sont pas dans le dépôt : `npm run dist:win` ou `npm run dist:linux` les crée dans `release/`, et GitHub Actions les joint à chaque construction réussie (onglet *Actions*).

- **Windows 10/11 (64 bits)** : lancer `Cutz-0.1.2-win-x64.exe`. Le programme n'est pas signé par un certificat payant : Windows SmartScreen peut afficher un avertissement (« Informations complémentaires » → « Exécuter quand même »).
- **Linux** : `Cutz-0.1.2-linux-x86_64.AppImage`.
- **macOS** : `npm run dist:mac` sur un Mac (jamais essayé).

Conseillé : 8 Go de mémoire, processeur 4 cœurs, carte graphique avec WebGL 2.

## Ce que Cutz contacte sur Internet

Rien par défaut. Deux actions seulement déclenchent un téléchargement, à votre demande : installer un modèle d'IA (Hugging Face, Google) et ajouter un emoji (Twemoji via jsDelivr). Ensuite tout fonctionne sans connexion.

## Développer

```bash
npm install
node scripts/fetch-ffmpeg.mjs
npm start
```

`npm run dist:win` crée l'installateur. Voir [ARCHITECTURE](ARCHITECTURE.md), [FEATURES](FEATURES.md) (état réel de chaque fonction), [ROADMAP](ROADMAP.md), [TESTING](TESTING.md), [LICENSES](LICENSES.md), [extensions](docs/PLUGINS.md).

Licence : GPL-3.0-or-later. Cutz est un projet indépendant, sans lien avec CapCut ni ByteDance ; il n'en reprend ni code, ni ressources.
