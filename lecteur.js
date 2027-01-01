// Lecture : ouverture, gestes, réglages d'affichage, sommaire, signets, recherche.
import './moteur/view.js'
import { ouvrirLivre } from './formats.js'
import { lireFichier, enregistrer, reglages } from './stockage.js'
import { bientot } from './synchro.js'
import { installer } from './notes.js'
import { plier, effacer } from './tournage.js'
import { $, el, icone, bascule, feuille, fermerFeuille, annoncer } from './outils.js'

const THEMES = {
    blanc: { nom: 'Blanc', b: '#fdfdfb', f: '#1b1c1f', ton: 'clair' },
    sepia: { nom: 'Sépia', b: '#f3e8d3', f: '#40301f', ton: 'clair' },
    gris: { nom: 'Gris', b: '#36383d', f: '#e6e6e3', ton: 'sombre' },
    nuit: { nom: 'Nuit', b: '#000000', f: '#c6c6c2', ton: 'sombre' },
}
const POLICES = {
    livre: { nom: 'Du livre', css: '' },
    literata: { nom: 'Literata', css: 'Literata, Georgia, serif', fichier: 'literata' },
    newyork: { nom: 'New York', css: 'ui-serif, "New York", Georgia, serif' },
    georgia: { nom: 'Georgia', css: 'Georgia, serif' },
    palatino: { nom: 'Palatino', css: 'Palatino, "Palatino Linotype", "Book Antiqua", serif' },
    systeme: { nom: 'San Francisco', css: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' },
    atkinson: { nom: 'Atkinson', css: '"Atkinson Hyperlegible", Verdana, sans-serif', fichier: 'atkinson-hyperlegible' },
    dyslexie: { nom: 'OpenDyslexic', css: 'OpenDyslexic, Verdana, sans-serif', fichier: 'opendyslexic' },
}
const MARGES = { etroites: ['Étroites', '4%'], normales: ['Normales', '9%'], larges: ['Larges', '17%'] }

const R = reglages.lire('marge-affichage', {
    theme: 'auto', police: 'livre', taille: 100, interligne: 1.5, marges: 'normales',
    justifie: true, cesure: true, gras: false, flux: 'paginated', assombrir: 0, colonnes: true, animation: 'courbe',
})
if (typeof R.animation === 'boolean') R.animation = R.animation ? 'courbe' : 'aucune' // réglage de la version 1.0
const sombre = matchMedia('(prefers-color-scheme: dark)')
const racine = $('#lecteur')
const calme = matchMedia('(prefers-reduced-motion: reduce)')
// act : feuillet affiché ; aut : feuillet de dessous, où la page voisine est déjà prête
let act, aut, vue, livre, fiche, contenu, quitter, verrouEcran, position, jeton = 0, version = 0
let stableA = Infinity // avant cet instant, la position bouge à cause de la mise en page, pas du lecteur
export const allerA = cfi => { fermerFeuille(); dezoomer(); return vue?.goTo(cfi) }

const theme = () => THEMES[R.theme] ?? (sombre.matches ? THEMES.nuit : THEMES.blanc)

// Les polices embarquées sont injectées en base64 : elles marchent hors ligne, même dans l'iframe du livre
const chargees = new Map()
const faces = async cle => {
    const p = POLICES[cle]
    if (!p?.fichier) return ''
    if (!chargees.has(cle)) chargees.set(cle, Promise.all(
        [['400-normal', 400, 'normal'], ['400-italic', 400, 'italic'], ['700-normal', 700, 'normal']].map(async ([f, w, s]) => {
            const b = await (await fetch(`polices/${p.fichier}-latin-${f}.woff2`)).blob()
            const url = await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b) })
            return `@font-face{font-family:${p.css.split(',')[0]};font-weight:${w};font-style:${s};src:url("${url}") format("woff2")}`
        })).then(x => x.join('\n')).catch(() => { chargees.delete(cle); return '' }))
    return chargees.get(cle)
}

const css = async () => {
    const t = theme(), police = POLICES[R.police]?.css
    return `${await faces(R.police)}
html { font-size: ${R.taille}% !important; background: ${t.b} !important; color: ${t.f} !important; color-scheme: ${t.ton === 'sombre' ? 'dark' : 'light'}; -webkit-text-size-adjust: none; text-size-adjust: none; }
body { background: transparent !important; color: ${t.f} !important; }
${R.theme === 'blanc' || (R.theme === 'auto' && !sombre.matches) ? '' : `body *:not(svg, svg *, img) { color: inherit !important; background-color: transparent !important; border-color: currentColor !important; }`}
a:any-link { color: inherit !important; text-decoration-color: color-mix(in srgb, currentColor 45%, transparent); }
${police ? `body, body *:not(pre, code, kbd, samp, pre *, code *, math, math *) { font-family: ${police} !important; }` : ''}
body, p, li, dd, blockquote, [data-corps] { line-height: ${R.interligne} !important; }
${R.gras ? 'body, p, li, dd, blockquote, [data-corps] { font-weight: 600 !important; }' : ''}
[data-corps] { text-align: ${R.justifie ? 'justify' : 'start'} !important; -webkit-hyphens: ${R.cesure ? 'auto' : 'manual'} !important; hyphens: ${R.cesure ? 'auto' : 'manual'} !important; }
p { widows: 2; orphans: 2; }
pre { white-space: pre-wrap !important; }
img, svg, video { max-width: 100%; }
::selection { background: color-mix(in srgb, #e8472b 32%, transparent); }`
}

