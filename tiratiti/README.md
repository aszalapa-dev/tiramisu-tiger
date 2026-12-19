# Tiratiti

Site de présentation du tiramisu artisanal Tiratiti : histoire, trois goûts, carte des commerces et page professionnelle.

## Démarrage de l’accueil

La version publiée se teste avec `npm run build` puis `npm run preview`. Le serveur source ne regroupe pas les fragments vidéo. Le lecteur mobile privilégie les 96 premières poses consécutives du flux léger et la première image HD. Sur ordinateur, il prépare six images consécutives dans le cache existant. L’introduction s’efface dès que la réserve et le premier rendu sont prêts, après une courte apparition du logo si nécessaire. Au premier défilement ou après 2,75 s maximum depuis la navigation, la page s’ouvre même si le réseau tarde. Le fondu dure ensuite 245 ms au maximum.

## Historique de l’animation Blender — 31 octobre 2026

La canette utilise les matériaux, la caméra et les éclairages Blender d’origine. L’accueil privilégie un flux H.264 indexé : WebCodecs décode au maximum six poses par groupe sur téléphone, quatre sur ordinateur, puis un shader WebGL restitue la transparence à partir du masque placé à côté des couleurs prémultipliées. Aucun modèle GLB, Three.js ou décodeur Draco n’est chargé.

- La vidéo comporte 1 100 poses : 720 angles pour un seul tour et 380 poses d’ouverture. Les positions intermédiaires sont rendues dans Blender ; elles réduisent les paliers visibles au défilement lent. L’ouverture reste réversible, avec le départ vertical du couvercle et la languette orientée à 180°.
- Deux profils vidéo sont disponibles : 13,05 Mo sur téléphone et 32,20 Mo sur ordinateur. L’appareil ne charge que son profil et la lecture commence avant son téléchargement complet. Le cadrage logique est de 512 × 608 ou 800 × 950 ; une marge haute transparente porte le rendu à 512 × 1216 ou 800 × 1900 afin que le couvercle reste entier pendant sa montée. Le canevas couvre l’écran et reprend la taille et la position du visuel de référence.
- Le cadrage compact dépend de la hauteur du cadre produit, calculée depuis la scène en svh. Le masquage de la barre Safari ne peut donc plus supprimer sa réduction et faire grossir la canette. Les petits écrans et les changements d’orientation gardent leur adaptation.
- La photo apparaît immédiatement et la lecture démarre automatiquement dès les premiers paquets disponibles. En avançant, une plage prioritaire prépare jusqu’à six groupes dans une fenêtre de 512 Kio, avant l’épuisement des groupes déjà reçus. Le téléchargement du début du fichier lui cède temporairement la bande passante, puis reprend automatiquement depuis le préfixe disponible. Un retour en arrière demande le groupe courant en premier ; une plage partiellement reçue reste utile tant qu’elle couvre la cible. Les images futures ne sont pas décodées à l’avance.
- La canette suit la position brute du défilement avec un mouvement amorti calculé à chaque rafraîchissement. Les gestes changent la cible sans déplacer directement l’image : la vitesse reste continue entre deux événements et la canette ralentit brièvement après le dernier geste, puis s’arrête à la pose demandée. La réponse s’adapte aux gestes rapides ; aucun RAF ne reste actif au repos. Les textes conservent leur propre timing. Le lecteur se suspend hors écran et en arrière-plan, puis se réaligne au retour, sans rattrapage invisible.
- Le lecteur vidéo garde un seul tampon compressé et au maximum deux images de présentation. Les sorties intermédiaires des groupes sont fermées sans dessin. Les dessins et téléchargements sont suspendus hors écran et dans les onglets masqués.
- Si le codec ou le rendu GPU ne fonctionne pas, le site remplace automatiquement le canevas et utilise le lecteur WebP existant. La photo reste visible pendant ce remplacement, sans bouton d’activation.
- Le repli WebP conserve les 275 poses précédentes, avec 32 images compressées et six images décodées sur téléphone, vingt sur ordinateur. La fiche du Classique réutilise ce lecteur au toucher, à la souris et au clavier.
- La densité de dessin reste limitée à 1,5×. La chronologie repose sur la hauteur stable de la scène afin que la barre Safari ne recale pas l’animation.
- Les titres hors écran ne sont pas mesurés à chaque geste ; la carte attend 180 ms sans défilement près de sa section sur mobile.

Les poses ne sont pas mélangées : aucun fondu entre deux angles ne brouille l’étiquette. Le masque vidéo est légèrement compressé ; les photos et les WebP d’origine restent disponibles en repli. Les sources 3D sont exclues du dossier publié.

## Historique du rendu Blender à 120 images/s — 1er novembre 2026

