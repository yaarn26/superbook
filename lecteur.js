// Lecture : ouverture, gestes, réglages d'affichage, sommaire, signets, recherche.
import './moteur/view.js'
import { ouvrirLivre } from './formats.js'
import { lireFichier, enregistrer, reglages } from './stockage.js'
import { $, el, icone, feuille, fermerFeuille, annoncer } from './outils.js'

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
    justifie: true, cesure: true, gras: false, flux: 'paginated', assombrir: 0, colonnes: true, animation: true,
})
const sombre = matchMedia('(prefers-color-scheme: dark)')
const racine = $('#lecteur')
let vue, livre, fiche, quitter, verrouEcran, position, jeton = 0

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
    racine.style.setProperty('--plume', t.f)
    racine.dataset.ton = t.ton
    const f = $('#feuille')
    if (f.open && !racine.hidden) f.dataset.ton = t.ton
    $('#voile').style.opacity = R.assombrir
    racine.classList.toggle('continu', R.flux === 'scrolled')
    const r = vue?.renderer
    if (!r) return
    if (vue.isFixedLayout) { racine.classList.toggle('inverse', !!fiche.inverse); return }
    const large = innerWidth > 700
    r.setAttribute('margin', '46px')
    r.setAttribute('gap', MARGES[R.marges][1])
    r.setAttribute('max-inline-size', large ? '680px' : '900px')
    r.setAttribute('max-column-count', R.colonnes ? '2' : '1')
    r.toggleAttribute('animated', R.animation && !matchMedia('(prefers-reduced-motion: reduce)').matches)
    if (r.getAttribute('flow') !== R.flux) r.setAttribute('flow', R.flux)
    r.setStyles(await css())
}
sombre.addEventListener('change', () => { if (fiche && R.theme === 'auto') appliquer() })

/* ---------- ouverture et fermeture ---------- */
const attraper = p => Promise.resolve(p).catch(e => { console.error(e); return '' })
const enRem = s => s.replace(/(font-size\s*:\s*)([\d.]+)(px|pt)/gi, (_, a, n, u) => `${a}${(n * (u.toLowerCase() === 'pt' ? 4 / 3 : 1) / 16).toFixed(4)}rem`)

