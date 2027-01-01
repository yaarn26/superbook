// Synchronisation : chaque drive contient les livres et un petit fichier super-book.json
// (position, signets, collections). Pour chaque information, la version la plus récente gagne.
import { DRIVES, lies, lie, pret, ErreurDrive } from './drives.js'
import { enregistrer, ajouter, supprimer, lireFichier, enregistrerCollection, supprimerCollection, garderFichier, reglages } from './stockage.js'

export const O = reglages.lire('superbook-synchro', { auto: true, vers: '', derniere: 0 })
export const garderOptions = () => reglages.ecrire('superbook-synchro', O)
const tombes = reglages.lire('superbook-tombes', { livres: {}, collections: {} })
const garderTombes = () => reglages.ecrire('superbook-tombes', tombes)
export const cle = l => l.cle ?? `${l.nom}|${l.taille}`

// monde : accès aux données de app.js { livres, collections, ordre(), ordre(x), changer() }
let monde, ouvert = () => null
export const etat = { actif: false, erreurs: {}, transferts: new Map() }
const signaler = () => dispatchEvent(new Event('synchro'))
export const demarrer = (m, livreOuvert) => { monde = m; ouvert = livreOuvert }
export const destination = () => lie(O.vers) ? O.vers : lies()[0]?.id ?? ''

const POS = ['position', 'progression', 'page', 'pages', 'fini', 'reste', 'ouvert', 'lu']
const META = ['titre', 'auteur', 'rtl', 'double', 'maj']
const prendre = (vers, de, champs) => { for (const c of champs) if (de[c] !== undefined) vers[c] = de[c] }
// surlignages et notes : réunis un par un, pour ne rien perdre si deux appareils en ajoutent
const fusionnerNotes = (a, b) => {
    let change = false
    for (const n of b.notes ?? []) {
        const i = (a.notes ??= []).findIndex(x => x.id === n.id)
        if (i < 0) a.notes.push(structuredClone(n))
        else if ((n.maj ?? 0) > (a.notes[i].maj ?? 0)) a.notes[i] = structuredClone(n)
        else continue
        change = true
    }
    return change
}
const fusionner = (a, b) => { // a reçoit ce qui est plus récent dans b
    let change = false
    for (const [t, champs] of [['lu', POS], ['maj', META], ['majSignets', ['signets', 'majSignets']]])
        if ((b[t] ?? 0) > (a[t] ?? 0)) { prendre(a, b, champs); change = true }
    return fusionnerNotes(a, b) || change
}
const versId = (k, parCle) => parCle.get(k)?.id ?? `cle:${k}`
const versCle = (id, parId) => id.startsWith('cle:') ? id.slice(4) : parId.has(id) ? cle(parId.get(id)) : null

