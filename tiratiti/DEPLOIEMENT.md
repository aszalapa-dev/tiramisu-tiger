# Publication Tiratiti

Le site est statique. `build.cjs` copie uniquement les fichiers de `public-files.json` dans `dist`. Les tests, pages QA, références Blender, anciennes versions et modèles 3D inutilisés ne sont pas dans le dossier publié.

## Vérification locale

Depuis le dossier `tiratiti` du dépôt :

```sh
npm test
npm run build
npm run preview
```

Le dernier aperçu ouvre la version construite sur http://127.0.0.1:4174. Sous PowerShell, utiliser `npm.cmd` si nécessaire. Ces commandes ne publient pas le site.

## Configuration Vercel existante

Le dépôt contient deux configurations, selon le dossier racine choisi pour le projet :

| Dossier racine Vercel | Commande de construction | Dossier de sortie |
| --- | --- | --- |
| Racine du dépôt | `node tiratiti/build.cjs` | `tiratiti/dist` |
| `tiratiti` | `npm run build` | `dist` |

Conserver la configuration correspondant au projet existant. Le serveur `server.cjs` sert uniquement aux aperçus locaux ; il n’est pas nécessaire à l’hébergement statique. Un push sur la branche configurée déclenche la publication si l’intégration Git de Vercel est activée.

## Carte et variables

Pour afficher la carte Mapbox, configurer `MAPBOX_PUBLIC_TOKEN` avec un jeton public commençant par `pk.`. En local, cette valeur peut être placée dans `.env.local`. La construction produit `mapbox-config.js`, ignoré par Git. Ne jamais y mettre un jeton secret.

Sans jeton public, le site conserve le lien de carte OpenStreetMap. L’accueil et l’animation fonctionnent sans cette variable. Les adresses des quatre magasins Carrefour restent visibles dans la liste.

## Fichiers publiés

L’accueil utilise 337 poses Blender. Sur téléphone compatible, le lecteur H.264 de `hero-dec01/` diffuse les fichiers du manifeste `assets/hero-hd-video/manifest-fluide.json`. Le build regroupe le flux léger en deux fichiers et intègre leur index à l’accueil. Les segments HD restent inchangés. Le lecteur WebP prend le relais sur les téléphones incompatibles et assure la rotation sur ordinateur. Aucun GLB ni moteur 3D supplémentaire n’est requis.

Pour tester le chargement prioritaire, lancer `npm run build` puis `npm run preview`. Ouvrir la racine sans ancre dans une fenêtre étroite. Vérifier le départ du premier fichier léger et de la HD, puis du second fichier léger au plus tard une seconde après le premier. Défiler dès l’arrivée, s’arrêter, revenir en arrière et vérifier la netteté. Les fragments non groupés restent disponibles pour les anciens onglets.

Après l’ajout d’un fichier utilisé par le site, ajouter son chemin à `public-files.json`, puis reconstruire. Le manifeste de l’animation contient une empreinte de révision pour éviter de réutiliser des images périmées dans le cache du navigateur.

La construction affiche les nombres exacts de fichiers et d’octets. Le paiement reste désactivé.

## Demandes des revendeurs

Dans `revendeurs.html`, le champ `access_key` contient l’identifiant public du formulaire Web3Forms associé à `info@tiratiti.be`. Ne jamais y placer de secret. Le navigateur envoie les champs par POST à `https://api.web3forms.com/submit`. Web3Forms utilise le champ `email` comme adresse de réponse. Le lien pour les événements reste indépendant.

La copie Web3Forms des nouvelles demandes est supprimée après sept jours. Ce délai se règle dans les options avancées du formulaire. En cas de changement, mettre aussi à jour la notice de confidentialité.

Pour vérifier la livraison, utiliser une demande fictive et contrôler sa réception dans la boîte de contact. La confirmation sur la page indique que le service a accepté la demande. En cas de problème, vérifier les indésirables, l’historique et le quota dans Web3Forms. L’[offre gratuite](https://web3forms.com/pricing) permet 250 envois par mois. Au-delà, le service suspend la réception jusqu’au mois suivant.