Le [master MP4 à 120 images/s](assets/rendered-120fps/Tiratiti_Classique_120fps.mp4?v=c8ae0397fda10d48) est disponible séparément, avec ses [données de vérification](assets/rendered-120fps/render-info.json?v=c8ae0397fda10d48). Il contient 4 400 images natives : 2 880 pour la rotation et 1 520 pour l’ouverture, soit 36,667 secondes et 21,75 Mo. Le fond brun et le cadrage constant servent au visionnage ; la marge haute conserve le couvercle pendant son départ vertical. Le compositing restaure l’opacité du cacao pour garder son grain RGB Blender, avec une compression CRF18 ; le verre et le contour restent intacts.

L’accueil conserve son flux indexé de 1 100 poses. Les nouveaux candidats web de 4 400 poses améliorent certains défilements lents, mais la simulation à froid sur mobile à 20 Mbit/s montre une régression lors d’un geste rapide : 144 à 100 changements affichés, avec un intervalle P95 de 16,7 à 83,3 ms. Le master est donc archivé sans être ajouté au préchargement de la page. Ces mesures concernent le banc réseau, pas les FPS d’un iPhone physique.

## Commandes

Node.js suffit ; aucune dépendance à installer.

```sh
npm run dev      # aperçu source : http://127.0.0.1:4173
npm test         # contrôles de chargement, chronologie et régressions
npm run build    # construit dist depuis le manifeste public
npm run preview  # aperçu de dist : http://127.0.0.1:4174
```

Sous PowerShell, `npm.cmd` peut être utilisé à la place de `npm`.

## Fichiers actifs

- `index.html`, `redesign.css`, `loading.css` : page principale et adaptation mobile.
- `interface.js`, `smooth-scroll.js`, `heading-scroll.js` : défilement et textes.
- `loading.js` : démarrage automatique, secours photo et fiches produit.
- `hero-dec01/` contient les lecteurs vidéo et WebP, le cadrage et la chronologie de la canette.
- `assets/hero-hd-video/`, `assets/hero-hd/` et `assets/hero-hd-sd/` contiennent les flux et les images de l’accueil.
- `assets/rendered-one-turn/` : images et manifeste du repli ordinateur.
- `assets/rendered-one-turn-mobile/` : mêmes poses et matériaux, adaptées au téléphone.
- `home-map.css`, `store-map.js` et `privacy.js` gèrent la liste des commerces et la carte. La fenêtre de choix s’ouvre uniquement via « Afficher la carte » ou « Gérer mes cookies ». L’introduction ne la déclenche pas.
- `revendeurs.html`, `revendeurs.css`, `revendeurs.js` : page professionnelle, avec navigation et pied de page communs.
- `tests/` : tests automatisés, exclus du site publié.
- `public-files.json`, `build.cjs` : liste explicite des fichiers publiés et préparation de `dist`.

Les polices et les visuels sont locaux. La liste des points de vente reste accessible sans la carte. Mapbox ne se charge qu’avec l’accord du visiteur et un jeton public configuré. Aucun service de paiement n’est configuré.

Le formulaire « Devenir revendeur » transmet les demandes à `info@tiratiti.be` via Web3Forms. Le visiteur reste sur la page et peut réessayer sans tout ressaisir si l’envoi échoue. Le lien pour les événements ouvre toujours sa messagerie.

Le dossier publié comprend les deux profils d’images ; chaque appareil en utilise un seul. Toutes les poses ne sont pas nécessaires à l’arrivée. Le poids exact du dossier est affiché à chaque construction.

Voir [DEPLOIEMENT.md](DEPLOIEMENT.md) pour les paramètres Vercel. Modifier les sources et reconstruire ; ne pas modifier `dist` directement.

## Animation précédente rétablie — 29 novembre 2026

L’accueil utilise à nouveau la rotation de la canette et l’ouverture de sa capsule, telles qu’avant l’essai du 10 novembre (commit e991b6b). Les profils vidéo ordinateur/mobile et le repli WebP sont réactivés, avec le poster, le cadrage et la finition de couleur d’origine. Le suivi inertiel du défilement reste actif.

L’essai avec bascule et cuillère est conservé dans assets/motion-trial-20261107 et dans le commit d15bb1d. Ses 240 images et son manifeste sont exclus de public-files.json : ils ne sont ni publiés ni chargés par l’accueil. Le lecteur conserve leur prise en charge si cet essai doit être réactivé ultérieurement.

La restauration porte uniquement sur l’animation. Les coordonnées, les pages légales, le consentement pour la carte et les autres évolutions du site sont conservés. Ne pas rétablir tout index.html depuis l’ancienne branche de sauvegarde, car cela écraserait ces ajouts.
