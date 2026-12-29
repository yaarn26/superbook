# Marge

Liseuse web hors ligne. Aucun serveur, aucune compilation : ce dossier se met en ligne tel quel.

**Formats** : EPUB, AZW3, AZW, MOBI, FB2, PDF, CBZ, CBR, CB7, TXT, Markdown, HTML (sans DRM).

## Mettre en ligne (GitHub Pages, gratuit)

Depuis ce dossier, avec [git](https://git-scm.com) et [GitHub CLI](https://cli.github.com) :

```
gh auth login
git init -b main
git add .
git commit -m "Marge 1.0.0"
gh repo create marge --public --source=. --push
gh api -X POST "repos/{owner}/marge/pages" -f "source[branch]=main" -f "source[path]=/"
```

Après une à deux minutes, l'app est sur `https://TON-PSEUDO.github.io/marge/`.
Tes livres ne sont jamais dans ce dépôt : ils restent sur l'appareil.

## Installer sur iPhone ou iPad

1. Ouvre l'adresse dans Safari.
2. Partager > Sur l'écran d'accueil.
3. Ouvre Marge depuis l'icône, en ligne, et attends « Prête à fonctionner hors ligne ».
4. Ajoute tes livres depuis l'icône (Safari et l'app installée ont chacun leur stockage).

## Tester sur ordinateur

```
npx serve .
```

Un double-clic sur `index.html` ne suffit pas : il faut une adresse `http://localhost` ou `https://`.

## Publier une modification

1. Modifie les fichiers.
2. Change `VERSION` en haut de `sw.js` (et ajoute tout nouveau fichier à la liste `FICHIERS`).
3. `git commit -am "Mise à jour" && git push`

## Fichiers

- `app.js` : bibliothèque, import, tri
- `lecteur.js` : lecture, gestes, réglages
- `formats.js` : reconnaissance et ouverture des formats
- `stockage.js`, `outils.js`, `style.css`, `sw.js` (hors ligne)
- `moteur/` : foliate-js (MIT, adapté : repère `[Marge]`), pdf.js (Apache 2.0), libarchive.js (MIT)
- `polices/` : Literata, Atkinson Hyperlegible, OpenDyslexic (licences jointes)
