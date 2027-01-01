// Bibliothèque : import, collections, ordre, recherche.
import { toutesLesCollections, enregistrerCollection, supprimerCollection, tousLesLivres, ajouter, enregistrer, supprimer, lireFichier, garderFichier, reglages } from './stockage.js'
import { DRIVES, lies, lie, pret, compte, delier, retourConnexion, ErreurDrive } from './drives.js'
import * as S from './synchro.js'
import { $, el, icone, bascule, feuille, fermerFeuille, annoncer } from './outils.js'

const P = reglages.lire('marge-biblio', { tri: 'recent', filtre: 'tous', onglet: 'livres' })
if (P.filtre === 'cours') P.filtre = 'tous' // devenu un onglet
let livres = [], collections = [], ordre = [], ouverte = null, requete = ''
let ordreMaj = 0, choisi = null, enLecture = null
// toute modification est datée : c'est ce qui départage deux appareils
const sauverCollection = c => { c.maj = Date.now(); S.bientot(1500); return enregistrerCollection(c) }
const dater = l => { l.maj = Date.now(); S.bientot(1500); return enregistrer(l) }
const urls = new Map()
const lecteur = () => import('./lecteur.js')

const couverture = l => {
    const c = el('span', { class: 'couv' })
    if (l.couverture) {
        if (!urls.has(l.id)) urls.set(l.id, URL.createObjectURL(l.couverture))
        c.append(el('img', { src: urls.get(l.id), alt: '', loading: 'lazy' }))
    } else {
        const t = [...l.titre].reduce((a, x) => (a * 31 + x.codePointAt(0)) % 360, 7)
        c.append(el('span', { class: 'sans', style: `--t:${t}` }, el('b', {}, l.titre), el('i', {}, l.auteur)))
    }
    return c
}
const sansAccent = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const enCours = l => !l.fini && l.ouvert > 0
const alpha = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' }).compare
const TRIS = {
    recent: ['Lecture récente', (a, b) => (b.ouvert || b.ajout) - (a.ouvert || a.ajout)],
    ajout: ['Date d’ajout', (a, b) => b.ajout - a.ajout],
    titre: ['Titre', (a, b) => alpha(a.titre, b.titre)],
    perso: ['Mon ordre', (a, b) => ordre.indexOf(a.id) - ordre.indexOf(b.id) || b.ajout - a.ajout],
    auteur: ['Auteur', (a, b) => alpha(a.auteur || '\uffff', b.auteur || '\uffff') || alpha(a.titre, b.titre)],
}
const reste = m => m == null ? '' : m < 1 ? 'Presque fini' : m < 60 ? `Encore ${Math.round(m)} min` : `Encore ${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, '0')}`

const ambiance = l => {
    const z = $('#ambiance'), src = l?.couverture ? urls.get(l.id) : null
    if (z.dataset.src === String(src)) return
    z.dataset.src = src
    const avant = [...z.children]
    avant.forEach(i => { i.classList.remove('la'); setTimeout(() => i.remove(), 900) })
    if (!src) return
    const i = el('img', { src, alt: '' })
    z.append(i)
    requestAnimationFrame(() => requestAnimationFrame(() => i.classList.add('la')))
}

const souci = e => {
    if (!(e instanceof ErreurDrive)) { console.error(e); return annoncer(e?.name === 'QuotaExceededError' ? 'Il n’y a plus assez de place sur cet appareil.' : 'Une erreur est survenue. Réessaie.') }
    if (e.code === 'expire') return demanderReconnexion()
    annoncer(e.message, { duree: 6000 })
}
const demanderReconnexion = () => {
    const d = lies().find(x => !pret(x.id))
    if (d) annoncer(`${d.nom} demande une reconnexion.`, { duree: 7000, libelle: 'Reconnecter', action: () => d.connecter() })
}
const attendre = (p, ms) => Promise.race([p, new Promise(ok => setTimeout(ok, ms))])
const lire = async l => {
    if (enLecture) return
    try { await S.telecharger(l) } catch (e) { return souci(e) }
    // reprendre là où un autre appareil s'est arrêté, sans bloquer si le réseau est lent
    if (navigator.onLine && lies().some(d => pret(d.id))) await attendre(S.synchroniser(), 1800)
    if (enLecture || l.distant) return
    if (l.fini && l.progression >= .99) Object.assign(l, { position: null, progression: 0, page: 0 }) // relecture
    choisi = l; enLecture = l
    try {
        const { ouvrir } = await lecteur()
        ouvrir(l, () => { enLecture = null; afficher(); S.bientot(100) })
    } catch (e) { enLecture = null; console.error(e); return annoncer('La liseuse n’a pas pu se charger. Reconnecte-toi une fois puis réessaie.') }
    if (S.O.auto && S.destination() && !l.drive) { l.aEnvoyer = true; setTimeout(() => S.envoyer(l), 3000) }
}

