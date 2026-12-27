# État des fonctions

**Vérifié** : exécuté par un test automatique qui contrôle le résultat. **Codé** : relié à l'interface et ouvert par les tests, mais son résultat n'a pas été mesuré. **Partiel** : ce qui manque est indiqué. **Absent** : non réalisé, et non proposé dans l'interface.

Les tests ont tourné sur Linux, sans carte graphique. L'installateur et les suites (sauf enregistrement et IA) tournent aussi sur un vrai Windows chez GitHub, sans carte graphique non plus.

| Fonction | Statut | Dépendances | Tests | Limites et problèmes connus |
|---|---|---|---|---|
| Projets : créer, ouvrir, renommer, dupliquer, chercher | Vérifié | SQLite | e2e project | |
| Suppression vers la corbeille | Codé | Electron | — | |
| Enregistrement auto, reprise après plantage, fichier endommagé | Vérifié | — | e2e project | |
| Archive avec médias, médias introuvables | Vérifié | — | e2e project | |
| Modèles de montage | Vérifié | — | e2e project | un modèle essayé sur l'ensemble |
| Timeline : déplacer, couper, rogner, ripple, grouper, dupliquer, copier, marqueurs, imbriquer, aimant, annuler | Vérifié | — | unitaires, e2e timeline | |
| Slip, roll, coller les attributs | Codé | — | unitaires (roll) | |
| Multicaméra, synchronisation par le son | Vérifié | — | unitaires, e2e timeline | |
| Aperçu identique à l'export | Vérifié | WebGL 2 | e2e export | écart moyen de 1 à 3 niveaux sur 255 |
| Position, taille, rotation, recadrage, miroir, opacité, fusion | Vérifié | WebGL 2 | GL, e2e panels | |
| Masques, incrustation couleur | Vérifié | WebGL 2 | GL, e2e export | |
| Vitesse, courbes, inversion, image figée | Vérifié | — | unitaires, e2e export | |
| Flou de mouvement, correction d'objectif | Codé | WebGL 2 | — | correction manuelle, sans profils d'objectifs |
| Stabilisation | Vérifié | vid.stab | e2e tools | exécution contrôlée, pas la qualité |
| Débruitage vidéo, ralenti par flux optique, restauration | Vérifié | FFmpeg | e2e process | lent ; un grain très fort demande le niveau élevé |
| Suivi d'objet, de mouvement | Vérifié | — | e2e process, sur une trajectoire connue | corrélation d'image : perd un objet masqué ou très flou |
| Suivi du visage | Vérifié | MediaPipe | e2e ai | un seul visage suivi à la fois |
| Recadrage automatique | Vérifié | MediaPipe pour les visages | e2e tools | testé centré ; le mode visages est codé |
| Images-clés, Bézier, éditeur de courbes, animations | Vérifié | — | unitaires, e2e export | |
| Transitions (35) | Vérifié | WebGL 2 | GL : départ et arrivée exacts | |
| Effets et filtres (79) | Vérifié | WebGL 2 | GL : chacun modifie l'image | |
| Extensions d'effets et de transitions | Vérifié | — | e2e tools | GLSL seulement ; redémarrage nécessaire |
| Couleur : réglages, courbes, TSL, roues, LUT, auto | Vérifié en partie | WebGL 2 | GL | roues, LUT et mode auto : codés |
| Oscilloscopes, vecteurscope, parade, histogramme | Codé | — | ouverts | |
| Mixage, fondus, hauteur, vitesse, limiteur, atténuation sous la voix | Vérifié | — | unitaires | |
| Égaliseur, compresseur, porte, effets de voix | Codé | — | curseurs | |
| Normalisation, silences, battements | Vérifié | — | unitaires, e2e tools | |
| Voix off, webcam, écran | Vérifié | — | e2e record | périphériques simulés ; son du PC : Windows seulement, non essayé |
| Textes, styles, relief, courbure, polices personnelles | Codé | — | e2e export pour le texte simple | relief 3D simulé par couches |
| Sous-titres : import et export SRT, VTT, ASS, correction | Vérifié | — | unitaires, e2e tools | |
| Sous-titres automatiques, mot à mot | Vérifié | Whisper | e2e ai | noms propres souvent faux |
| Traduction | Vérifié | OPUS-MT | e2e ai | français ↔ anglais seulement |
| Texte → voix | Vérifié | Piper | e2e ai | deux voix |
| Débruitage de voix, séparation voix / musique | Vérifié | DeepFilterNet, UVR-MDX | e2e ai | deux pistes seulement |
| Réduction d'écho | Codé | — | hors interface | |
| Suppression d'arrière-plan | Vérifié | MODNet | e2e ai | personnes surtout ; bords imparfaits |
| Effacement d'objet, colorisation, images intermédiaires | Vérifié | LaMa, DDColor, RIFE | e2e ai | artefacts possibles |
| Découpe d'objet | Codé | SlimSAM | hors interface | bords imparfaits |
| Agrandissement, profondeur | Vérifié | Real-ESRGAN, Depth Anything | e2e ai | faible sur les très petites images |
| Montage auto, meilleurs moments, changements de plan | Vérifié | — | e2e tools | choix par image et son, sans comprendre le contenu |
| Longue vidéo → shorts, miniatures | Codé | Whisper | ouverts | |
| Assistant de script | Vérifié | Qwen2.5 0.5B | e2e ai | lent sur processeur (1 à 2 min), erreurs de fait fréquentes |
| Texte → image | Vérifié | LCM | e2e ai | gourmand en mémoire |
| Photo animée | Codé | Depth Anything | — | mouvement de caméra, pas une vidéo générée |
| Texte ou image → vidéo, synchronisation labiale, clonage de voix | Absent | — | — | voir ROADMAP |
| Modèles : installer, mettre à jour, supprimer | Codé | réseau | liste | les adresses de Hugging Face peuvent changer |
| Bibliothèque : emoji, formes, musiques, bruitages, titres, fonds | Vérifié en partie | jsDelivr pour les emoji | unitaires et e2e (sons) | 29 musiques, 77 bruitages, tous CC0 |
| Vidéos libres de droits | Absent | — | — | |
| Export MP4, MOV, MKV, WebM, GIF, MP3, WAV, FLAC, M4A, OGG, PNG, JPG | Vérifié | FFmpeg 8.1 | e2e formats, relus par ffprobe | |
| Export avec transparence, annulation | Vérifié | FFmpeg | e2e formats | |
| File d'attente, export par lot, préréglages | Codé | — | ouverts | |
| Accélération matérielle (NVIDIA, Intel, AMD) | Codé | pilotes | — | jamais essayée : aucune carte disponible |
| 4K et 8K | Codé | carte graphique | — | limité par la taille de texture de la carte |
| Thème clair, français / anglais, mode débutant, raccourcis | Vérifié en partie | — | e2e panels | |
| Mise à jour automatique | Codé | electron-updater | e2e update | demande une version publiée sur GitHub ; Windows et AppImage |
| Aperçu adapté aux petits ordinateurs | Vérifié sans carte graphique | — | mesures `tests/e2e/perf.mjs` | image moins fine en mouvement |
| Modèles de texte, styles de couleur, animations favorites | Vérifié | — | e2e panels | — |
| Installateur Windows | Vérifié | NSIS | installation sur Windows (GitHub), désinstallation (Wine) | non signé |
| macOS | Absent | — | — | configuration écrite, jamais construite |