const unDrive = async d => {
    const lu = await d.lireEtat()
    const e = { v: 1, livres: {}, collections: {}, ordre: { maj: 0, livres: [] }, ...structuredClone(lu ?? {}) }
    const livres = monde.livres
    const parCle = new Map(livres.map(l => [cle(l), l]))
    let change = false

    // suppressions demandées sur cet appareil
    for (const [k, t] of Object.entries(tombes.livres)) {
        const r = e.livres[k]
        if (!r || r.supprime || (r.lu ?? 0) > t.quand) continue
        for (const f of [r.fichier, r.couv]) if (f) await d.effacer(f).catch(x => { if (x.code !== 'absent') throw x })
        e.livres[k] = { supprime: t.quand }
    }
    for (const [k, r] of Object.entries(e.livres)) {
        let l = parCle.get(k)
        if (r.supprime) {
            if (l?.drive?.d === d.id) {
                if ((l.drive.quand ?? 0) > r.supprime) { e.livres[k] = {}; continue } // renvoyé depuis
                if ((l.lu ?? 0) > r.supprime || ouvert() === l) { l.drive = null; if (l.distant) continue; await enregistrer(l) }
                else { livres.splice(livres.indexOf(l), 1); parCle.delete(k); await supprimer(l.id) }
                change = true
            }
            continue
        }
        if (tombes.livres[k]?.quand > (r.lu ?? 0)) continue
        if (!l) { // livre venu d'un autre appareil
            l = { id: crypto.randomUUID?.() ?? String(Date.now() + Math.random()), cle: k, distant: true, couverture: null, signets: [], ouvert: 0, progression: 0, position: null, inverse: false,
                nom: r.nom, taille: r.taille, format: r.format, serie: r.serie, ajout: r.ajout ?? Date.now(), titre: r.titre, auteur: r.auteur, rtl: r.rtl, double: r.double,
                drive: { d: d.id, fichier: r.fichier, couv: r.couv, quand: r.quand } }
            fusionner(l, r)
            livres.push(l); parCle.set(k, l)
            await enregistrer(l); change = true
            continue
        }
        if (!l.drive && r.fichier) { l.drive = { d: d.id, fichier: r.fichier, couv: r.couv, quand: r.quand }; await enregistrer(l); change = true }
        if (ouvert() === l) {
            if (fusionnerNotes(l, r)) { await enregistrer(l); dispatchEvent(new Event('notes-changees')) }
            if ((r.majSignets ?? 0) > (l.majSignets ?? 0)) { prendre(l, r, ['signets', 'majSignets']); await enregistrer(l) }
            // en pleine lecture : on ne déplace pas le lecteur, on propose
            if ((r.lu ?? 0) > (l.lu ?? 0) && r.position !== l.position)
                dispatchEvent(new CustomEvent('position-ailleurs', { detail: { position: r.position, page: r.page, lu: r.lu } }))
        } else if (fusionner(l, r)) { await enregistrer(l); change = true }
    }
    for (const l of livres) {
        if (l.drive?.d !== d.id || e.livres[cle(l)]?.supprime) continue
        const r = e.livres[cle(l)] ??= {}
        for (const c of ['nom', 'taille', 'format', 'serie', 'ajout']) r[c] ??= l[c]
        r.quand = Math.max(l.drive.quand ?? 0, r.quand ?? 0)
        r.fichier = l.drive.fichier ?? r.fichier; r.couv = l.drive.couv ?? r.couv
        if (r.titre === undefined) prendre(r, l, META)
        fusionner(r, l)
    }

    // collections et ordre : présents dans tous les drives liés
    const parId = new Map(livres.map(l => [l.id, l]))
    for (const [id, quand] of Object.entries(tombes.collections)) if ((e.collections[id]?.maj ?? 0) <= quand) e.collections[id] = { supprime: true, maj: quand }
    for (const [id, r] of Object.entries(e.collections)) {
        const i = monde.collections.findIndex(c => c.id === id), c = monde.collections[i]
        if ((r.maj ?? 0) <= (c?.maj ?? (tombes.collections[id] ?? -1))) continue
        if (r.supprime) { if (c) { monde.collections.splice(i, 1); await supprimerCollection(id); change = true } continue }
        const n = c ?? { id }, rtl = r.rtl ?? !!n.rtl, sens = rtl !== !!n.rtl
        Object.assign(n, { nom: r.nom, maj: r.maj, rtl, livres: r.livres.map(k => versId(k, parCle)) })
        // sens de lecture changé pour toute la collection sur un autre appareil
        if (sens) for (const x of livres) if (n.livres.includes(x.id) && ouvert() !== x && !!x.rtl !== n.rtl) { x.rtl = n.rtl; await enregistrer(x) }
        if (!c) monde.collections.push(n)
        await enregistrerCollection(n); change = true
    }
    for (const c of monde.collections) {
        // un livre inconnu hier peut être arrivé depuis
        c.livres = c.livres.map(x => x.startsWith('cle:') ? versId(x.slice(4), parCle) : x)
        if ((e.collections[c.id]?.maj ?? -1) < (c.maj ?? 0)) e.collections[c.id] = { nom: c.nom, maj: c.maj ?? 0, rtl: !!c.rtl, livres: c.livres.map(x => versCle(x, parId)).filter(Boolean) }
    }
    const o = monde.ordre()
    if ((e.ordre.maj ?? 0) > (o.maj ?? 0)) { await monde.ordre({ maj: e.ordre.maj, livres: e.ordre.livres.map(k => versId(k, parCle)) }); change = true }
    else if ((o.maj ?? 0) > (e.ordre.maj ?? 0)) e.ordre = { maj: o.maj, livres: o.livres.map(x => versCle(x, parId)).filter(Boolean) }

    if (JSON.stringify(e) !== JSON.stringify(lu)) await d.ecrireEtat(e)
    if (change) monde.changer()

    // couvertures manquantes, après l'affichage
    for (const l of livres.filter(l => l.drive?.d === d.id && !l.couverture && l.drive.couv && !l.sansCouv)) {
        try { l.couverture = await d.recevoir(l.drive.couv); await enregistrer(l); monde.changer() }
        catch (x) { if (x.code !== 'absent') throw x; l.sansCouv = true }
    }
}

let file = Promise.resolve(), prevu
const enFile = f => file = file.then(f, f)
export const synchroniser = () => enFile(async () => {
    if (!monde || !lies().length || !navigator.onLine) return
    etat.actif = true; signaler()
    for (const d of lies()) {
        try {
            if (!pret(d.id)) throw new ErreurDrive('Connexion expirée', 'expire')
            await unDrive(d)
            delete etat.erreurs[d.id]
            O.derniere = Date.now(); garderOptions()
        } catch (e) { if (!(e instanceof ErreurDrive)) console.error(e); etat.erreurs[d.id] = { code: e.code ?? 'autre', texte: e instanceof ErreurDrive ? e.message : 'La synchronisation a échoué.' } }
    }
    etat.actif = false; signaler()
})
export const bientot = (ms = 4000) => { if (!lies().length) return; clearTimeout(prevu); prevu = setTimeout(synchroniser, ms) }

