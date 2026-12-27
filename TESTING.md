# Tests

```bash
npm run typecheck
npm test                                  # unitaires : timeline, animation, son, sous-titres
npm run build && xvfb-run -a node tests/gl/run.mjs        # rendu WebGL
npm run build && xvfb-run -a -s "-screen 0 1440x900x24 +extension RANDR" node tests/e2e/run.mjs
```

Sous Windows, retirer `xvfb-run …`. Les suites `project`, `timeline`, `export`, `colour`, `formats`, `panels`, `tools`, `process`, `record` pilotent la vraie application et peuvent se lancer séparément. Captures dans `test-output/`.

- **Tester l'application empaquetée** : `CUTZ_EXE=release/linux-unpacked/cutz`.
- **IA** : `CUTZ_TEST_MODELS=<dossier de modèles installés> node tests/e2e/run.mjs ai`, avec `AI_PART=voice|picture|extra|image` et, pour les visages, `CUTZ_TEST_FACE=<photo>`.
- `scripts/check-package.mjs` refuse un paquet contenant les programmes d'une autre plateforme.
- `.github/workflows/build.yml` construit l'installateur et installe Cutz sur un vrai Windows, puis lance les suites sur l'application installée.

## Construire l'installateur Windows depuis Linux
Il faut Wine 64 et 32 bits. S'il s'arrête avec `free(): invalid pointer`, lancer la commande dans un environnement réduit (`env -i HOME=… PATH=… npm run dist:win`).

## À essayer à la main sous Windows
1. Installer, ouvrir Cutz, importer une vidéo de téléphone, la lire.
2. Couper, ajouter un titre et une musique, exporter en 1080p, avec puis sans accélération matérielle.
3. Enregistrer l'écran avec le son du PC, puis la webcam.
4. Fermer Cutz brutalement et vérifier la reprise.

## Mesurer la fluidité
`node tests/e2e/perf.mjs` donne les images par seconde et le délai d'un réglage, sans carte graphique (le pire des cas).

## Mise à jour automatique
`node tests/e2e/update.mjs <dossier de la version suivante> <version>` lance la vraie application installée, qui se met à jour depuis un serveur local. GitHub le fait sur Windows à chaque envoi.

## Publier une version
Changer le numéro dans `package.json`, compléter `CHANGELOG.md`, envoyer, puis GitHub › Actions › build › Run workflow. Si tous les tests passent, la version est publiée et les copies installées se mettent à jour.
