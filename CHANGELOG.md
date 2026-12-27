# Journal des modifications

## 0.1.2
- Fermer un projet arrête la préparation de ses médias (vignettes, son, copies légères) : l'ordinateur est libéré tout de suite et Windows ne garde plus les fichiers verrouillés. Le travail reprend à la réouverture.
- Tests : les fichiers témoins de couleur étaient faussés par FFmpeg 8. Les couleurs de Cutz étaient justes.

## 0.1.1
- Mises à jour automatiques : Cutz cherche les nouvelles versions sur GitHub, les télécharge, puis les installe à la fermeture ou quand vous le demandez. Réglable dans Réglages › À propos.
- Petits ordinateurs : l'aperçu adapte sa finesse pendant la lecture et les réglages, ne dessine jamais plus vite que la machine, et redevient net à l'arrêt. Avec 4 cœurs ou moins, ou moins de 9 Go de mémoire, les vidéos Full HD passent par une copie légère.
- Texte : 26 nouveaux modèles, 32 styles de couleur en un clic, une palette de couleurs prêtes et des vignettes lisibles.
- Musiques et bruitages : de vrais enregistrements du domaine public (CC0) remplacent les sons générés, avec 29 musiques classées par style et 77 bruitages. L'auteur de chacun est affiché.
- Animations favorites : une étoile sur chaque animation, vos favorites en tête de liste.

Défauts corrigés :
- Avec beaucoup d'effets sur un ordinateur lent, les images en retard s'accumulaient et figeaient la fenêtre.

- Les couleurs de l'aperçu pouvaient différer de l'export quand une vidéo n'indique qu'une partie de ses couleurs, ou aucune.
- Une vidéo plus courte que la durée annoncée faisait redessiner l'aperçu sans fin, même en pause.
- Sur un ordinateur lent, les oscilloscopes ouverts redessinaient l'image sans fin, même en pause.
- L'installateur est désormais installé puis testé sur Windows à chaque envoi.

## 0.1.0
Première version.

- Nouveau logo ; couleur d'accent violette dans les thèmes sombre et clair.
- Corrigé pendant les essais :
  - un projet endommagé pouvait revenir à une version vide ; la version précédente est désormais conservée à chaque enregistrement ;
  - la fenêtre « médias introuvables » plantait l'interface ;
  - la lecture inversée était décalée d'une image, et l'aperçu en pause pouvait différer de l'export d'une image ;
  - le processus IA s'arrêtait avec les gros modèles (séparation vocale, assistant de script) ;
  - la séparation vocale et plusieurs copies de réglages échouaient au moment de modifier le montage ;
  - les petits visages d'un plan large n'étaient pas détectés ;
  - la touche Échap ne fermait pas la fenêtre des modèles ;
  - ajouter un média placé au même endroit empilait les clips au lieu de les enchaîner.
  - l'installateur Windows contenait les programmes de Linux ; un contrôle l'interdit désormais.
  - la réduction du bruit vidéo ne retirait presque rien au niveau standard.