/* ---------- fichiers ---------- */
const suivre = (l, sens) => {
    const t = { sens, part: 0 }
    etat.transferts.set(l.id, t); signaler()
    let dernier = 0
    return p => { t.part = p; if (Date.now() - dernier > 150) { dernier = Date.now(); signaler() } }
}
export const envoyer = (l, id = destination()) => enFile(async () => {
    if (!id || l.drive || l.distant || etat.transferts.has(l.id) || !navigator.onLine) return
    const suivi = suivre(l, 'envoi'), d = DRIVES[id]
    try {
        if (!pret(id)) throw new ErreurDrive('Connexion expirée', 'expire')
        // déjà déposé par un autre appareil ?
        const r = (await d.lireEtat())?.livres?.[cle(l)]
        if (r?.fichier && !r.supprime) l.drive = { d: id, fichier: r.fichier, couv: r.couv, quand: r.quand }
        else {
            const blob = await lireFichier(l.id)
            const nom = l.format === 'cbz' ? l.nom.replace(/\.[^.]+$/, '.cbz') : l.nom
            const fichier = await d.envoyer(nom, blob, suivi)
            const couv = l.couverture ? await d.envoyer(`${l.titre}.jpg`, l.couverture, null, 'Couvertures') : undefined
            l.drive = { d: id, fichier, couv, quand: Date.now() }
        }
        if (!monde.livres.includes(l)) return // supprimé pendant l'envoi
        delete tombes.livres[cle(l)]; garderTombes()
        l.aEnvoyer = false
        await enregistrer(l)
        delete etat.erreurs[id]
        bientot(300)
    } catch (e) {
        if (!(e instanceof ErreurDrive)) console.error(e)
        l.aEnvoyer = true; await enregistrer(l).catch(() => {})
        etat.erreurs[id] = { code: e.code ?? 'autre', texte: e instanceof ErreurDrive ? e.message : 'L’envoi a échoué.' }
    } finally { etat.transferts.delete(l.id); signaler(); monde.changer() }
})
export const reprendreEnvois = () => { if (navigator.onLine && pret(destination())) for (const l of monde.livres) if (l.aEnvoyer && !l.drive) envoyer(l) }

export const telecharger = async l => {
    if (!l.distant) return
    const enCours = etat.transferts.get(l.id)
    if (enCours) return enCours.promesse
    const suivi = suivre(l, 'reception'), t = etat.transferts.get(l.id)
    t.promesse = (async () => {
        try {
            if (!navigator.onLine) throw new ErreurDrive('Ce livre n’est pas sur cet appareil. Connecte-toi à internet pour le télécharger.', 'reseau')
            if (!pret(l.drive?.d)) throw new ErreurDrive('Connexion expirée', 'expire')
            const blob = await DRIVES[l.drive.d].recevoir(l.drive.fichier, suivi)
            l.distant = false
            try { await ajouter(l, blob) } catch (e) { l.distant = true; throw e }
        } finally { etat.transferts.delete(l.id); signaler(); monde.changer() }
    })()
    return t.promesse
}
export const retirer = async l => { // garde la fiche, libère la place
    l.distant = true
    await garderFichier(l, null); monde.changer()
}
// délier : les livres téléchargés restent, les autres quittent cet appareil (ils reviendront en reliant)
export const quitter = async id => {
    for (const l of monde.livres.filter(l => l.drive?.d === id)) {
        l.drive = null
        if (l.distant) { monde.livres.splice(monde.livres.indexOf(l), 1); await supprimer(l.id) }
        else await enregistrer(l)
    }
    delete etat.erreurs[id]; signaler(); monde.changer()
}
export const oublierLivre = l => { tombes.livres[cle(l)] = { quand: Date.now() }; garderTombes(); bientot(200) }
export const oublierCollection = c => { tombes.collections[c.id] = Date.now(); garderTombes(); bientot(1000) }
export const reprendreCollection = c => { delete tombes.collections[c.id]; garderTombes(); c.maj = Date.now(); bientot(1000) }
export const reprendreLivre = l => { if (tombes.livres[cle(l)]) { delete tombes.livres[cle(l)]; garderTombes() } }

addEventListener('online', () => { synchroniser(); reprendreEnvois() })
document.addEventListener('visibilitychange', () => { if (!monde || !lies().length) return; document.hidden ? (clearTimeout(prevu), synchroniser()) : (synchroniser(), reprendreEnvois()) })
