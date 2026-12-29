// Bibliothèque : import, tri, filtres, recherche.
import { tousLesLivres, ajouter, enregistrer, supprimer, lireFichier, reglages } from './stockage.js'
import { $, el, icone, feuille, fermerFeuille, annoncer } from './outils.js'

const P = reglages.lire('marge-biblio', { tri: 'recent', filtre: 'tous' })
let livres = [], requete = ''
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

const lire = async l => {
    try { (await lecteur()).ouvrir(l, afficher) }
    catch (e) { console.error(e); annoncer('La liseuse n’a pas pu se charger. Reconnecte-toi une fois puis réessaie.') }
}

const afficher = () => {
    const q = sansAccent(requete.trim())
    const liste = livres
        .filter(l => P.filtre === 'tous' || (P.filtre === 'cours' ? enCours(l) : l.fini))
        .filter(l => !q || sansAccent(`${l.titre} ${l.auteur}`).includes(q))
        .sort(TRIS[P.tri][1])
    const grille = $('#grille')
    grille.replaceChildren(...liste.map(l => {
        const c = couverture(l)
        if (l.fini) c.append(el('span', { class: 'ruban' }, icone('coche')))
        else if (l.progression >= .01) c.append(el('span', { class: 'ruban' }, `${Math.round(l.progression * 100)}%`))
        const legende = el('span', { class: 'legende' }, el('b', {}, l.titre), el('small', {}, l.auteur || l.format.toUpperCase()))
        return el('article', { class: 'livre' },
            el('button', { onclick: () => lire(l) }, c, legende),
            el('button', { class: 'plus', 'aria-label': `Options pour ${l.titre}`, onclick: () => options(l) }, icone('points')))
    }))
    for (const a of grille.children) a.style.setProperty('--h-legende', `${a.querySelector('.legende').offsetHeight + 7}px`)

    const recent = livres.filter(enCours).sort((a, b) => b.ouvert - a.ouvert)[0]
    const R = $('#reprendre')
    R.hidden = !recent || P.filtre !== 'tous' || !!q
    if (!R.hidden) R.replaceChildren(el('button', { class: 'verre carte', onclick: () => lire(recent) }, couverture(recent),
        el('span', {}, el('small', {}, 'Reprendre'), el('strong', {}, recent.titre), el('small', {}, recent.auteur),
            el('span', { class: 'jauge' }, el('i', { style: `width:${recent.progression * 100}%` })),
            el('small', {}, [`${Math.round(recent.progression * 100)} %`, reste(recent.reste)].filter(Boolean).join(' · ')))))
    ambiance(recent ?? livres.filter(l => l.couverture).sort(TRIS.recent[1])[0])

    const V = $('#vide')
    V.hidden = liste.length > 0
    $('#barre').hidden = !livres.length
    if (!V.hidden) V.replaceChildren(livres.length
        ? el('p', {}, q ? `Aucun livre ne correspond à « ${requete.trim()} ».` : P.filtre === 'cours' ? 'Aucune lecture en cours.' : 'Aucun livre terminé pour l’instant.')
        : el('div', { class: 'verre' }, el('h2', {}, 'Ajoute ton premier livre'),
            el('p', {}, 'EPUB, AZW3, MOBI, PDF, CBZ, CBR, FB2 ou TXT. Tes fichiers restent sur cet appareil.'),
            el('button', { class: 'plein', onclick: choisir }, icone('plus'), 'Choisir des fichiers')))
    placerLentille()
}