const appliquer = async () => {
    reglages.ecrire('marge-affichage', R)
    const t = theme()
    racine.style.setProperty('--papier', vue?.isFixedLayout ? (t.ton === 'sombre' ? '#000' : '#e4e4e1') : t.b)
    racine.style.setProperty('--verso', t.ton === 'sombre' ? (vue?.isFixedLayout || t.b === '#000000' ? '#26272a' : '#414349') : vue?.isFixedLayout ? '#f7f6f2' : t.b)
    racine.style.setProperty('--plume', t.f)
    racine.dataset.ton = t.ton
    const f = $('#feuille')
    if (f.open && !racine.hidden) f.dataset.ton = t.ton
    $('#voile').style.opacity = R.assombrir
    racine.classList.toggle('continu', R.flux === 'scrolled')
    version++
    if (stableA !== Infinity) stableA = performance.now() + 900
    if (!act) return
    if (vue.isFixedLayout) return void racine.classList.toggle('inverse', !!fiche.inverse)
    const style = await css()
    for (const f of [act, aut]) if (f?.vue.renderer) habiller(f.vue, style)
    prevoir(); mesurerBientot()
}
// sens inversé à la demande (manga) alors que le texte se lit de gauche à droite
const sensForce = v => v.book?.dir === 'rtl' && v.language?.direction !== 'rtl'
const habiller = (v, style) => {
    const r = v.renderer, force = sensForce(v)
    r.setAttribute('margin', '46px')
    r.setAttribute('gap', MARGES[R.marges][1])
    r.setAttribute('max-inline-size', innerWidth > 700 ? '680px' : '900px')
    r.setAttribute('max-column-count', R.colonnes && !force ? '2' : '1')
    r.toggleAttribute('animated', R.animation === 'glissee' && !calme.matches && !force)
    r.toggleAttribute('sans-glisse', force || (R.animation === 'courbe' && !calme.matches))
    if (r.getAttribute('flow') !== R.flux) r.setAttribute('flow', R.flux)
    r.setStyles(style)
}
sombre.addEventListener('change', () => { if (fiche && R.theme === 'auto') appliquer() })

/* ---------- ouverture et fermeture ---------- */
const attraper = p => Promise.resolve(p).catch(e => { console.error(e); return '' })
const enRem = s => s.replace(/(font-size\s*:\s*)([\d.]+)(px|pt)/gi, (_, a, n, u) => `${a}${(n * (u.toLowerCase() === 'pt' ? 4 / 3 : 1) / 16).toFixed(4)}rem`)


// Chaque feuillet a son propre exemplaire du livre : ils peuvent afficher deux pages à la fois
const creerFeuillet = async mesure => {
    const f = fiche, l = await ouvrirLivre(contenu, f.format, f.titre)
    l.dir = f.rtl ? 'rtl' : 'ltr'
    if (l.rendition?.layout === 'pre-paginated') {
        l.rendition = { ...l.rendition, spread: f.double ? l.rendition.spread : 'none' }
    }
    l.transformTarget?.addEventListener('data', ({ detail }) => {
        detail.data = attraper(detail.data)
        if (detail.type === 'text/css') detail.data = detail.data.then(d => typeof d === 'string' ? enRem(d) : d)
    })
    const v = document.createElement('foliate-view')
    const chap = el('span'), num = el('span')
    const boite = el('div', { class: 'feuillet' }, v, el('p', { class: 'pied' }, chap, num))
    const o = { boite, vue: v, livre: l, chap, num, pret: null }
    boite.inert = true
    $('#page').append(boite)
    if (!mesure) N.brancher(o)
    v.addEventListener('load', ({ detail: { doc } }) => {
        if (!v.isFixedLayout) marquer(doc)
        if (!mesure) gestes(doc, doc)
    })
    if (!mesure) {
        v.addEventListener('relocate', ({ detail }) => {
            o.pos = detail
            if (o === act) surPosition(detail)
            else pied(o)
        })
        v.addEventListener('external-link', e => {
            e.preventDefault()
            const u = e.detail.a.href || e.detail.href_
            if (/^(https?|mailto):/i.test(u)) window.open(u, '_blank', 'noopener')
        })
    }
    await v.open(l)
    if (!v.isFixedLayout) habiller(v, await css())
    return o
}
const jeter = o => {
    if (!o) return
    try { o.vue.close() } catch (e) { console.warn(e) }
    try { o.livre.destroy?.() } catch (e) { console.warn(e) }
    o.boite.remove()
}

export const ouvrir = async (f, auRetour) => {
    const moi = ++jeton
    stableA = Infinity
    fiche = f; quitter = auRetour
    racine.hidden = false
    racine.classList.remove('outils-la', 'images', 'inverse')
    document.documentElement.style.overflow = 'hidden'
    $('#l-titre').textContent = f.titre
    $('#attente').hidden = false
    await appliquer()
    try {
        contenu = await lireFichier(f.id)
        if (!contenu) throw new Error('fichier absent')
        const o = await creerFeuillet()
        if (moi !== jeton) return jeter(o)
        act = o; vue = o.vue; livre = o.livre
        o.boite.inert = false
        const fixe = vue.isFixedLayout
        racine.classList.toggle('images', fixe)
        // les mangas et BD n'ont pas de texte ; les PDF ont leur propre recherche
        $('#l-chercher').hidden = !livre.texte && !livre.sections.some(s => s.createDocument)
        textes = []
        $('#l-curseur').dir = livre.dir === 'rtl' ? 'rtl' : 'ltr'
        await appliquer()
        await vue.init({ lastLocation: f.position, showTextStart: false })
        // position illisible : on repart du début plutôt que d'afficher une page blanche
        if (!vue.lastLocation && moi === jeton) await vue.renderer.goTo({ index: 0, anchor: 0 })
        if (moi !== jeton) return
        $('#attente').hidden = true
        f.ouvert = Date.now()
        stableA = performance.now() + 400
        enregistrer(f)
        try { verrouEcran = await navigator.wakeLock?.request('screen') } catch { /* facultatif */ }
        if (!localStorage.getItem('marge-vu')) {
            annoncer('Touche les bords pour tourner la page, le centre pour les réglages.', { duree: 6000 })
            try { localStorage.setItem('marge-vu', '1') } catch { /* */ }
        }
    } catch (e) {
        console.error(e)
        if (moi !== jeton) return
        await fermer()
        annoncer('Impossible d’ouvrir ce livre. Le fichier est peut-être abîmé.')
    }
}

