# Feuille de route

## Phases
Fondations, timeline, compositeur, texte, effets, couleur, son, export, IA locale, bibliothèque, enregistrement, extensions, tests, empaquetage : codées en version 0.1.0. L'état vérifié de chaque fonction est dans [FEATURES.md](FEATURES.md).

## À faire en premier
1. **Lancer Cutz sur de vrais PC Windows** : installation, accélération matérielle, enregistrement d'écran avec son, longs projets. L'installation et le montage passent sur le Windows de GitHub ; la carte graphique, l'enregistrement et les longs projets restent à vérifier.
2. Signature du programme (certificat payant) pour supprimer l'avertissement SmartScreen.
3. Mise à jour automatique : codée ; chaque version se publie depuis GitHub (Actions › build › Run workflow).
4. Mesurer la fluidité en 1080p et 4K sur carte graphique réelle.

## Non réalisé
- **Texte → vidéo et image → vidéo par IA** : les modèles libres demandent une carte graphique de 8 à 24 Go. À la place, « Animer les photos » crée un mouvement de caméra, avec relief si la profondeur est calculée.
- **Synchronisation labiale** : aucun modèle à licence libre et vérifiable retenu.
- **Clonage ou conversion de voix par IA** : seuls des effets sonores existent.
- **Banque de vidéos libres** : non incluse ; importer ses propres fichiers.
- **Séparation en plus de deux pistes** (batterie, basse…) : seulement voix / reste.
- Traduction IA : français ↔ anglais seulement. Voix de synthèse : français et anglais.
- Assistant de script lent sur processeur (voir ARCHITECTURE).
- macOS : jamais construit ni essayé.
