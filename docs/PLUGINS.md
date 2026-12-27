# Extensions Cutz / Cutz plugins

Une extension ajoute des **effets** et des **transitions** sans modifier Cutz. Ce sont des données (JSON) et des fonctions GLSL exécutées par le processeur graphique : une extension ne peut ni lire vos fichiers, ni accéder à Internet.

Exemple complet : [`examples/plugin`](../examples/plugin). Installation : **Réglages → Extensions → Installer un dossier**, puis relancer Cutz.

## `plugin.json`

| Champ | Rôle |
|---|---|
| `id` | identifiant : lettres, chiffres, `_`, `-` |
| `name`, `version`, `author` | affichés dans les réglages |
| `effects[]` | `id`, `fr`, `en`, `file` (ou `glsl`), `params[]` |
| `transitions[]` | `id`, `fr`, `en`, `file` (ou `glsl`) |

Chaque paramètre (`k`, `fr`, `en`, `min`, `max`, `def`, `step`) devient un curseur animable par images-clés et une variable `float` du même nom dans le GLSL.

## GLSL

- Effet : `vec4 fx(vec2 uv)`. Lire l'image avec `tex(uv)`.
- Transition : `vec4 tr(vec2 uv, float p)`, `p` de 0 à 1. `A(uv)` est le plan qui sort, `B(uv)` celui qui entre ; `K` intensité, `D` direction, `S` douceur.
- Couleurs en **alpha prémultiplié**. Disponibles : `uRes`, `uTime`, `luma`, `hsv`, `noise`, `fbm`, `hash`, `rot2`.
- À `p = 0`, une transition doit afficher exactement `A`, et à `p = 1` exactement `B`.

Le même code sert à l'aperçu et à l'export.