export const fermer = async () => {
    jeton++
    clearTimeout(sauvegarde)
    fermerFeuille()
    if (fiche) await enregistrer(fiche).catch(console.error)
    clearTimeout(prevu); clearTimeout(aMesurer)
    N.cacher()
    tour = null; enAttente = 0
    effacer(calque)
    jeter(act); jeter(aut)
    $('#attente').hidden = true
    verrouEcran?.release?.().catch(() => {})
    act = aut = vue = livre = fiche = contenu = position = verrouEcran = null
    zoome = false
    racine.hidden = true
    document.documentElement.style.overflow = ''
    quitter?.()
}
document.addEventListener('visibilitychange', async () => {
    if (!fiche) return
    if (document.hidden) enregistrer(fiche).catch(console.error)
    else try { verrouEcran = await navigator.wakeLock?.request('screen') } catch { /* */ }
})

/* ---------- position ---------- */
let sauvegarde, glisse = false
const pct = x => `${Math.round(x * 100)} %`
const duree = m => m < 1 ? 'moins d’une minute' : m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, '0')}`


/* Pages : comptées pour de vrai, avec la mise en page en cours, puis gardées en mémoire */
const cleMesure = () => [innerWidth, innerHeight, R.police, R.taille, R.interligne, R.marges, R.justifie, R.cesure, R.gras, R.flux, R.colonnes].join('|')
const pagesDe = r => R.flux === 'scrolled' ? Math.max(1, Math.ceil(r.viewSize / r.size - .02)) : Math.max(1, r.pages - 2)
const compte = () => {
    const c = fiche.mesures?.find(m => m.cle === cleMesure())?.compte
    if (c) return { c, exact: true }
    // en attendant la mesure : estimation d'après le chapitre affiché
    const r = act.vue.renderer, i = position?.section?.current ?? 0
    const parPage = Math.max(300, (livre.sections[i]?.size || 1500) / pagesDe(r))
    return { c: livre.sections.map((s, j) => s.linear === 'no' ? 0 : j === i ? pagesDe(r) : Math.max(1, Math.round((s.size || 0) / parPage))), exact: false }
}
const numero = (d, r) => {
    const i = d.section?.current ?? 0
    if (vue.isFixedLayout) return { n: i + 1, total: livre.sections.length, exact: true }
    const { c, exact } = compte()
    const ici = R.flux === 'scrolled' ? Math.floor(r.start / r.size + .02) + 1 : r.page
    const total = c.reduce((a, b) => a + b, 0)
    return { n: Math.min(total, c.slice(0, i).reduce((a, b) => a + b, 0) + Math.max(1, Math.min(ici, c[i] || 1))), total, exact }
}
const pageA = f => { // page correspondant à une fraction du livre
    if (vue.isFixedLayout) return Math.min(livre.sections.length, vue.getSectionFractions().findLastIndex(x => x <= f + 1e-6) + 1) || 1
    const { c } = compte(), b = vue.getSectionFractions()
    let i = b.findLastIndex(x => x <= f + 1e-6)
    i = Math.max(0, Math.min(i, c.length - 1))
    const dans = (f - b[i]) / ((b[i + 1] ?? 1) - b[i] || 1)
    return c.slice(0, i).reduce((x, y) => x + y, 0) + Math.min(c[i] || 1, Math.floor(Math.max(0, dans) * (c[i] || 1)) + 1)
}
// page d'un signet ou d'une note : retrouvée en proportion quand la taille du texte ou l'écran change
const pageDe = x => {
    if (!x.p || vue.isFixedLayout) return x.p?.[0] ?? pageA(x.f)
    const total = compte().c.reduce((a, b) => a + b, 0)
    return Math.max(1, Math.min(total, Math.ceil((x.p[0] - .5) / x.p[1] * total)))
}
const pied = o => {
    if (!o?.pos || !act) return
    const { n, total, exact } = numero(o.pos, o.vue.renderer)
    o.chap.textContent = o.pos.tocItem?.label?.trim() ?? ''
    o.num.textContent = `${exact ? '' : '≈ '}${n} / ${total}`
}
const surPosition = d => {
    if (!fiche) return
    // en quittant la page du résultat, on retire le surlignage
    if (marqueA && performance.now() - marqueA > 800 && position?.section?.current !== d.section?.current) demarquer()
    position = d
    const { n, total, exact } = numero(d, vue.renderer)
    const fin = d.fraction > (R.flux === 'scrolled' && !vue.isFixedLayout ? .985 : .995)
    const bouge = fiche.position !== d.cfi && performance.now() > stableA
    fiche.position = d.cfi
    fiche.progression = fin ? 1 : Math.min(d.fraction ?? 0, .99)
    fiche.page = n; fiche.pages = total
    if (fin && total > 1) fiche.fini = true
    fiche.reste = vue.isFixedLayout ? null : d.time?.total
    if (bouge) { fiche.lu = Date.now(); bientot() }
    clearTimeout(sauvegarde)
    sauvegarde = setTimeout(() => fiche && enregistrer(fiche).catch(console.error), 700)
    pied(act)
    $('#l-chap').textContent = d.tocItem?.label?.trim() || (vue.isFixedLayout ? '' : `Encore ${duree(d.time?.total ?? 0)}`)
    $('#l-pos').textContent = `Page ${n} sur ${exact ? '' : '≈ '}${total}`
    if (!glisse) reglerCurseur(d.fraction ?? 0)
    montrerSignet()
    prevoir()
}
const pause = ms => new Promise(ok => setTimeout(ok, ms))
let aMesurer
const mesurerBientot = () => { clearTimeout(aMesurer); aMesurer = setTimeout(mesurer, 900) }
const mesurer = async () => {
    const cle = cleMesure(), moi = jeton, v = version
    if (!act || vue.isFixedLayout || fiche.mesures?.some(m => m.cle === cle)) return
    let o
    const valable = () => moi === jeton && v === version && cle === cleMesure()
    try {
        o = await creerFeuillet(true)
        o.boite.classList.add('mesure')
        const c = []
        for (const [i, s] of o.livre.sections.entries()) {
            if (s.linear === 'no') { c.push(0); continue }
            while (tour) await pause(120)
            if (!valable()) return
            await o.vue.renderer.goTo({ index: i, anchor: 0 })
            await o.vue.renderer.getContents()[0]?.doc.fonts?.ready
            await pause(16)
            c.push(pagesDe(o.vue.renderer))
        }
        if (!valable()) return
        fiche.mesures = [{ cle, compte: c }, ...(fiche.mesures ?? [])].slice(0, 4)
        surPosition(position); pied(aut)
    } catch (e) { console.warn('mesure des pages', e) }
    finally { jeter(o) }
}
addEventListener('resize', () => { version++; if (stableA !== Infinity) stableA = performance.now() + 900; if (act) { if (!vue.isFixedLayout) appliquer(); prevoir() } })

const curseur = $('#l-curseur')
const reglerCurseur = v => { curseur.value = v; curseur.style.setProperty('--p', `${v * 100}%`) }
curseur.addEventListener('input', () => {
    glisse = true
    curseur.style.setProperty('--p', `${curseur.value * 100}%`)
    $('#l-pos').textContent = `Page ${pageA(+curseur.value)}`
})
curseur.addEventListener('change', async () => {
    const v = Math.min(+curseur.value, .9999)
    dezoomer()
    try { await vue?.goToFraction(v) } finally { glisse = false }
})

/* ---------- gestes ---------- */
// partagé entre les pages : après un toucher, iOS envoie un clic simulé, parfois à la page suivante
let ignorerClic = 0
let zoome = false, dernierToucher = 0, attente
const outils = etat => {
    racine.classList.toggle('outils-la', etat)
}

/* ---------- tourner la page ---------- */
const calque = $('#calque')
let tour = null, enAttente = 0, prevu, file = Promise.resolve()
const enCourbe = () => R.animation === 'courbe' && !calme.matches && (vue.isFixedLayout || R.flux !== 'scrolled')
const repere = () => { const r = vue.renderer; return vue.isFixedLayout ? `${version}:${r.index}` : `${version}:${position?.section?.current}:${r.page}:${r.pages}` }

// place la page voisine sur le feuillet de dessous ; renvoie false en bout de livre
const preparer = dir => file = file.then(async () => {
    const moi = jeton
    if (!act) return false
    if (!aut) {
        const o = await creerFeuillet()
        if (moi !== jeton) { jeter(o); return false }
        aut = o
    }
    const cle = `${repere()}:${dir}`
    if (aut.pret?.cle === cle) return aut.pret.ok
    aut.pret = null
    const r = vue.renderer, s = aut.vue.renderer
    let ok = true
    if (vue.isFixedLayout) {
        await s.goTo({ index: r.index })
        const avant = s.index
        await (dir > 0 ? s.next() : s.prev())
        ok = s.index !== avant
    } else {
        const i = r.getContents()[0]?.index ?? 0, n = r.pages - 2, p = r.page + dir
        if (p >= 1 && p <= n) await s.goTo({ index: i, anchor: n > 1 ? (p - 1) / (n - 1) : 0 })
        else {
            let j = i + dir
            while (livre.sections[j]?.linear === 'no') j += dir
            ok = !!livre.sections[j]
            if (ok) await s.goTo({ index: j, anchor: dir > 0 ? 0 : 1 })
        }
    }
    if (moi !== jeton) return false
    aut.pret = { cle, ok }
    pied(aut)
    return ok
}).catch(e => { console.error(e); return false })
const prevoir = () => {
    clearTimeout(prevu)
    if (act && enCourbe()) prevu = setTimeout(() => { if (!tour && act && !zoome) preparer(1) }, 160)
}

const dessiner = t => plier(calque, t.dir > 0 ? act.boite : aut.boite, {
    px: t.px, lift: t.lift, haut: t.haut, miroir: livre.dir === 'rtl',
    papier: getComputedStyle(racine).getPropertyValue('--verso'), sombre: theme().ton === 'sombre' })
const poser = t => {
    // en arrière, c'est la page précédente qui revient par-dessus
    aut.boite.style.zIndex = t.dir > 0 ? 1 : 3
    dessiner(t)
}
const conclure = (t, tournee) => {
    effacer(calque, act.boite); effacer(calque, aut.boite)
    aut.boite.style.zIndex = ''
    if (tournee) {
        [act, aut] = [aut, act]
        vue = act.vue; livre = act.livre
        act.boite.inert = false; aut.boite.inert = true
        aut.pret = null
        $('#page').append(calque)
    }
    act.boite.style.zIndex = 2; aut.boite.style.zIndex = 1
    tour = null
    if (tournee && act.pos) surPosition(act.pos)
    else prevoir()
    if (enAttente) { const d = Math.sign(enAttente); enAttente -= d; feuilleter(d) }
}
const animer = (t, tournee) => new Promise(ok => {
    const L = act.boite.offsetWidth, x0 = t.px, l0 = t.lift
    const x1 = (t.dir > 0) === tournee ? -L : L
    const ms = Math.max(200, 620 * Math.abs(x1 - x0) / (2 * L)), arc = L * (t.doigt ? .06 : .3)
    let e = 0, avant
    const pas = maintenant => {
        if (tour !== t) return ok()
        e = document.hidden ? 1 : Math.min(1, e + (avant ? maintenant - avant : 0) / ms * (enAttente ? 2.6 : 1))
        avant = maintenant
        const q = t.doigt ? 1 - (1 - e) ** 2.4 : e < .5 ? 2 * e * e : 1 - (2 - 2 * e) ** 2 / 2
        t.px = x0 + (x1 - x0) * q
        t.lift = l0 * (1 - q) + Math.sin(Math.PI * q) * arc
        dessiner(t)
        e < 1 ? requestAnimationFrame(pas) : ok()
    }
    document.hidden ? pas(0) : requestAnimationFrame(pas)
})
const feuilleter = async dir => {
    if (tour) { if (!tour.doigt) enAttente = Math.max(-5, Math.min(5, enAttente + dir)); return }
    clearTimeout(prevu)
    const L = act.boite.offsetWidth
    const t = tour = { dir, haut: false, px: dir > 0 ? L : -L, lift: 0 }
    if (!await preparer(dir) || tour !== t) { if (tour === t) { tour = null; enAttente = 0 } return }
    poser(t)
    await animer(t, true)
    if (tour === t) conclure(t, true)
}
// la page suit le doigt
const saisir = (dir, y) => {
    clearTimeout(prevu)
    const t = tour = { dir, doigt: true, haut: y < innerHeight / 2, px: 0, lift: 0 }
    preparer(dir).then(ok => {
        if (tour !== t) return
        if (!ok) { tour = null; return }
        t.pret = true
        poser(t)
        if (t.lacher != null) lacher(t, t.lacher)
    })
    return t
}
const tirer = (t, avance, dy) => {
    const L = act.boite.offsetWidth
    t.px = t.dir > 0 ? L - 1.9 * Math.max(0, avance) : -L + 1.9 * Math.max(0, -avance)
    t.lift = Math.max(0, (t.haut ? dy : -dy) * .8 + Math.min(L * .16, Math.abs(avance) * .4))
    if (t.pret) dessiner(t)
}
const lacher = async (t, tournee) => {
    if (!t.pret) { t.lacher = tournee; return }
    await animer(t, tournee)
    if (tour === t) conclure(t, tournee)
}

export const tourner = sens => {
    if (!vue) return
    dezoomer()
    if (enCourbe()) return feuilleter(livre.dir === 'rtl' ? -sens : sens)
    return sens < 0 ? vue.goLeft() : vue.goRight()
}
const avancer = d => enCourbe() ? (dezoomer(), feuilleter(d)) : d > 0 ? vue.next() : vue.prev()
const toucher = (x, y) => {
    const z = x / innerWidth
    if (!zoome && z < .28) { outils(false); return tourner(-1) }
    if (!zoome && z > .72) { outils(false); return tourner(1) }
    if (!vue.isFixedLayout) return outils(!racine.classList.contains('outils-la'))
    // images : double toucher au centre = zoom
    clearTimeout(attente)
    if (Date.now() - dernierToucher < 300) {
        dernierToucher = 0
        return zoome ? dezoomer() : zoomer(2.2, x, y)
    }
    dernierToucher = Date.now()
    attente = setTimeout(() => outils(!racine.classList.contains('outils-la')), 300)
}
const echelle = doc => {
    const cadre = doc.defaultView?.frameElement
    return cadre ? { cadre, r: cadre.getBoundingClientRect(), k: cadre.getBoundingClientRect().width / (cadre.offsetWidth || 1) } : null
}
let base = 1
const zoomActuel = () => {
    const r = vue.renderer
    if (zoome) return parseFloat(r.getAttribute('zoom'))
    // largeur réellement affichée / largeur d'origine de la page
    const c = r.getContents().find(c => c.doc && c.doc.defaultView.frameElement.getBoundingClientRect().width > 0)
    if (!c) return 1
    const { cadre, r: rect, k } = echelle(c.doc)
    const vp = c.doc.querySelector('meta[name=viewport]')?.content.match(/width\s*=\s*([\d.]+)/)?.[1]
    return vp ? rect.width / vp : k * (cadre.offsetWidth / (c.doc.querySelector('img')?.naturalWidth || cadre.offsetWidth))
}
const zoomer = (facteur, x, y) => {
    const r = vue.renderer
    const avant = zoomActuel()
    if (!zoome) base = avant
    const cible = Math.min(Math.max(avant * facteur, base), base * 5)
    if (cible <= base * 1.05) return dezoomer()
    const reel = cible / avant, sx = r.scrollLeft, sy = r.scrollTop
    const w0 = Math.max(r.scrollWidth, innerWidth), h0 = Math.max(r.scrollHeight, innerHeight)
    zoome = true
    outils(false)
    r.setAttribute('zoom', cible)
    // garder le point visé sous le doigt
    r.scrollLeft = (sx + x) / w0 * r.scrollWidth - x
    r.scrollTop = (sy + y) / h0 * r.scrollHeight - y
    return reel
}
const dezoomer = () => {
    if (!zoome || !vue) return
    zoome = false
    vue.renderer.setAttribute('zoom', 'fit-page')
}

const marquer = doc => {
    // repère le texte courant, pour justifier sans toucher aux titres ni aux vers centrés
    const w = doc.defaultView
    for (const n of doc.querySelectorAll('p, li, dd, blockquote, div')) {
        if (n.localName === 'div' && n.querySelector('p, div, table, ul, ol, h1, h2, h3')) continue
        if (/^(start|left|justify|-webkit-auto|-webkit-left)$/.test(w.getComputedStyle(n).textAlign)) n.dataset.corps = ''
    }
    for (const n of doc.querySelectorAll('[style*="font-size"]')) n.setAttribute('style', enRem(n.getAttribute('style')))
}
// zone : la page du livre (dans son iframe) ou le feuillet, pour les marges
const gestes = (zone, doc) => {
    const interne = zone === doc
    if (interne && racine.classList.contains('images')) doc.documentElement.style.touchAction = 'none'

    const ici = (x, y) => { const e = interne && echelle(doc); return e ? [e.r.left + x * e.k, e.r.top + y * e.k] : [x, y] }
    let d = null
    const choisi = () => { const s = doc.getSelection(); return s && !s.isCollapsed }
    zone.addEventListener('touchstart', e => {
        const t = e.touches[0]
        if (e.touches.length === 2 && vue.isFixedLayout) {
            const [a, b] = e.touches
            const [mx, my] = ici((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2)
            d = { pince: Math.hypot(a.screenX - b.screenX, a.screenY - b.screenY), mx, my, f: 1 }
            clearTimeout(attente)
        } else if (tour?.doigt) d = null
        else d = { x: t.screenX, y: t.screenY, lx: t.screenX, ly: t.screenY, t: Date.now(), sel: choisi() }
    }, { passive: true })
    zone.addEventListener('touchmove', e => {
        if (!d || !vue) return
        if (!d.pince && enCourbe() && !zoome && e.touches.length === 1) {
            const t = e.touches[0], dx = t.screenX - d.x, dy = t.screenY - d.y
            if (!d.tour) {
                if (d.sel || choisi() || Math.abs(dx) < 9 || Math.abs(dx) < Math.abs(dy) || tour) return
                d.sens = livre.dir === 'rtl' ? 1 : -1
                d.x0 = t.screenX
                outils(false)
                d.tour = saisir(dx * d.sens > 0 ? 1 : -1, ici(t.clientX, t.clientY)[1])
            }
            if (e.cancelable) e.preventDefault()
            const maintenant = performance.now()
            d.v = (t.screenX - d.lx) * d.sens / Math.max(1, maintenant - (d.quand ?? maintenant - 16))
            d.quand = maintenant; d.lx = t.screenX
            tirer(d.tour, (t.screenX - d.x0) * d.sens, dy)
            d.avance = (t.screenX - d.x0) * d.sens * d.tour.dir
            return
        }
        if (!vue.isFixedLayout && sensForce(vue) && R.flux !== 'scrolled' && e.touches.length === 1 && !d.sel && !choisi()) {
            // sinon le navigateur prend ce geste pour un retour à la page précédente
            const t = e.touches[0], dx = Math.abs(t.screenX - d.x)
            if (e.cancelable && dx > 4 && dx > Math.abs(t.screenY - d.y)) e.preventDefault()
            return
        }
        if (!vue.isFixedLayout || (!d.pince && (d.sel || choisi()))) return
        if (e.cancelable) e.preventDefault()
        const r = vue.renderer
        if (d.pince && e.touches.length === 2) {
            const [a, b] = e.touches
            d.f = Math.hypot(a.screenX - b.screenX, a.screenY - b.screenY) / d.pince
            r.style.transformOrigin = `${d.mx}px ${d.my}px`
            r.style.transform = `scale(${Math.max(d.f, zoome ? .4 : .9)})`
        } else if (!d.pince) {
            const t = e.touches[0]
            if (zoome) r.scrollBy(d.lx - t.screenX, d.ly - t.screenY)
            else if (Math.abs(t.screenX - d.x) > 9) r.style.transform = `translateX(${(t.screenX - d.x) * .55}px)`
            d.lx = t.screenX; d.ly = t.screenY
        }
    }, { passive: false })
    const fin = e => {
        if (!d || !vue) return
        const g = d
        if (g.tour) {
            d = null; ignorerClic = Date.now()
            const v = (g.v ?? 0) * g.tour.dir
            lacher(g.tour, e.type !== 'touchcancel' && (v > .25 || (g.avance > innerWidth * .28 && v > -.2)))
            return
        }
        if (g.pince) {
            if (e.touches.length) return
            d = null; ignorerClic = Date.now()
            vue.renderer.style.transform = ''
            if (g.f !== 1) zoomer(g.f, g.mx, g.my)
            return
        }
        d = null
        const t = e.changedTouches[0], dx = t.screenX - g.x, dy = t.screenY - g.y
        if (g.sel || choisi()) return
        if (vue.isFixedLayout) {
            vue.renderer.style.transform = ''
            if (!zoome && Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) { ignorerClic = Date.now(); return tourner(dx > 0 ? -1 : 1) }
        }
        else if (sensForce(vue) && R.flux !== 'scrolled' && Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) { ignorerClic = Date.now(); return tourner(dx > 0 ? -1 : 1) }
        if (Math.hypot(dx, dy) > 9) { ignorerClic = Date.now(); return }
        if (Date.now() - g.t > 450 || g.sel || choisi()) return
        if (e.target.closest?.('a[href]')) return
        ignorerClic = Date.now()
        const n = interne && N.sous(doc, t.clientX, t.clientY)
        if (n) {
            // sans ça, le clic simulé après le toucher tomberait sur la fiche qui vient de s'ouvrir
            if (e.cancelable) e.preventDefault()
            return N.ouvrirNote(n)
        }
        toucher(...ici(t.clientX, t.clientY))
    }
    zone.addEventListener('touchend', fin)
    zone.addEventListener('touchcancel', e => { if (d?.tour) return fin(e); d = null; if (vue) vue.renderer.style.transform = '' })
    let avait = false
    zone.addEventListener('mousedown', () => { avait = choisi() })
    zone.addEventListener('click', e => {
        if (Date.now() - ignorerClic < 600 || avait || choisi() || e.target.closest?.('a[href]')) return
        const n = interne && N.sous(doc, e.clientX, e.clientY)
        if (n) return N.ouvrirNote(n)
        toucher(...ici(e.clientX, e.clientY))
    })
    zone.addEventListener('wheel', e => {
        if (vue.isFixedLayout && zoome) vue.renderer.scrollBy(e.deltaX, e.deltaY)
        else if (R.flux !== 'scrolled' || vue.isFixedLayout) molette(e)
    }, { passive: true })
    if (interne) doc.addEventListener('keydown', clavier)
}
let derniereMolette = 0
const molette = e => {
    const v = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX
    if (Math.abs(v) < 12 || Date.now() - derniereMolette < 380) return
    derniereMolette = Date.now()
    avancer(v > 0 ? 1 : -1)
}
const clavier = e => {
    if (!vue || $('#feuille').open || /^(input|textarea)$/.test(e.target.localName)) return
    const f = { ArrowLeft: () => tourner(-1), ArrowRight: () => tourner(1), PageUp: () => avancer(-1), PageDown: () => avancer(1),
        ' ': () => avancer(e.shiftKey ? -1 : 1), Escape: () => zoome ? dezoomer() : fermer() }[e.key]
    if (f) { e.preventDefault(); f() }
}
addEventListener('keydown', clavier)
/* ---------- signets ---------- */
// un signet reste visible sur sa page même si la taille du texte ou l'écran a changé
const surCettePage = s => {
    try {
        if (s.cfi === position.cfi) return true
        const { index, anchor } = vue.resolveNavigation(s.cfi)
        if (index !== position.section?.current) return false
        if (vue.isFixedLayout) return true
        const doc = position.range?.startContainer.ownerDocument
        const r = doc && anchor(doc)
        if (!r?.startContainer) return false
        return position.range.compareBoundaryPoints(Range.START_TO_START, r) <= 0 && position.range.compareBoundaryPoints(Range.START_TO_END, r) > 0
    } catch { return false }
}
const signetIci = () => position && fiche?.signets.find(surCettePage)
const montrerSignet = () => {
    const s = !!signetIci()
    $('#l-signet').setAttribute('aria-pressed', s)
    $('#l-signet').setAttribute('aria-label', s ? 'Retirer le signet' : 'Ajouter un signet')
}
const garderSignets = () => { fiche.majSignets = Date.now(); enregistrer(fiche).catch(console.error); bientot(); montrerSignet() }
$('#l-signet').addEventListener('click', () => {
    if (!position) return
    const s = signetIci()
    if (s) fiche.signets = fiche.signets.filter(x => x !== s)
    else {
        const extrait = vue.isFixedLayout ? `Page ${position.section.current + 1}` : (position.range?.toString().replace(/\s+/g, ' ').trim().slice(0, 90) ?? '')
        const nouveau = { cfi: position.cfi, f: position.fraction ?? 0, p: [fiche.page, fiche.pages], chap: position.tocItem?.label?.trim() ?? '', extrait }
        fiche.signets.push(nouveau)
        fiche.signets.sort((a, b) => a.f - b.f)
        annoncer('Signet ajouté', { duree: 3500, libelle: 'Ajouter une note', action: () => { if (fiche?.signets.includes(nouveau)) N.noterSignet(nouveau) } })
    }
    garderSignets()
})

/* ---------- feuilles ---------- */
const aller = (cible, avant) => { fermerFeuille(); outils(false); dezoomer(); avant?.(); vue.goTo(cible) }

const montrerSommaire = (onglet = 'chapitres') => {
    const corps = feuille('Sommaire', { ton: theme().ton })
    const contenu = el('div')
    const choix = segments([['chapitres', 'Chapitres'], ['signets', 'Signets'], ['notes', 'Notes']], onglet, remplir)
    corps.append(choix, contenu)
    function remplir(v) {
        contenu.replaceChildren()
        if (v === 'notes') return N.remplir(contenu)
        if (v === 'signets') {
            if (!fiche.signets.length) contenu.append(el('p', { class: 'note' }, 'Aucun signet. Touche le ruban en haut à droite pendant la lecture pour en poser un.'))
            for (const s of fiche.signets) contenu.append(el('div', { class: 'ligne' }, el('button', { class: 'corps-note signet', onclick: () => aller(s.cfi) },
                el('q', {}, s.extrait || s.chap || 'Signet'), s.note ? el('b', {}, s.note) : null, el('small', {}, [s.extrait && s.chap, `Page ${pageDe(s)}`].filter((x, i, t) => x && t.indexOf(x) === i).join(' · '))),
            el('button', { class: 'plume', 'aria-label': 'Modifier le signet', onclick: () => N.noterSignet(s) }, icone('crayon'))))
            return
        }
        if (!livre.toc?.length) {
            contenu.append(el('p', { class: 'note' }, 'Ce fichier ne contient pas de sommaire. Utilise le curseur pour te déplacer.'))
            return
        }
        const ajouter = (items, niv) => items.forEach(i => {
            const la = position?.tocItem && i.id === position.tocItem.id
            const b = el('button', { class: 'ligne', disabled: !i.href, onclick: () => aller(i.href) }, el('span', { class: `niv${Math.min(niv, 2)}` }, i.label?.trim() || '(sans titre)'))
            if (la) b.setAttribute('aria-current', 'true')
            contenu.append(b)
            if (i.subitems) ajouter(i.subitems, niv + 1)
        })
        ajouter(livre.toc, 0)
        contenu.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' })
    }
    remplir(onglet)
}
$('#l-sommaire').addEventListener('click', () => montrerSommaire())

let rechercheEnCours = 0, textes = [], marqueA = 0
const demarquer = () => { marqueA = 0; for (const f of [act, aut]) f?.livre.marquer?.(-1) }
async function* chercherPDF(query) {
    const { indexer, trouver } = await import('./recherche-pdf.js')
    const l = livre
    let lisible = false
    for (let i = 0; i < l.sections.length; i++) {
        textes[i] ??= indexer(await l.texte(i).catch(e => { console.warn(e); return [] }))
        lisible ||= /\S/.test(textes[i].clair)
        const trouves = trouver(textes[i], query)
        yield { avance: i + 1, label: `Page ${i + 1}`, subitems: trouves.map(x => ({ excerpt: x,
            ouvrir: () => { aller(i, () => { demarquer(); marqueA = performance.now(); livre.marquer(i, trouves.map(y => ({ parts: y.parts, choisie: y === x }))) }) } })) }
    }
    if (!lisible) yield 'sans-texte'
}
$('#l-chercher').addEventListener('click', () => {
    const corps = feuille('Chercher dans le livre', { ton: theme().ton, fermeture: () => { rechercheEnCours++; vue?.clearSearch() } })
    const champ = el('input', { class: 'champ', type: 'search', placeholder: 'Mot ou phrase', enterkeyhint: 'search', 'aria-label': 'Mot ou phrase' })
    const etat = el('p', { class: 'note', role: 'status' }), liste = el('div')
    const lancer = async () => {
        const query = champ.value.trim(), moi = ++rechercheEnCours
        liste.replaceChildren(); etat.textContent = ''
        if (query.length < 2) return
        demarquer()
        let n = 0, muet = false
        etat.textContent = 'Recherche…'
        for await (const r of livre.texte ? chercherPDF(query) : vue.search({ query, defaultLocale: 'fr' })) {
            if (moi !== rechercheEnCours) return
            if (r === 'done') break
            if (r === 'sans-texte') { muet = true; break }
            if (r.avance) etat.textContent = `Recherche… page ${r.avance} sur ${livre.sections.length}${n ? `, ${n} résultat${n > 1 ? 's' : ''}` : ''}`
            for (const { cfi, excerpt: x, ouvrir } of r.subitems ?? []) {
                if (++n > 200) break
                liste.append(el('button', { class: 'ligne', onclick: ouvrir ?? (() => aller(cfi)) },
                    el('span', {}, x.pre, el('mark', {}, x.match), x.post, el('small', {}, r.label?.trim() ?? ''))))
            }
            if (n > 200) break
        }
        etat.textContent = muet ? 'Ce PDF est fait d’images de pages (un scan, par exemple) : il ne contient pas de texte à chercher.'
            : n > 200 ? 'Les 200 premiers résultats sont affichés. Précise ta recherche.'
            : n ? `${n} résultat${n > 1 ? 's' : ''}` : 'Aucun résultat dans ce livre.'
    }
    let t
    champ.addEventListener('input', () => { clearTimeout(t); t = setTimeout(lancer, 350) })
    champ.addEventListener('keydown', e => { if (e.key === 'Enter') { champ.blur(); clearTimeout(t); lancer() } })
    corps.append(champ, etat, liste)
    champ.focus()
})

const segments = (options, valeur, f) => {
    const g = el('div', { class: 'segments', role: 'group' })
    for (const [v, nom] of options) g.append(el('button', { 'aria-pressed': v === valeur, onclick: e => {
        for (const b of g.children) b.setAttribute('aria-pressed', b === e.currentTarget)
        f(v)
    } }, nom))
    return g
}
const glissiere = (nom, min, max, pas, valeur, afficher, f) => {
    const v = el('span', {}, afficher(valeur))
    const i = el('input', { type: 'range', min, max, step: pas, value: valeur, 'aria-label': nom })
    const p = () => i.style.setProperty('--p', `${(i.value - min) / (max - min) * 100}%`)
    p()
    i.addEventListener('input', () => { p(); v.textContent = afficher(+i.value); f(+i.value) })
    return el('div', { class: 'reg' }, el('p', {}, nom, v), i)
}
const bloc = (nom, ...x) => el('div', { class: 'reg' }, el('p', {}, nom), ...x)

$('#l-reglages').addEventListener('click', () => {
    const corps = feuille('Affichage', { ton: theme().ton, leger: true })
    outils(false)
    const themes = el('div', { class: 'themes' })
    for (const [cle, t] of [['auto', { nom: 'Auto', b: 'linear-gradient(115deg,#fdfdfb 50%,#17181b 50.500%)', f: '#7a7a7a' }], ...Object.entries(THEMES)])
        themes.append(el('button', { style: `--b:${t.b};--f:${t.f}`, 'aria-pressed': R.theme === cle, onclick: e => {
            R.theme = cle
            for (const b of themes.children) b.setAttribute('aria-pressed', b === e.currentTarget)
            appliquer()
        } }, cle === 'auto' ? el('b', { style: 'background:linear-gradient(90deg,#1b1c1f 50%,#fff 50%);-webkit-background-clip:text;background-clip:text;color:transparent' }, 'Aa') : el('b', {}, 'Aa'),
        el('span', cle === 'auto' ? { style: 'color:#fff;mix-blend-mode:difference' } : {}, t.nom)))
    const tourne = bloc('Changement de page', segments([['courbe', 'Page tournée'], ['glissee', 'Glissé'], ['aucune', 'Aucun']], R.animation, v => { R.animation = v; appliquer() }))
    corps.append(bloc('Thème', themes),
        glissiere('Assombrir', 0, .7, .05, R.assombrir, v => v ? pct(v) : 'Non', v => { R.assombrir = v; appliquer() }))

    const rouvrir = async () => {
        const f = fiche, r = quitter
        await enregistrer(f)
        fermerFeuille()
        quitter = null
        await fermer()
        await file
        ouvrir(f, r)
    }
    const droiteGauche = bascule('Lecture de droite à gauche', 'Pour les mangas', !!fiche.rtl, v => { fiche.rtl = v; fiche.maj = Date.now(); rouvrir() })
    if (vue.isFixedLayout) {
        corps.append(tourne, droiteGauche,
            bascule('Doubles pages', 'Quand l’écran est à l’horizontale', fiche.double, v => { fiche.double = v; fiche.maj = Date.now(); rouvrir() }),
            bascule('Inverser les couleurs', 'Texte clair sur fond noir, pour les PDF', fiche.inverse, v => { fiche.inverse = v; enregistrer(fiche); appliquer() }))
        return
    }
    const taille = el('span', {}, `${R.taille} %`)
    const pas = n => () => { R.taille = Math.min(220, Math.max(60, R.taille + n)); taille.textContent = `${R.taille} %`; appliquer() }
    const polices = el('div', { class: 'polices' })
    for (const [cle, p] of Object.entries(POLICES)) polices.append(el('button', { style: p.css ? `font-family:${p.css}` : '', 'aria-pressed': R.police === cle, onclick: e => {
        R.police = cle
        for (const b of polices.children) b.setAttribute('aria-pressed', b === e.currentTarget)
        appliquer()
    } }, p.nom))
    corps.append(
        el('div', { class: 'reg' }, el('p', {}, 'Taille du texte', taille),
            el('div', { class: 'pas' }, el('button', { 'aria-label': 'Réduire le texte', onclick: pas(-10) }, 'A'), el('button', { 'aria-label': 'Agrandir le texte', onclick: pas(10) }, 'A'))),
        bloc('Police', polices),
        glissiere('Interligne', 1.1, 2.2, .1, R.interligne, v => v.toFixed(1).replace('.', ','), v => { R.interligne = v; appliquer() }),
        bloc('Marges', segments(Object.entries(MARGES).map(([k, [n]]) => [k, n]), R.marges, v => { R.marges = v; appliquer() })),
        bloc('Défilement', segments([['paginated', 'Page par page'], ['scrolled', 'Continu']], R.flux, v => { R.flux = v; appliquer() })), tourne, droiteGauche,
        bascule('Texte justifié', '', R.justifie, v => { R.justifie = v; appliquer() }),
        bascule('Couper les mots', 'Évite les grands blancs entre les mots', R.cesure, v => { R.cesure = v; appliquer() }),
        bascule('Texte en gras', '', R.gras, v => { R.gras = v; appliquer() }),
        bascule('Deux colonnes', 'Quand l’écran est large', R.colonnes, v => { R.colonnes = v; appliquer() }))
})
$('#l-retour').addEventListener('click', () => fermer())
const N = installer({
    get act() { return act }, get aut() { return aut }, get vue() { return vue }, get livre() { return livre }, get fiche() { return fiche },
    get position() { return position }, get ton() { return theme().ton }, R, aller: c => aller(c), pageDe: x => pageDe(x), outils: x => outils(x), garderSignets,
    garder: () => { enregistrer(fiche).catch(console.error); bientot() }, garderReglages: () => reglages.ecrire('marge-affichage', R),
})
// marges, et touchers reçus pendant qu'une page tourne
gestes($('#page'), document)
