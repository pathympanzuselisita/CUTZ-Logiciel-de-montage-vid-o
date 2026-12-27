# Architecture

Electron 45, React 19, TypeScript, Zustand/Immer, WebGL 2, FFmpeg, ONNX Runtime.

| Processus | Fichiers | Rôle |
|---|---|---|
| Principal | `src/main` | fenêtres, projets, SQLite, FFmpeg, file de tâches, modèles, extensions |
| Interface | `src/ui` | sans accès à Node ; passe par `window.cutz` (`src/preload`) |
| Moteur | `src/render` | fenêtre cachée : export, suivi, visages, analyse d'image |
| IA | `src/ai` | processus séparé : un modèle qui plante n'emporte pas l'application |

`src/core` ne dépend d'aucun processus : modèle de projet, opérations de timeline, animation, effets, compositeur, mixeur, sous-titres.

## Décisions

- **Un seul compositeur et un seul mixeur** pour l'aperçu et l'export. Seule la source d'images change (`<video>` ou FFmpeg). Le test `export` compare les deux.
- **Montage non destructif.** Un traitement lourd crée un nouveau média ; `originalMedia` garde la source, `matte` et `depth` des calques liés.
- Piste 0 = la plus haute. Une transition appartient au clip de droite (`clip.trans`). Images-clés : `clip.kf[chemin]`. Sous-titres : clips texte avec `caption: true`. Multicaméra : séquence imbriquée + `clip.angle`.
- **Enregistrement** : écriture atomique, `previous.cutz` (version précédente), 12 sauvegardes espacées de 5 min. Un fichier endommagé est mis de côté, jamais écrasé.
- **Sécurité** : interface en bac à sable, médias servis par `app://cutz/media` avec liste d'autorisation, extensions limitées à du GLSL et du JSON.
- **ONNX Runtime sans réserve mémoire** (`enableCpuMemArena: false`) : elle demande parfois un bloc de plus de 2 Go, ce que l'allocateur d'Electron refuse en arrêtant le processus. Neutre pour les modèles d'image et de son, environ 2,3 fois plus lent pour l'assistant de script.
- Modèles et bibliothèques écartés pour leur licence : Demucs, Open-Unmix UMXL, RMBG, MMS-TTS.