const livreDe = id => livres.find(l => l.id === id)
const contenuDe = c => c.livres.map(livreDe).filter(Boolean)
const pages = l => l.pages ? `Page ${l.page} sur ${l.pages}` : ''
const nb = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`

const carteLivre = (l, rang) => {
    const c = couverture(l)
    if (l.fini) c.append(el('span', { class: 'ruban' }, icone('coche')))
    else if (l.ouvert && l.progression >= .005) c.append(el('span', { class: 'ruban' }, l.page ? String(l.page) : ''))
    const legende = el('span', { class: 'legende' }, el('b', {}, l.titre), el('small', {}, l.auteur || l.format.toUpperCase()))
    if (l.distant) c.append(el('span', { class: 'ailleurs', title: 'Dans ton drive' }, icone('nuage')))
    if (rang) c.append(el('span', { class: 'rang' }, String(rang)))
    return el('article', { class: 'livre', 'data-id': l.id },
        el('button', { onclick: () => selectionner(l), 'aria-pressed': 'false' }, c, legende),
        el('button', { class: 'plus', 'aria-label': `Options pour ${l.titre}`, onclick: () => options(l) }, icone('points')))
}
const pile = c => {
    const p = el('span', { class: 'pile' })
    const trois = contenuDe(c).slice(0, 3)
    for (const l of trois.reverse()) p.append(couverture(l))
    if (!trois.length) p.append(el('span', { class: 'couv creuse' }, icone('pile')))
    return p
}
const carteCollection = c => el('article', { class: 'livre' },
    el('button', { onclick: () => entrer(c) }, pile(c), el('span', { class: 'legende' }, el('b', {}, c.nom), el('small', {}, nb(contenuDe(c).length, 'livre')))),
    el('button', { class: 'plus', 'aria-label': `Options pour ${c.nom}`, onclick: () => optionsCollection(c) }, icone('points')))
const entrer = c => { ouverte = c; choisi = null; chercher(false); scrollTo({ top: 0 }) }

// les livres d'une collection se suivent, dans l'ordre de la collection, à la place du premier rencontré
const regrouper = liste => {
    const rangees = [...collections].sort((a, b) => alpha(a.nom, b.nom)), la = new Set(liste), vus = new Set(), sortie = []
    for (const l of liste) {
        if (vus.has(l)) continue
        const c = rangees.find(c => c.livres.includes(l.id))
        // un livre présent dans deux collections suit la première par ordre alphabétique
        for (const x of c ? contenuDe(c).filter(x => la.has(x) && rangees.find(k => k.livres.includes(x.id)) === c) : [l])
            if (!vus.has(x)) { vus.add(x); sortie.push(x) }
    }
    return sortie
}

const afficher = () => {
    const q = sansAccent(requete.trim())
    const cherche = l => !q || sansAccent(`${l.titre} ${l.auteur} ${l.serie?.nom ?? ''}`).includes(q)
    const enColl = P.onglet === 'collections', grille = $('#grille')
    let liste
    if (ouverte) {
        liste = contenuDe(ouverte).filter(cherche)
        grille.replaceChildren(...liste.map(l => carteLivre(l, ouverte.livres.filter(livreDe).indexOf(l.id) + 1)))
    } else if (enColl) {
        liste = collections.filter(c => !q || sansAccent(c.nom).includes(q)).sort((a, b) => alpha(a.nom, b.nom))
        grille.replaceChildren(...liste.map(carteCollection))
    } else {
        liste = livres.filter(cherche)
            .filter(l => P.onglet === 'cours' ? enCours(l) : P.filtre === 'tous' || (P.filtre === 'finis' ? l.fini : !l.fini && !l.ouvert))
            .sort(P.onglet === 'cours' ? TRIS.recent[1] : TRIS[P.tri][1])
        if (P.onglet === 'livres' && P.tri !== 'perso') liste = regrouper(liste)
        grille.replaceChildren(...liste.map(l => carteLivre(l)))
    }
    for (const a of grille.children) a.style.setProperty('--h-legende', `${a.querySelector('.legende').offsetHeight + 7}px`)

    $('h1').textContent = ouverte ? ouverte.nom : enColl ? 'Collections' : P.onglet === 'cours' ? 'En cours' : 'Bibliothèque'
    $('#filtres').hidden = P.onglet !== 'livres' || !livres.length
    for (const b of $('#filtres').children) b.setAttribute('aria-pressed', b.dataset.filtre === P.filtre)
    $('#b-parent').hidden = !ouverte
    $('#b-tri').hidden = !ouverte && P.onglet !== 'livres'
    $('#b-tri').setAttribute('aria-label', ouverte ? 'Options de la collection' : 'Trier')
    $('#b-tri use').setAttribute('href', ouverte ? '#i-points' : '#i-tri')
    $('#b-ajout').setAttribute('aria-label', ouverte ? 'Ajouter des livres à la collection' : enColl ? 'Créer une collection' : 'Ajouter des livres')

    enHaut(liste)

    const V = $('#vide')
    V.hidden = liste.length > 0
    $('#barre').hidden = !livres.length && !collections.length
    if (!V.hidden) V.replaceChildren(...(q ? [el('p', {}, `Aucun résultat pour « ${requete.trim()} ».`)]
        : ouverte ? [invite('Cette collection est vide', 'Choisis des livres dans ta bibliothèque ou importe-en de nouveaux.', 'Ajouter des livres', () => remplir(ouverte))]
        : enColl ? [invite('Regroupe tes séries', 'Crée une collection, ajoute tes livres et range-les dans l’ordre de lecture.', 'Créer une collection', () => nommer())]
        : livres.length ? [el('p', {}, P.onglet === 'cours' ? 'Aucune lecture en cours.' : P.filtre === 'finis' ? 'Aucun livre terminé pour l’instant.' : 'Tu as déjà ouvert tous tes livres.')]
        : [invite('Ajoute ton premier livre', 'EPUB, AZW3, MOBI, PDF, CBZ, CBR, FB2 ou TXT. Tes fichiers restent sur cet appareil.', 'Choisir des fichiers', () => choisir()), el('a', { class: 'lien', href: 'confidentialite.html', target: '_blank', rel: 'noopener' }, 'Confidentialité')]))
    placerLentille()
}
// la bulle du haut : livre choisi, sinon lecture en cours, sinon prochain tome de la collection
const enHaut = (liste = null) => {
    const R = $('#reprendre'), recents = livres.filter(enCours).sort((a, b) => b.ouvert - a.ouvert)
    let l = livres.includes(choisi) ? choisi : null
    if (ouverte) {
        const c = contenuDe(ouverte)
        if (!c.includes(l)) l = c.filter(enCours).sort((a, b) => b.ouvert - a.ouvert)[0] ?? c.find(x => !x.fini) ?? c[0]
    } else l ??= requete.trim() || (P.onglet === 'livres' && P.filtre !== 'tous') ? null : recents[0]
    R.hidden = !l || (P.onglet === 'collections' && !ouverte)
    for (const a of $('#grille').children) {
        const la = !R.hidden && a.dataset.id === l?.id
        a.classList.toggle('choisi', la)
        if (a.dataset.id) a.firstElementChild.setAttribute('aria-pressed', la)
    }
    ambiance(l?.couverture ? l : recents.find(x => x.couverture) ?? livres.filter(x => x.couverture).sort(TRIS.recent[1])[0])
    if (R.hidden) return
    const t = S.etat.transferts.get(l.id), entame = l.ouvert && !l.fini
    const verbe = l.fini ? 'Relire' : entame ? 'Reprendre' : 'Commencer'
    const infos = entame ? [pages(l), reste(l.reste)].filter(Boolean)
        : l.fini ? (l.pages ? [nb(l.pages, 'page')] : []) : [[l.nom.split('.').pop().toUpperCase(), poids(l.taille)].join(' · ')]
    const lieu = t ? (t.sens === 'envoi' ? `Envoi vers ton drive, ${Math.round(t.part * 100)} %` : 'Téléchargement…')
        : l.distant ? `Dans ${DRIVES[l.drive.d].nom}` : ''
    R.replaceChildren(el('div', { class: 'verre carte' }, couverture(l),
        el('div', { class: 'infos' }, el('small', {}, l.fini ? 'Terminé' : entame ? 'En cours' : 'Pas encore commencé'), el('strong', {}, l.titre), l.auteur ? el('small', {}, l.auteur) : null,
            entame ? el('span', { class: 'jauge' }, el('i', { style: `width:${l.progression * 100}%` })) : null,
            ...infos.map(x => el('small', {}, x)), lieu ? el('small', {}, lieu) : null,
            el('button', { class: 'plein', disabled: t?.sens === 'reception', onclick: () => lire(l) }, l.distant && !t ? icone('recevoir') : null,
                t?.sens === 'reception' ? `${Math.round(t.part * 100)} %` : verbe))))
}
const selectionner = l => {
    choisi = l
    enHaut()
    scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}
const poids = o => o < 1048576 ? `${Math.max(1, Math.round(o / 1024))} Ko` : o < 1073741824 ? `${(o / 1048576).toFixed(1).replace('.', ',')} Mo` : `${(o / 1073741824).toFixed(1).replace('.', ',')} Go`
const invite = (titre, texte, bouton, f) => el('div', { class: 'verre' }, el('h2', {}, titre), el('p', {}, texte), el('button', { class: 'plein', onclick: f }, icone('plus'), bouton))

/* ---------- import ---------- */
let destination = null // collection qui recevra les fichiers importés
const choisir = c => { destination = c ?? null; $('#fichiers').click() }
// pas d'attribut « accept » : iOS grise les extensions qu'il ne connaît pas, dont .azw3
$('#fichiers').addEventListener('change', e => { importer([...e.target.files], destination); destination = null; e.target.value = '' })
let occupe = false
const importer = async (fichiers, vers = ouverte) => {
    if (!fichiers.length) return
    if (occupe) return annoncer('Un import est déjà en cours.')
    occupe = true
    const erreurs = []
    const pourCollection = []
    let ok = 0, deja = 0
    try {
        const { preparer, ErreurLivre } = await import('./formats.js')
        navigator.storage?.persist?.().catch(() => {})
        for (const [i, f] of fichiers.entries()) {
            annoncer(fichiers.length > 1 ? `Import ${i + 1} sur ${fichiers.length}…` : `Import de « ${f.name} »…`, { duree: 0 })
            const existe = livres.find(l => l.nom === f.name && l.taille === f.size)
            if (existe?.distant) { // on a le fichier sous la main : inutile de le télécharger
                try { const { blob } = await preparer(f); existe.distant = false; await garderFichier(existe, blob); ok++; pourCollection.push(existe) }
                catch (e) { existe.distant = true; erreurs.push([f.name, e instanceof ErreurLivre ? e.message : 'Le fichier n’a pas pu être enregistré.']) }
                continue
            }
            if (existe) { deja++; pourCollection.push(existe); continue }
            try {
                const { fiche, blob } = await preparer(f)
                S.reprendreLivre(fiche)
                await ajouter(fiche, blob)
                livres.push(fiche)
                pourCollection.push(fiche)
                ok++
                afficher()
            } catch (e) {
                console.error(e)
                erreurs.push([f.name, e instanceof ErreurLivre ? e.message
                    : e?.name === 'QuotaExceededError' ? 'Il n’y a plus assez de place sur l’appareil.' : 'Le fichier n’a pas pu être enregistré.'])
            }
        }
        if (vers) await ajouterA(vers, pourCollection)
        afficher()
        if (erreurs.length) {
            $('#annonce').hidden = true
            const c = feuille(erreurs.length > 1 ? `${erreurs.length} fichiers non ajoutés` : 'Fichier non ajouté')
            for (const [n, m] of erreurs) c.append(el('div', { class: 'ligne' }, el('span', {}, n, el('small', {}, m))))
        } else annoncer(ok ? `${ok} livre${ok > 1 ? 's' : ''} ajouté${ok > 1 ? 's' : ''}${vers ? ` à « ${vers.nom} »` : ''}` : vers ? `Livres rangés dans « ${vers.nom} »` : deja > 1 ? 'Ces livres sont déjà dans ta bibliothèque' : 'Ce livre est déjà dans ta bibliothèque')
    } catch (e) {
        console.error(e)
        annoncer('L’import n’a pas pu démarrer. Recharge la page puis réessaie.')
    } finally { occupe = false }
}
addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); document.body.classList.add('depose') } })
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('depose') })
addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('depose'); importer([...e.dataTransfer.files]) })
globalThis.launchQueue?.setConsumer(async p => { if (p.files?.length) importer(await Promise.all(p.files.map(f => f.getFile()))) })

/* ---------- options d'un livre ---------- */
const ligne = (ic, texte, f, classe = '') => el('button', { class: `ligne ${classe}`, onclick: f }, icone(ic), el('span', {}, texte))
const options = l => {
    const c = feuille(l.titre)
    c.append(...[el('p', { class: 'note', style: 'padding-top:0' }, [l.auteur, l.nom.split('.').pop().toUpperCase(), poids(l.taille), pages(l), l.drive ? DRIVES[l.drive.d].nom : ''].filter(Boolean).join(' · ')),
        ligne('crayon', 'Modifier le titre et l’auteur', () => modifier(l)),
        l.distant ? ligne('recevoir', 'Télécharger sur cet appareil', () => { fermerFeuille(); recevoir([l]) }) : null,
        ...(!l.drive && !l.distant ? lies().map(d => ligne('nuage', `Envoyer vers ${d.nom}`, () => { fermerFeuille(); l.aEnvoyer = true; S.envoyer(l, d.id) })) : []),
        ligne('pile', 'Ajouter à une collection', () => classer(l)),
        ouverte ? ligne('x', `Retirer de « ${ouverte.nom} »`, async () => {
            ouverte.livres = ouverte.livres.filter(i => i !== l.id)
            await sauverCollection(ouverte); fermerFeuille(); afficher()
        }) : null,
        enCours(l) ? ligne('x', 'Retirer de « En cours »', async () => {
            const avant = { ouvert: l.ouvert, position: l.position, progression: l.progression, page: l.page, pages: l.pages, reste: l.reste }
            Object.assign(l, { ouvert: 0, position: null, progression: 0, page: 0, lu: Date.now() })
            if (choisi === l) choisi = null
            await enregistrer(l); S.bientot(1500); fermerFeuille(); afficher()
            annoncer('Livre remis à zéro, comme jamais ouvert', { duree: 7000, libelle: 'Annuler', action: async () => {
                Object.assign(l, avant, { lu: Date.now() })
                await enregistrer(l); S.bientot(1500); afficher()
            } })
        }) : null,
        ligne('coche', l.fini ? 'Marquer comme non lu' : 'Marquer comme terminé', async () => {
            if (l.fini) Object.assign(l, { fini: false, progression: 0, position: null, ouvert: 0, page: 0 })
            else l.fini = true
            l.lu = Date.now(); S.bientot(1500)
            await enregistrer(l); fermerFeuille(); afficher()
        }),
        l.distant ? null : ligne('envoi', 'Exporter le fichier', () => exporter(l)),
        l.drive && !l.distant ? ligne('nuage', 'Retirer de cet appareil', async () => { await S.retirer(l); fermerFeuille(); annoncer(`Toujours disponible dans ${DRIVES[l.drive.d].nom}`) }) : null,
        ligne('corbeille', l.drive ? 'Supprimer partout' : 'Supprimer de cet appareil', () => {
            const d = feuille('Supprimer ce livre ?')
            d.append(el('p', { class: 'note', style: 'padding:0 0 18px' }, `« ${l.titre} », sa position de lecture, ses signets et ses notes seront effacés ${l.drive ? `de tous tes appareils et de ${DRIVES[l.drive.d].nom}` : 'de cet appareil. Cette action est définitive'}.`),
                el('button', { class: 'plein', style: 'width:100%;background:#c22c14;color:#fff', onclick: async () => {
                    if (l.drive) S.oublierLivre(l)
                    await supprimer(l.id)
                    if (choisi === l) choisi = null
                    livres = livres.filter(x => x !== l)
                    for (const c of collections.filter(c => c.livres.includes(l.id))) {
                        c.livres = c.livres.filter(i => i !== l.id)
                        await sauverCollection(c)
                    }
                    if (urls.has(l.id)) { URL.revokeObjectURL(urls.get(l.id)); urls.delete(l.id) }
                    fermerFeuille(); afficher(); annoncer('Livre supprimé')
                } }, 'Supprimer'))
        }, 'danger')].filter(Boolean))
}
const modifier = l => {
    const c = feuille('Modifier')
    const t = el('input', { class: 'champ', value: l.titre, 'aria-label': 'Titre', placeholder: 'Titre' })
    const a = el('input', { class: 'champ', value: l.auteur, 'aria-label': 'Auteur', placeholder: 'Auteur', style: 'margin:10px 0 18px' })
    c.append(t, a, el('button', { class: 'plein', style: 'width:100%', onclick: async () => {
        l.titre = t.value.trim() || l.titre; l.auteur = a.value.trim()
        await dater(l); fermerFeuille(); afficher()
    } }, 'Enregistrer'))
}
const exporter = async l => {
    const nom = l.format === 'cbz' ? l.nom.replace(/\.[^.]+$/, '.cbz') : l.nom
    const f = new File([await lireFichier(l.id)], nom)
    fermerFeuille()
    if (navigator.canShare?.({ files: [f] })) {
        try { return await navigator.share({ files: [f] }) } catch (e) { if (e.name === 'AbortError') return }
    }
    const u = URL.createObjectURL(f)
    el('a', { href: u, download: nom }).click()
    setTimeout(() => URL.revokeObjectURL(u), 60000)
}

/* ---------- mes drives ---------- */
const recevoir = async l => { for (const x of l) { try { await S.telecharger(x) } catch (e) { return souci(e) } } annoncer(l.length > 1 ? `${l.length} livres disponibles hors ligne` : 'Disponible hors ligne') }
const deposer = l => { for (const x of l) { x.aEnvoyer = true; S.envoyer(x) } }
let panneau = null
const montrerDrives = () => {
    const f = feuille('Mes drives', { fermeture: () => { panneau = null } })
    panneau = f
    remplirDrives()
}
const remplirDrives = () => {
    const f = panneau, L = lies()
    if (!f?.isConnected) return
    f.replaceChildren(el('p', { class: 'note', style: 'padding-top:0' }, 'Les livres que tu lis sont copiés dans ton drive. Ta page, tes signets, tes notes et tes collections te suivent sur tous tes appareils liés.'))
    for (const d of Object.values(DRIVES)) {
        const la = lie(d.id), err = S.etat.erreurs[d.id]
        const statut = !d.configure ? 'À configurer dans config.js' : !la ? 'Non lié' : err?.code === 'reseau' ? 'Hors ligne' : !pret(d.id) || err?.code === 'expire' ? 'À reconnecter'
            : err ? err.texte : ['Lié', compte(d.id)].filter(Boolean).join(' · ')
        const b = !d.configure ? null : !la ? el('button', { class: 'puce', onclick: () => d.connecter() }, 'Lier')
            : !pret(d.id) ? el('button', { class: 'puce', onclick: () => d.connecter() }, 'Reconnecter')
            : el('button', { class: 'puce', onclick: async () => { delier(d.id); await S.quitter(d.id); remplirDrives(); etatNuage(); annoncer(`${d.nom} est délié. Les livres téléchargés restent ici.`) } }, 'Délier')
        f.append(el('div', { class: 'ligne' }, icone('nuage'), el('span', {}, d.nom, el('small', {}, statut)), b))
    }
    if (!L.length) return void f.append(el('a', { class: 'lien', href: 'confidentialite.html', target: '_blank', rel: 'noopener' }, 'Confidentialité'))
    if (L.length > 1) {
        const g = el('div', { class: 'segments', role: 'group' })
        for (const d of L) g.append(el('button', { 'aria-pressed': S.destination() === d.id, onclick: () => { S.O.vers = d.id; S.garderOptions(); remplirDrives() } }, d.nom))
        f.append(el('div', { class: 'reg' }, el('p', {}, 'Envoyer les livres vers'), g))
    }
    const i = el('input', { type: 'checkbox', role: 'switch' })
    i.checked = S.O.auto
    i.addEventListener('change', () => { S.O.auto = i.checked; S.garderOptions() })
    f.append(el('label', { class: 'bascule' }, el('span', {}, 'Envoi automatique', el('small', {}, 'Dès que tu commences un livre')), i))
    const seuls = livres.filter(l => !l.drive && !l.distant), envois = [...S.etat.transferts.values()].filter(t => t.sens === 'envoi').length || livres.some(l => l.aEnvoyer && !l.drive)
    if (seuls.length) f.append(envois ? el('p', { class: 'note' }, `Envoi en cours : il reste ${nb(seuls.filter(l => l.aEnvoyer).length || 1, 'livre')}.`)
        : ligne('nuage', `Envoyer toute ma bibliothèque (${nb(seuls.length, 'livre')}, ${poids(seuls.reduce((s, l) => s + l.taille, 0))})`, () => { deposer(seuls); remplirDrives() }))
    const loin = livres.filter(l => l.distant)
    if (loin.length) f.append(ligne('recevoir', `Tout télécharger ici (${nb(loin.length, 'livre')}, ${poids(loin.reduce((s, l) => s + l.taille, 0))})`, () => { fermerFeuille(); recevoir(loin) }))
    f.append(ligne('sync', S.etat.actif ? 'Synchronisation…' : 'Synchroniser maintenant', () => { S.synchroniser(); S.reprendreEnvois() }))
    if (S.O.derniere) f.append(el('p', { class: 'note' }, `Dernière synchronisation : ${new Date(S.O.derniere).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}`))
    f.append(el('a', { class: 'lien', href: 'confidentialite.html', target: '_blank', rel: 'noopener' }, 'Confidentialité'))
}
const etatNuage = () => {
    const b = $('#b-nuage'), L = lies()
    b.classList.toggle('lie', L.length > 0)
    b.classList.toggle('actif', S.etat.actif || S.etat.transferts.size > 0)
    b.classList.toggle('alerte', L.some(d => !pret(d.id) || (S.etat.erreurs[d.id] && S.etat.erreurs[d.id].code !== 'reseau')))
}
$('#b-nuage').addEventListener('click', montrerDrives)
addEventListener('synchro', () => { etatNuage(); if (!enLecture) enHaut(); remplirDrives() })
let signale = 0
addEventListener('position-ailleurs', ({ detail: d }) => {
    if (d.lu === signale) return
    signale = d.lu
    annoncer('Tu as avancé dans ce livre sur un autre appareil.', { duree: 9000, libelle: 'Y aller', action: async () => (await lecteur()).allerA(d.position) })
})

/* ---------- collections ---------- */
const nouvelId = () => crypto.randomUUID?.() ?? String(Date.now() + Math.random())
// ordre de départ : numéro de tome s'il est dans le fichier, sinon titre
const parTome = (a, b) => (a.serie?.tome ?? Infinity) - (b.serie?.tome ?? Infinity) || alpha(a.titre, b.titre)
const comparerTome = (a, b) => { const x = parTome(a, b); return Number.isNaN(x) ? alpha(a.titre, b.titre) : x }
// sens de lecture d'une collection : appliqué à chacun de ses livres
const orienter = async (l, rtl) => { for (const x of l) if (!!x.rtl !== rtl) { x.rtl = rtl; await dater(x) } }
const ajouterA = async (c, l) => {
    if (c.rtl) await orienter(l, true)
    c.livres.push(...l.filter(x => !c.livres.includes(x.id)).sort(comparerTome).map(x => x.id))
    await sauverCollection(c)
}
const nommer = (c, premiers = []) => {
    const f = feuille(c ? 'Renommer la collection' : 'Nouvelle collection')
    const serie = premiers[0]?.serie?.nom ?? ''
    const n = el('input', { class: 'champ', value: c?.nom ?? serie, placeholder: 'Harry Potter', 'aria-label': 'Nom de la collection', enterkeyhint: 'done' })
    const valider = async () => {
        const nom = n.value.trim()
        if (!nom) return n.focus()
        if (c) { c.nom = nom; await sauverCollection(c); fermerFeuille(); return afficher() }
        const x = { id: nouvelId(), nom, livres: [] }
        collections.push(x)
        await ajouterA(x, premiers)
        fermerFeuille()
        P.onglet = 'collections'; reglages.ecrire('marge-biblio', P); onglets()
        entrer(x)
        if (!premiers.length && livres.length) remplir(x)
    }
    n.addEventListener('keydown', e => { if (e.key === 'Enter') valider() })
    f.append(n, el('button', { class: 'plein', style: 'width:100%;margin-top:16px', onclick: valider }, c ? 'Enregistrer' : 'Créer'))
    n.focus()
}
const vignette = l => { const v = couverture(l); v.classList.add('mini'); return v }
// choisir des livres de la bibliothèque pour une collection
const remplir = c => {
    const f = feuille(`Ajouter à « ${c.nom} »`)
    const choisis = new Set()
    const q = el('input', { class: 'champ', type: 'search', placeholder: 'Titre ou auteur', 'aria-label': 'Titre ou auteur' })
    const liste = el('div')
    const bouton = el('button', { class: 'plein colle', onclick: async () => {
        await ajouterA(c, [...choisis].map(livreDe)); fermerFeuille(); afficher()
    } })
    const maj = () => { bouton.disabled = !choisis.size; bouton.textContent = choisis.size ? `Ajouter ${nb(choisis.size, 'livre')}` : 'Choisis des livres' }
    const montrer = () => {
        const s = sansAccent(q.value.trim())
        const l = livres.filter(x => !c.livres.includes(x.id) && (!s || sansAccent(`${x.titre} ${x.auteur} ${x.serie?.nom ?? ''}`).includes(s))).sort(TRIS.titre[1])
        liste.replaceChildren(...l.map(x => {
            const b = el('button', { class: 'ligne choix', 'aria-pressed': choisis.has(x.id), onclick: () => {
                choisis.has(x.id) ? choisis.delete(x.id) : choisis.add(x.id)
                b.setAttribute('aria-pressed', choisis.has(x.id)); maj()
            } }, vignette(x), el('span', {}, x.titre, el('small', {}, x.auteur)), el('i', { class: 'rond-choix' }, icone('coche')))
            return b
        }))
        if (!l.length) liste.append(el('p', { class: 'note' }, s ? 'Aucun livre ne correspond.' : 'Tous tes livres sont déjà dans cette collection.'))
    }
    q.addEventListener('input', montrer)
    montrer(); maj()
    f.append(ligne('plus', 'Importer de nouveaux fichiers', () => { fermerFeuille(); choisir(c) }), q, liste, bouton)
}
// ranger un livre dans une ou plusieurs collections
const classer = l => {
    const f = feuille('Collections')
    for (const c of [...collections].sort((a, b) => alpha(a.nom, b.nom))) {
        const b = el('button', { class: 'ligne choix', 'aria-pressed': c.livres.includes(l.id), onclick: async () => {
            if (c.livres.includes(l.id)) { c.livres = c.livres.filter(i => i !== l.id); await sauverCollection(c) }
            else await ajouterA(c, [l])
            b.setAttribute('aria-pressed', c.livres.includes(l.id)); compteur.textContent = nb(contenuDe(c).length, 'livre'); afficher()
        } })
        const compteur = el('small', {}, nb(contenuDe(c).length, 'livre'))
        b.append(el('span', {}, c.nom, compteur), el('i', { class: 'rond-choix' }, icone('coche')))
        f.append(b)
    }
    f.append(ligne('plus', 'Nouvelle collection', () => nommer(null, [l])))
}
const optionsCollection = c => {
    const f = feuille(c.nom)
    const loin = contenuDe(c).filter(l => l.distant), seuls = contenuDe(c).filter(l => !l.drive && !l.distant)
    f.append(...[ligne('liste', 'Changer l’ordre', () => reordonner(c.nom, contenuDe(c), async ids => { c.livres = [...ids, ...c.livres.filter(i => !ids.includes(i))]; await sauverCollection(c); afficher() })),
        bascule('Lecture de droite à gauche', 'S’applique à tous ses livres', !!c.rtl, async v => {
            c.rtl = v
            await sauverCollection(c); await orienter(contenuDe(c), v)
        }),
        ligne('plus', 'Ajouter des livres', () => remplir(c)),
        loin.length ? ligne('recevoir', `Télécharger pour lire hors ligne (${nb(loin.length, 'livre')})`, () => { fermerFeuille(); recevoir(loin) }) : null,
        seuls.length && lies().length ? ligne('nuage', `Envoyer dans mon drive (${nb(seuls.length, 'livre')})`, () => { fermerFeuille(); deposer(seuls) }) : null,
        ligne('crayon', 'Renommer', () => nommer(c)),
        ligne('corbeille', 'Supprimer la collection', async () => {
            S.oublierCollection(c)
            await supprimerCollection(c.id)
            collections = collections.filter(x => x !== c)
            if (ouverte === c) ouverte = null
            fermerFeuille(); afficher()
            annoncer('Collection supprimée. Tes livres sont toujours là.', { libelle: 'Annuler', action: async () => { S.reprendreCollection(c); collections.push(c); await sauverCollection(c); afficher() } })
        }, 'danger')].filter(Boolean))
}

/* ---------- changer l'ordre en glissant ---------- */
const reordonner = (titre, liste, sauver) => {
    const f = feuille(titre)
    const zone = el('div', { class: 'ordre' })
    const enregistrerOrdre = () => {
        [...zone.children].forEach((r, i) => r.querySelector('.num').textContent = i + 1)
        sauver([...zone.children].map(r => r.dataset.id))
    }
    const ranger = comparer => { zone.replaceChildren(...[...zone.children].sort((a, b) => comparer(livreDe(a.dataset.id), livreDe(b.dataset.id)))); enregistrerOrdre() }
    const rangee = (l, i) => {
        const poignee = el('button', { class: 'poignee', 'aria-label': `Déplacer ${l.titre}. Flèches haut et bas pour changer de place.` }, icone('poignee'))
        const r = el('div', { class: 'ligne', 'data-id': l.id }, el('b', { class: 'num' }, String(i + 1)), vignette(l), el('span', {}, l.titre, el('small', {}, l.auteur)), poignee)
        poignee.addEventListener('keydown', e => {
            const v = e.key === 'ArrowUp' ? r.previousElementSibling : e.key === 'ArrowDown' ? r.nextElementSibling : null
            if (!v) return
            e.preventDefault()
            e.key === 'ArrowUp' ? v.before(r) : v.after(r)
            poignee.focus(); enregistrerOrdre()
        })
        poignee.addEventListener('pointerdown', e => {
            e.preventDefault()
            if (zone.querySelector('.tenu')) return
            let y = e.clientY, boucle
            const base = r.offsetTop, y0 = e.clientY + f.scrollTop, doigt = e.pointerId
            r.classList.add('tenu')
            const suivre = () => {
                const bord = f.getBoundingClientRect()
                // plus on approche du bord, plus la liste défile vite
                const haut_ = bord.top + 70 - y, bas_ = y - (bord.bottom - 70)
                if (haut_ > 0) f.scrollTop -= Math.min(24, 3 + haut_ / 4)
                else if (bas_ > 0) f.scrollTop += Math.min(24, 3 + bas_ / 4)
                const haut = Math.max(-10, Math.min(zone.offsetHeight - r.offsetHeight + 10, base + y + f.scrollTop - y0)), milieu = haut + r.offsetHeight / 2
                // on déplace les voisins, jamais la rangée tenue : sinon le navigateur interrompt le geste
                for (let p; (p = r.previousElementSibling) && milieu < p.offsetTop + p.offsetHeight / 2;) glisser(p, () => r.after(p))
                for (let n; (n = r.nextElementSibling) && milieu > n.offsetTop + n.offsetHeight / 2;) glisser(n, () => r.before(n))
                r.style.transform = `translateY(${haut - r.offsetTop}px)`
                boucle = requestAnimationFrame(suivre)
            }
            const bouger = ev => { if (ev.pointerId === doigt) y = ev.clientY }
            const fin = ev => {
                if (ev.pointerId !== doigt) return
                cancelAnimationFrame(boucle)
                document.removeEventListener('pointermove', bouger)
                document.removeEventListener('pointerup', fin)
                document.removeEventListener('pointercancel', fin)
                r.classList.remove('tenu'); r.style.transform = ''
                enregistrerOrdre()
            }
            document.addEventListener('pointermove', bouger)
            document.addEventListener('pointerup', fin)
            document.addEventListener('pointercancel', fin)
            suivre()
        })
        return r
    }
    const glisser = (voisin, deplacer) => {
        const a = voisin.offsetTop
        deplacer()
        voisin.animate([{ transform: `translateY(${a - voisin.offsetTop}px)` }, { transform: 'none' }], { duration: 180, easing: 'ease-out' })
    }
    zone.append(...liste.map(rangee))
    f.append(el('div', { class: 'puces' }, el('button', { onclick: () => ranger(TRIS.titre[1]) }, 'Ranger par titre'),
        liste.some(l => l.serie?.tome != null) ? el('button', { onclick: () => ranger(comparerTome) }, 'Ranger par tome') : null),
    el('p', { class: 'note', style: 'padding-top:4px' }, 'Fais glisser la poignée à droite pour déplacer un livre.'), zone)
}
const poserOrdre = async o => { ordre = o.livres; ordreMaj = o.maj; await enregistrerCollection({ id: '_ordre', ...o }) }
const monOrdre = () => reordonner('Mon ordre', [...livres].sort(TRIS[P.tri][1]), async ids => {
    P.tri = 'perso'; reglages.ecrire('marge-biblio', P)
    await poserOrdre({ livres: ids, maj: Date.now() }); S.bientot(1500); afficher()
})

/* ---------- barre ---------- */
const placerLentille = () => {
    const b = $('#onglets [aria-pressed="true"]')
    $('#onglets').style.setProperty('--x', `${b.offsetLeft}px`)
    $('#onglets').style.setProperty('--l', `${b.offsetWidth}px`)
}
$('#onglets').addEventListener('click', e => {
    const b = e.target.closest('button')
    if (!b) return
    P.onglet = b.dataset.onglet
    ouverte = choisi = null
    reglages.ecrire('marge-biblio', P)
    onglets(); afficher(); scrollTo({ top: 0 })
})
$('#filtres').addEventListener('click', e => {
    const b = e.target.closest('button')
    if (!b) return
    P.filtre = b.dataset.filtre; choisi = null
    reglages.ecrire('marge-biblio', P); afficher()
})
const onglets = () => { for (const x of $('#onglets').querySelectorAll('button')) x.setAttribute('aria-pressed', x.dataset.onglet === P.onglet) }
$('#b-parent').addEventListener('click', () => { ouverte = choisi = null; chercher(false); scrollTo({ top: 0 }) })
const chercher = la => {
    document.body.classList.toggle('cherche', la)
    $('#q').tabIndex = $('#b-fin-recherche').tabIndex = la ? 0 : -1
    if (la) $('#q').focus()
    else { $('#q').value = requete = ''; $('#q').blur(); afficher() }
}
$('#b-loupe').addEventListener('click', () => chercher(true))
$('#b-fin-recherche').addEventListener('click', () => chercher(false))
$('#q').addEventListener('input', e => { requete = e.target.value; choisi = null; afficher() })
$('#q').addEventListener('keydown', e => { if (e.key === 'Escape') chercher(false); if (e.key === 'Enter') e.target.blur() })
$('#b-ajout').addEventListener('click', () => ouverte ? remplir(ouverte) : P.onglet === 'collections' ? nommer() : choisir())
$('#b-tri').addEventListener('click', async () => {
    if (ouverte) return optionsCollection(ouverte)
    const c = feuille('Trier par')
    for (const cle of ['recent', 'ajout', 'titre', 'auteur', 'perso']) {
        const b = el('button', { class: 'ligne', onclick: () => {
            if (cle === 'perso' && !ordre.length) return monOrdre()
            P.tri = cle; reglages.ecrire('marge-biblio', P); fermerFeuille(); afficher()
        } }, el('span', {}, TRIS[cle][0]))
        if (P.tri === cle) b.setAttribute('aria-current', 'true')
        c.append(b)
    }
    if (livres.length > 1) c.append(ligne('poignee', 'Changer mon ordre', monOrdre))
    const total = livres.filter(l => !l.distant).reduce((s, l) => s + l.taille, 0) / 1048576
    c.append(el('p', { class: 'note' }, `${livres.length} livre${livres.length > 1 ? 's' : ''}, ${total < 1024 ? `${Math.round(total)} Mo` : `${(total / 1024).toFixed(1).replace('.', ',')} Go`} sur cet appareil. Supprimer l’app efface ce qui n’est pas dans un drive : garde une copie de tes fichiers.`))
})
addEventListener('scroll', () => document.body.classList.toggle('defile', scrollY > 24), { passive: true })
addEventListener('resize', placerLentille)

/* ---------- démarrage ---------- */
onglets()
addEventListener('base-bloquee', () => annoncer('Ferme les autres onglets de Super Book pour terminer la mise à jour.', { duree: 0 }))
try {
    livres = await tousLesLivres()
    const c = await toutesLesCollections()
    const o = c.find(x => x.id === '_ordre')
    ordre = o?.livres ?? []; ordreMaj = o?.maj ?? 0
    collections = c.filter(x => x.id !== '_ordre')
}
catch (e) { console.error(e); annoncer('Le stockage est bloqué. Quitte la navigation privée pour garder tes livres.', { duree: 0 }) }
afficher()
S.demarrer({ get livres() { return livres }, get collections() { return collections },
    ordre: o => o ? poserOrdre(o) : { livres: ordre, maj: ordreMaj }, changer: () => { if (!enLecture) afficher(); else S.etat.aRafraichir = true } }, () => enLecture)
retourConnexion().then(id => {
    if (id) { if (!lies().some(d => d.id === S.O.vers)) { S.O.vers = id; S.garderOptions() } annoncer(`${DRIVES[id].nom} est lié`); montrerDrives() }
}).catch(souci).then(() => {
    etatNuage()
    if (!lies().length) return
    if (navigator.onLine && lies().some(d => !pret(d.id))) demanderReconnexion()
    S.synchroniser().then(S.reprendreEnvois)
})

if ('serviceWorker' in navigator && isSecureContext) {
    const avait = !!navigator.serviceWorker.controller
    const reg = await navigator.serviceWorker.register('sw.js').catch(e => { console.error(e) })
    const guetter = w => w?.addEventListener('statechange', () => {
        if (w.state === 'installed' && avait) annoncer('Une nouvelle version est prête.', { duree: 0, libelle: 'Mettre à jour', action: () => w.postMessage('activer') })
        if (w.state === 'activated' && !avait) annoncer('Prête à fonctionner hors ligne')
    })
    guetter(reg?.installing)
    reg?.addEventListener('updatefound', () => guetter(reg.installing))
    let recharge = false
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (avait && !recharge) { recharge = true; location.reload() } })
}