/* ---------- import ---------- */
const choisir = () => $('#fichiers').click()
// pas d'attribut « accept » : iOS grise les extensions qu'il ne connaît pas, dont .azw3
$('#fichiers').addEventListener('change', e => { importer([...e.target.files]); e.target.value = '' })
let occupe = false
const importer = async fichiers => {
    if (!fichiers.length) return
    if (occupe) return annoncer('Un import est déjà en cours.')
    occupe = true
    const erreurs = []
    let ok = 0, deja = 0
    try {
        const { preparer, ErreurLivre } = await import('./formats.js')
        navigator.storage?.persist?.().catch(() => {})
        for (const [i, f] of fichiers.entries()) {
            annoncer(fichiers.length > 1 ? `Import ${i + 1} sur ${fichiers.length}…` : `Import de « ${f.name} »…`, { duree: 0 })
            if (livres.some(l => l.nom === f.name && l.taille === f.size)) { deja++; continue }
            try {
                const { fiche, blob } = await preparer(f)
                await ajouter(fiche, blob)
                livres.push(fiche)
                ok++
                afficher()
            } catch (e) {
                console.error(e)
                erreurs.push([f.name, e instanceof ErreurLivre ? e.message
                    : e?.name === 'QuotaExceededError' ? 'Il n’y a plus assez de place sur l’appareil.' : 'Le fichier n’a pas pu être enregistré.'])
            }
        }
        if (erreurs.length) {
            $('#annonce').hidden = true
            const c = feuille(erreurs.length > 1 ? `${erreurs.length} fichiers non ajoutés` : 'Fichier non ajouté')
            for (const [n, m] of erreurs) c.append(el('div', { class: 'ligne' }, el('span', {}, n, el('small', {}, m))))
        } else annoncer(ok ? `${ok} livre${ok > 1 ? 's' : ''} ajouté${ok > 1 ? 's' : ''}` : deja > 1 ? 'Ces livres sont déjà dans ta bibliothèque' : 'Ce livre est déjà dans ta bibliothèque')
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
    const mo = (l.taille / 1048576).toFixed(1).replace('.', ',')
    c.append(el('p', { class: 'note', style: 'padding-top:0' }, [l.auteur, l.nom.split('.').pop().toUpperCase(), `${mo} Mo`].filter(Boolean).join(' · ')),
        ligne('crayon', 'Modifier le titre et l’auteur', () => modifier(l)),
        ligne('coche', l.fini ? 'Marquer comme non lu' : 'Marquer comme terminé', async () => {
            if (l.fini) Object.assign(l, { fini: false, progression: 0, position: null, ouvert: 0 })
            else l.fini = true
            await enregistrer(l); fermerFeuille(); afficher()
        }),
        ligne('envoi', 'Exporter le fichier', () => exporter(l)),
        ligne('corbeille', 'Supprimer de cet appareil', () => {
            const d = feuille('Supprimer ce livre ?')
            d.append(el('p', { class: 'note', style: 'padding:0 0 18px' }, `« ${l.titre} », sa position de lecture et ses signets seront effacés de cet appareil. Cette action est définitive.`),
                el('button', { class: 'plein', style: 'width:100%;background:#c22c14;color:#fff', onclick: async () => {
                    await supprimer(l.id)
                    livres = livres.filter(x => x !== l)
                    if (urls.has(l.id)) { URL.revokeObjectURL(urls.get(l.id)); urls.delete(l.id) }
                    fermerFeuille(); afficher(); annoncer('Livre supprimé')
                } }, 'Supprimer'))
        }, 'danger'))
}
const modifier = l => {
    const c = feuille('Modifier')
    const t = el('input', { class: 'champ', value: l.titre, 'aria-label': 'Titre', placeholder: 'Titre' })
    const a = el('input', { class: 'champ', value: l.auteur, 'aria-label': 'Auteur', placeholder: 'Auteur', style: 'margin:10px 0 18px' })
    c.append(t, a, el('button', { class: 'plein', style: 'width:100%', onclick: async () => {
        l.titre = t.value.trim() || l.titre; l.auteur = a.value.trim()
        await enregistrer(l); fermerFeuille(); afficher()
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

/* ---------- barre ---------- */
const placerLentille = () => {
    const b = $('#onglets [aria-pressed="true"]')
    $('#onglets').style.setProperty('--x', `${b.offsetLeft}px`)
    $('#onglets').style.setProperty('--l', `${b.offsetWidth}px`)
}
$('#onglets').addEventListener('click', e => {
    const b = e.target.closest('button')
    if (!b) return
    P.filtre = b.dataset.filtre
    reglages.ecrire('marge-biblio', P)
    onglets(); afficher(); scrollTo({ top: 0 })
})
const onglets = () => { for (const x of $('#onglets').querySelectorAll('button')) x.setAttribute('aria-pressed', x.dataset.filtre === P.filtre) }
const chercher = la => {
    document.body.classList.toggle('cherche', la)
    $('#q').tabIndex = $('#b-fin-recherche').tabIndex = la ? 0 : -1
    if (la) $('#q').focus()
    else { $('#q').value = requete = ''; $('#q').blur(); afficher() }
}
$('#b-loupe').addEventListener('click', () => chercher(true))
$('#b-fin-recherche').addEventListener('click', () => chercher(false))
$('#q').addEventListener('input', e => { requete = e.target.value; afficher() })
$('#q').addEventListener('keydown', e => { if (e.key === 'Escape') chercher(false); if (e.key === 'Enter') e.target.blur() })
$('#b-ajout').addEventListener('click', choisir)
$('#b-tri').addEventListener('click', async () => {
    const c = feuille('Trier par')
    for (const [cle, [nom]] of Object.entries(TRIS)) {
        const b = el('button', { class: 'ligne', onclick: () => { P.tri = cle; reglages.ecrire('marge-biblio', P); fermerFeuille(); afficher() } }, el('span', {}, nom))
        if (P.tri === cle) b.setAttribute('aria-current', 'true')
        c.append(b)
    }
    const total = livres.reduce((s, l) => s + l.taille, 0) / 1048576
    c.append(el('p', { class: 'note' }, `${livres.length} livre${livres.length > 1 ? 's' : ''}, ${total < 1024 ? `${Math.round(total)} Mo` : `${(total / 1024).toFixed(1).replace('.', ',')} Go`} sur cet appareil. Garde une copie de tes fichiers : supprimer l’app les efface.`))
})
addEventListener('scroll', () => document.body.classList.toggle('defile', scrollY > 24), { passive: true })
addEventListener('resize', placerLentille)

/* ---------- démarrage ---------- */
onglets()
try { livres = await tousLesLivres() }
catch (e) { console.error(e); annoncer('Le stockage est bloqué. Quitte la navigation privée pour garder tes livres.', { duree: 0 }) }
afficher()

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