export const ouvrir = async (f, auRetour) => {
    const moi = ++jeton
    fiche = f; quitter = auRetour
    racine.hidden = false
    racine.classList.remove('outils-la', 'images', 'inverse')
    document.documentElement.style.overflow = 'hidden'
    $('#l-titre').textContent = f.titre
    $('#pied-chap').textContent = 'Ouverture…'; $('#pied-pct').textContent = ''
    await appliquer()
    try {
        const blob = await lireFichier(f.id)
        if (!blob) throw new Error('fichier absent')
        livre = await ouvrirLivre(blob, f.format, f.titre)
        if (moi !== jeton) return livre.destroy?.()
        const fixe = livre.rendition?.layout === 'pre-paginated'
        if (fixe) {
            livre.dir = f.rtl ? 'rtl' : 'ltr'
            livre.rendition = { ...livre.rendition, spread: f.double ? livre.rendition.spread : 'none' }
        }
        livre.transformTarget?.addEventListener('data', ({ detail }) => {
            detail.data = attraper(detail.data)
            if (detail.type === 'text/css') detail.data = detail.data.then(d => typeof d === 'string' ? enRem(d) : d)
        })
        vue = document.createElement('foliate-view')
        vue.addEventListener('load', surPage)
        vue.addEventListener('relocate', surPosition)
        vue.addEventListener('external-link', e => {
            e.preventDefault()
            const u = e.detail.a.href || e.detail.href_
            if (/^(https?|mailto):/i.test(u)) window.open(u, '_blank', 'noopener')
        })
        $('#page').replaceChildren(vue)
        await vue.open(livre)
        if (moi !== jeton) return
        racine.classList.toggle('images', fixe)
        $('#l-chercher').hidden = fixe
        $('#l-curseur').dir = livre.dir === 'rtl' ? 'rtl' : 'ltr'
        await appliquer()
        await vue.init({ lastLocation: f.position, showTextStart: false })
        // position illisible : on repart du début plutôt que d'afficher une page blanche
        if (!vue.lastLocation && moi === jeton) { await vue.renderer.goTo({ index: 0, anchor: 0 }) }
        f.ouvert = Date.now()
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
    try { vue?.close() } catch (e) { console.warn(e) }
    try { livre?.destroy?.() } catch (e) { console.warn(e) }
    $('#page').replaceChildren()
    verrouEcran?.release?.().catch(() => {})
    vue = livre = fiche = position = verrouEcran = null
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

const surPosition = ({ detail: d }) => {
    if (!fiche) return
    position = d
    const n = d.section?.total ?? 1, i = d.section?.current ?? 0
    const fin = d.fraction > (R.flux === 'scrolled' && !vue.isFixedLayout ? .985 : .995)
    fiche.position = d.cfi
    fiche.progression = fin ? 1 : Math.min(d.fraction ?? 0, .99)
    if (fin && n * (d.location?.total ?? 1) > 1) fiche.fini = true
    fiche.reste = vue.isFixedLayout ? null : d.time?.total
    clearTimeout(sauvegarde)
    sauvegarde = setTimeout(() => fiche && enregistrer(fiche).catch(console.error), 700)
    const chap = d.tocItem?.label?.trim() ?? ''
    $('#pied-chap').textContent = chap; $('#pied-pct').textContent = pct(fiche.progression)
    $('#l-chap').textContent = vue.isFixedLayout ? (chap || `Page ${i + 1} sur ${n}`)
        : chap || `Encore ${duree(d.time?.total ?? 0)}`
    $('#l-pos').textContent = vue.isFixedLayout && chap ? `${i + 1} / ${n}` : pct(fiche.progression)
    if (!glisse) reglerCurseur(d.fraction ?? 0)
    $('#l-signet').setAttribute('aria-pressed', !!signetIci())
    $('#l-signet').setAttribute('aria-label', signetIci() ? 'Retirer le signet' : 'Ajouter un signet')
}
const curseur = $('#l-curseur')
const reglerCurseur = v => { curseur.value = v; curseur.style.setProperty('--p', `${v * 100}%`) }
curseur.addEventListener('input', () => {
    glisse = true
    curseur.style.setProperty('--p', `${curseur.value * 100}%`)
    $('#l-pos').textContent = pct(+curseur.value)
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
export const tourner = sens => {
    if (!vue) return
    dezoomer()
    return (sens < 0 ? vue.goLeft() : vue.goRight())
}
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

const surPage = ({ detail: { doc } }) => {
    if (!vue.isFixedLayout) {
        // repère le texte courant, pour justifier sans toucher aux titres ni aux vers centrés
        const w = doc.defaultView
        for (const n of doc.querySelectorAll('p, li, dd, blockquote, div')) {
            if (n.localName === 'div' && n.querySelector('p, div, table, ul, ol, h1, h2, h3')) continue
            if (/^(start|left|justify|-webkit-auto|-webkit-left)$/.test(w.getComputedStyle(n).textAlign)) n.dataset.corps = ''
        }
        for (const n of doc.querySelectorAll('[style*="font-size"]')) n.setAttribute('style', enRem(n.getAttribute('style')))
    } else doc.documentElement.style.touchAction = 'none'

    const ici = (x, y) => { const e = echelle(doc); return e ? [e.r.left + x * e.k, e.r.top + y * e.k] : [x, y] }
    let d = null
    const choisi = () => { const s = doc.getSelection(); return s && !s.isCollapsed }
    doc.addEventListener('touchstart', e => {
        const t = e.touches[0]
        if (e.touches.length === 2 && vue.isFixedLayout) {
            const [a, b] = e.touches
            const [mx, my] = ici((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2)
            d = { pince: Math.hypot(a.screenX - b.screenX, a.screenY - b.screenY), mx, my, f: 1 }
            clearTimeout(attente)
        } else d = { x: t.screenX, y: t.screenY, lx: t.screenX, ly: t.screenY, t: Date.now(), sel: choisi() }
    }, { passive: true })
    doc.addEventListener('touchmove', e => {
        if (!d || !vue?.isFixedLayout) return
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
        if (g.pince) {
            if (e.touches.length) return
            d = null; ignorerClic = Date.now()
            vue.renderer.style.transform = ''
            if (g.f !== 1) zoomer(g.f, g.mx, g.my)
            return
        }
        d = null
        const t = e.changedTouches[0], dx = t.screenX - g.x, dy = t.screenY - g.y
        if (vue.isFixedLayout) {
            vue.renderer.style.transform = ''
            if (!zoome && Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) { ignorerClic = Date.now(); return tourner(dx > 0 ? -1 : 1) }
        }
        if (Math.hypot(dx, dy) > 9) { ignorerClic = Date.now(); return }
        if (Date.now() - g.t > 450 || g.sel || choisi()) return
        if (e.target.closest?.('a[href]')) return
        ignorerClic = Date.now()
        toucher(...ici(t.clientX, t.clientY))
    }
    doc.addEventListener('touchend', fin)
    doc.addEventListener('touchcancel', () => { d = null; if (vue) vue.renderer.style.transform = '' })
    doc.addEventListener('click', e => {
        if (Date.now() - ignorerClic < 600 || choisi() || e.target.closest?.('a[href]')) return
        toucher(...ici(e.clientX, e.clientY))
    })
    doc.addEventListener('wheel', e => {
        if (vue.isFixedLayout && zoome) vue.renderer.scrollBy(e.deltaX, e.deltaY)
        else if (R.flux !== 'scrolled' || vue.isFixedLayout) molette(e)
    }, { passive: true })
    doc.addEventListener('keydown', clavier)
}
let derniereMolette = 0
const molette = e => {
    const v = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX
    if (Math.abs(v) < 12 || Date.now() - derniereMolette < 380) return
    derniereMolette = Date.now()
    v > 0 ? vue.next() : vue.prev()
}
const clavier = e => {
    if (!vue || $('#feuille').open || e.target.localName === 'input') return
    const f = { ArrowLeft: () => tourner(-1), ArrowRight: () => tourner(1), PageUp: () => vue.prev(), PageDown: () => vue.next(),
        ' ': () => e.shiftKey ? vue.prev() : vue.next(), Escape: () => zoome ? dezoomer() : fermer() }[e.key]
    if (f) { e.preventDefault(); f() }
}
addEventListener('keydown', clavier)
// marges autour des pages d'images : même comportement qu'une page
$('#page').addEventListener('click', e => { if (vue && Date.now() - ignorerClic > 600) toucher(e.clientX, e.clientY) })

/* ---------- signets ---------- */
const signetIci = () => fiche?.signets.find(s => s.cfi === position?.cfi)
$('#l-signet').addEventListener('click', () => {
    if (!position) return
    const s = signetIci()
    if (s) fiche.signets = fiche.signets.filter(x => x !== s)
    else {
        const extrait = vue.isFixedLayout ? `Page ${position.section.current + 1}` : (position.range?.toString().replace(/\s+/g, ' ').trim().slice(0, 90) ?? '')
        fiche.signets.push({ cfi: position.cfi, f: position.fraction ?? 0, chap: position.tocItem?.label?.trim() ?? '', extrait })
        fiche.signets.sort((a, b) => a.f - b.f)
    }
    enregistrer(fiche)
    $('#l-signet').setAttribute('aria-pressed', !s)
})

/* ---------- feuilles ---------- */
const aller = cible => { fermerFeuille(); outils(false); dezoomer(); vue.goTo(cible) }

const montrerSommaire = (onglet = 'chapitres') => {
    const corps = feuille('Sommaire', { ton: theme().ton })
    const contenu = el('div')
    const choix = segments([['chapitres', 'Chapitres'], ['signets', 'Signets']], onglet, remplir)
    corps.append(choix, contenu)
    function remplir(v) {
        contenu.replaceChildren()
        if (v === 'signets') {
            if (!fiche.signets.length) contenu.append(el('p', { class: 'note' }, 'Aucun signet. Touche le ruban en haut à droite pendant la lecture pour en poser un.'))
            for (const s of fiche.signets) contenu.append(el('button', { class: 'ligne', onclick: () => aller(s.cfi) },
                el('span', {}, s.extrait || s.chap || 'Signet', el('small', {}, [s.extrait && s.chap, pct(s.f)].filter(Boolean).join(' · ')))))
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

let rechercheEnCours = 0
$('#l-chercher').addEventListener('click', () => {
    const corps = feuille('Chercher dans le livre', { ton: theme().ton, fermeture: () => { rechercheEnCours++; vue?.clearSearch() } })
    const champ = el('input', { class: 'champ', type: 'search', placeholder: 'Mot ou phrase', enterkeyhint: 'search', 'aria-label': 'Mot ou phrase' })
    const etat = el('p', { class: 'note', role: 'status' }), liste = el('div')
    const lancer = async () => {
        const query = champ.value.trim(), moi = ++rechercheEnCours
        liste.replaceChildren(); etat.textContent = ''
        if (query.length < 2) return
        let n = 0
        etat.textContent = 'Recherche…'
        for await (const r of vue.search({ query, defaultLocale: 'fr' })) {
            if (moi !== rechercheEnCours) return
            if (r === 'done') break
            for (const { cfi, excerpt: x } of r.subitems ?? []) {
                if (++n > 200) break
                liste.append(el('button', { class: 'ligne', onclick: () => aller(cfi) },
                    el('span', {}, x.pre, el('mark', {}, x.match), x.post, el('small', {}, r.label?.trim() ?? ''))))
            }
            if (n > 200) break
        }
        etat.textContent = n > 200 ? 'Les 200 premiers résultats sont affichés. Précise ta recherche.'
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
const bascule = (nom, aide, etat, f) => {
    const i = el('input', { type: 'checkbox', role: 'switch' })
    i.checked = etat
    i.addEventListener('change', () => f(i.checked))
    return el('label', { class: 'bascule' }, el('span', {}, nom, aide ? el('small', {}, aide) : ''), i)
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
    corps.append(bloc('Thème', themes),
        glissiere('Assombrir', 0, .7, .05, R.assombrir, v => v ? pct(v) : 'Non', v => { R.assombrir = v; appliquer() }))

    if (vue.isFixedLayout) {
        const rouvrir = async () => {
            const f = fiche, r = quitter
            await enregistrer(f)
            fermerFeuille()
            quitter = null
            await fermer()
            ouvrir(f, r)
        }
        corps.append(
            bascule('Lecture de droite à gauche', 'Pour les mangas', fiche.rtl, v => { fiche.rtl = v; rouvrir() }),
            bascule('Doubles pages', 'Quand l’écran est à l’horizontale', fiche.double, v => { fiche.double = v; rouvrir() }),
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
        bloc('Défilement', segments([['paginated', 'Page par page'], ['scrolled', 'Continu']], R.flux, v => { R.flux = v; appliquer() })),
        bascule('Texte justifié', '', R.justifie, v => { R.justifie = v; appliquer() }),
        bascule('Couper les mots', 'Évite les grands blancs entre les mots', R.cesure, v => { R.cesure = v; appliquer() }),
        bascule('Texte en gras', '', R.gras, v => { R.gras = v; appliquer() }),
        bascule('Deux colonnes', 'Quand l’écran est large', R.colonnes, v => { R.colonnes = v; appliquer() }),
        bascule('Animer les pages', '', R.animation, v => { R.animation = v; appliquer() }))
})
$('#l-retour').addEventListener('click', () => fermer())
