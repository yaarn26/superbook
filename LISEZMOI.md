# Super Book

Liseuse web hors ligne. Aucun serveur, aucune compilation : ce dossier se met en ligne tel quel.

**Formats** : EPUB, AZW3, AZW, MOBI, FB2, PDF, CBZ, CBR, CB7, TXT, Markdown, HTML (sans DRM).

## Mettre en ligne (GitHub Pages, gratuit)

Depuis ce dossier, avec [git](https://git-scm.com) et [GitHub CLI](https://cli.github.com) :

```
gh auth login
git init -b main
git add .
git commit -m "Super Book 1.3.0"
gh repo create superbook --public --source=. --push
gh api -X POST "repos/{owner}/superbook/pages" -f "source[branch]=main" -f "source[path]=/"
```

Après une à deux minutes, l'app est sur `https://yaarn26.github.io/superbook/`.
Tes livres ne sont jamais dans ce dépôt : ils restent sur l'appareil.

## Installer sur iPhone ou iPad

1. Ouvre l'adresse dans Safari.
2. Partager > Sur l'écran d'accueil.
3. Ouvre Super Book depuis l'icône, en ligne, et attends « Prête à fonctionner hors ligne ».
4. Ajoute tes livres depuis l'icône (Safari et l'app installée ont chacun leur stockage).

## Lier Google Drive et Dropbox

Aucun serveur ni compte Super Book : chaque appareil parle directement à ton drive. Il faut créer une fois tes identifiants d'app, gratuits.

### Google Drive

1. Sur https://console.cloud.google.com, crée un projet « Super Book ».
2. API et services > Bibliothèque > **Google Drive API** > Activer.
3. Google Auth Platform (écran de consentement) : type **Externe**, nom « Super Book », ton adresse mail.
4. Audience > **Publier l'application** (sinon l'accès est limité aux comptes de test).
5. Clients > Créer un client > **Application Web** :
   - Origines JavaScript autorisées : `https://yaarn26.github.io`
   - URI de redirection autorisés : `https://yaarn26.github.io/superbook/` (avec le `/` final)
6. Copie l'**ID client** dans `config.js` (GOOGLE_CLIENT_ID). Ne mets jamais le « code secret » dans ce dossier : il est public.

### Rester connecté à Google

Sans mini-serveur, Google redemande une connexion environ toutes les heures. Le dossier `super-book-relais` règle ça : suis son LISEZMOI, puis copie son adresse dans `config.js` (GOOGLE_RELAIS). Il ne voit jamais tes livres et ne stocke rien.

L'app ne voit que les fichiers qu'elle a créés dans ton Drive.

### Dropbox

1. Sur https://www.dropbox.com/developers/apps > Create app > Scoped access > **App folder**. Choisis un nom unique.
2. Onglet Permissions : coche `files.content.write` et `files.content.read`, puis Submit.
3. Onglet Settings > Redirect URIs : ajoute `https://yaarn26.github.io/superbook/`.
4. Copie l'**App key** dans `config.js`. Ne copie pas l'« App secret ».

La connexion Dropbox se renouvelle toute seule.

### Ce qui est synchronisé

Les livres lus (ou envoyés à la main), la position, les signets, les surlignages, les notes, le titre, les collections et ton ordre. Les réglages d'affichage restent propres à chaque appareil. Les pages ne sont pas comptées pareil d'un écran à l'autre, mais tu reprends au même passage.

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
- `tournage.js` : animation de la page qui tourne
- `formats.js` : reconnaissance et ouverture des formats
- `notes.js`, `recherche-pdf.js` : surlignages et notes, recherche dans les PDF
- `config.js` : tes identifiants d'app Google et Dropbox
- `drives.js`, `synchro.js` : connexion aux drives et synchronisation
- `stockage.js`, `outils.js`, `style.css`, `sw.js` (hors ligne)
- `moteur/` : foliate-js (MIT, adapté : repère `[Marge]`), pdf.js (Apache 2.0), libarchive.js (MIT)
- `polices/` : Literata, Atkinson Hyperlegible, OpenDyslexic (licences jointes)

## À ne pas renommer

La base locale s'appelle encore `marge` dans `stockage.js` : la renommer ferait perdre les livres déjà ajoutés. Changer le nom du dépôt change l'adresse : il faut alors mettre à jour l'URI de redirection Google, `RETOUR` dans le relais, et réinstaller l'app.
