// Surlignages, notes et signets annotés. Chaque élément est daté : la version la plus récente gagne à la synchro.
import { Overlayer } from './moteur/overlayer.js'
import { compare } from './moteur/epubcfi.js'
import { $, el, icone, feuille, fermerFeuille, annoncer } from './outils.js'

export const COULEURS = { jaune: ['Jaune', '#f5c526'], vert: ['Vert', '#4fbf78'], bleu: ['Bleu', '#4a9dff'], rose: ['Rose', '#ff6d92'] }
const teinte = n => (COULEURS[n.couleur] ?? COULEURS.jaune)[1]
export const vivantes = f => (f?.notes ?? []).filter(n => !n.supprime)
const nouvelId = () => crypto.randomUUID?.() ?? String(Date.now() + Math.random())
const net = s => s.replace(/\s+/g, ' ').trim()

// rectangles du texte seulement (ceux d'un Range englobent aussi les blocs entiers)
const rectangles = range => {
    const r = [], doc = range.startContainer.ownerDocument
    const racine = range.commonAncestorContainer
    const un = (n, a, b) => { if (b > a) { const x = doc.createRange(); x.setStart(n, a); x.setEnd(n, b); r.push(...x.getClientRects()) } }
    if (racine.nodeType === 3) un(racine, range.startOffset, range.endOffset)
    else {
        const w = doc.createTreeWalker(racine, 4)
        for (let n; (n = w.nextNode());) if (range.intersectsNode(n) && /\S/.test(n.data))
            un(n, n === range.startContainer ? range.startOffset : 0, n === range.endContainer ? range.endOffset : n.length)
    }
    return r.filter(q => q.width > .5)
}
const dessiner = (_, { range, note }) => {
    const rects = rectangles(range)
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    g.append(Overlayer.highlight(rects, { color: teinte(note) }))
    if (note.note && rects.length) { // une pastille signale une note écrite
        const q = rects.at(-1), c = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
        for (const [k, v] of Object.entries({ cx: q.right + 1, cy: q.top + 1, r: 4.5, fill: teinte(note) })) c.setAttribute(k, v)
        g.append(c)
    }
    return g
}

// ctx : accès à l'état du lecteur (feuillets, fiche, position, réglages)
export const installer = ctx => {
    const barre = $('#selection')
    let choix = null, minuterie, enMain = 0
    const estPDF = () => !!ctx.livre?.annoter

    const ranger = (a, b) => {
        try { if (a.cfi && b.cfi) return compare(a.cfi, b.cfi) } catch { /* ordre par position */ }
        return (a.page ?? 0) - (b.page ?? 0) || (a.parts?.[0]?.f ?? 0) - (b.parts?.[0]?.f ?? 0) || a.f - b.f || a.quand - b.quand
    }
    const liste = () => vivantes(ctx.fiche).sort(ranger)
    const garder = n => { n.maj = Date.now(); ctx.garder(); redessiner() }

    /* ---------- dessin ---------- */
    const tracerFixe = (o, doc, index) => { // EPUB à mise en page fixe
        doc.querySelector('#sb-notes')?.remove()
        const c = doc.createElement('div')
        c.id = 'sb-notes'
        c.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;mix-blend-mode:multiply'
        for (const n of vivantes(ctx.fiche)) {
            if (!n.cfi) continue
            try {
                const { index: i, anchor } = o.vue.resolveCFI(n.cfi)
                if (i !== index) continue
                const range = anchor(doc)
                o.plages.set(n.id, { doc, range })
                for (const q of rectangles(range)) {
                    const m = doc.createElement('div')
                    m.style.cssText = `position:absolute;left:${q.left + doc.defaultView.scrollX}px;top:${q.top + doc.defaultView.scrollY}px;width:${q.width}px;height:${q.height}px;background:${teinte(n)};opacity:.5`
                    c.append(m)
                }
            } catch (e) { console.warn(e) }
        }
        doc.body?.append(c)
    }
    const surFeuillet = o => {
        if (!o || !ctx.fiche) return
        if (o.livre.annoter) {
            const p = new Map()
            for (const n of vivantes(ctx.fiche)) if (n.parts) p.set(n.page, [...(p.get(n.page) ?? []), { id: n.id, parts: n.parts, couleur: teinte(n), pastille: !!n.note }])
            return o.livre.annoter(p)
        }
        if (!o.vue.renderer) return
        if (o.vue.isFixedLayout) {
            o.plages.clear()
            for (const { doc } of o.vue.renderer.getContents()) if (o.numeros.has(doc)) tracerFixe(o, doc, o.numeros.get(doc))
            return
        }
        for (const cfi of o.traces) o.vue.deleteAnnotation({ value: cfi })
        o.traces.clear(); o.plages.clear()
        for (const n of vivantes(ctx.fiche)) if (n.cfi) { o.traces.add(n.cfi); o.vue.addAnnotation({ value: n.cfi, note: n }) }
    }
    const redessiner = () => { surFeuillet(ctx.act); surFeuillet(ctx.aut) }
    const brancher = o => { // un nouveau feuillet
        o.traces = new Set(); o.plages = new Map(); o.numeros = new WeakMap()
        o.vue.addEventListener('create-overlay', () => surFeuillet(o))
        o.vue.addEventListener('draw-annotation', ({ detail: { draw, annotation, doc, range } }) => {
            if (!annotation.note) return
            o.plages.set(annotation.note.id, { doc, range })
            draw(dessiner, { range, note: annotation.note })
        })
        o.vue.addEventListener('load', ({ detail: { doc, index } }) => {
            o.numeros.set(doc, index)
            if (o.vue.isFixedLayout && !o.livre.annoter) tracerFixe(o, doc, index)
            surveiller(o, doc, index)
        })
        if (o.livre.annoter) surFeuillet(o)
    }
    // surlignage situé sous le doigt
    const sous = (doc, x, y) => {
        const o = ctx.act
        if (!o) return null
        const dedans = q => x >= q.left - 3 && x <= q.right + 3 && y >= q.top - 3 && y <= q.bottom + 3
        let id
        if (o.livre.annoter) id = [...doc.querySelectorAll('#notes [data-id]')].reverse().find(m => dedans(m.getBoundingClientRect()))?.dataset.id
        else for (const [k, p] of o.plages) if (p.doc === doc && rectangles(p.range).some(dedans)) id = k
        return id ? vivantes(ctx.fiche).find(n => n.id === id) : null
    }

    /* ---------- sélection ---------- */
    const cacher = () => { choix = null; barre.hidden = true }
    const surveiller = (o, doc, index) => doc.addEventListener('selectionchange', () => {
        clearTimeout(minuterie)
        minuterie = setTimeout(() => {
            if (Date.now() - enMain < 700) return
            const s = doc.getSelection()
            if (o !== ctx.act || !s?.rangeCount || s.isCollapsed || !net(s.toString())) { if (!choix || choix.doc === doc) cacher(); return }
            choix = { o, doc, index, range: s.getRangeAt(0).cloneRange(), 
                // dans un PDF, un mot coupé en fin de ligne est recollé
                texte: net(o.livre.annoter ? s.toString().replace(/(\p{L})[-\u00ad\u2010]\r?\n(?=\p{Ll})/gu, '$1') : s.toString()).slice(0, 4000) }
            ctx.outils(false)
            barre.hidden = false
        }, 220)
    })
    const creer = (couleur, ecrire) => {
        if (!choix) return
        const { o, doc, index, range, texte } = choix
        const lieu = o.livre.annoter ? { page: index, parts: o.livre.selection(index, range) } : { cfi: o.vue.getCFI(index, range) }
        if (lieu.parts && !lieu.parts.length) return cacher()
        const meme = lieu.cfi && vivantes(ctx.fiche).find(n => n.cfi === lieu.cfi)
        const n = meme ?? { id: nouvelId(), ...lieu, texte, note: '', chap: ctx.position?.tocItem?.label?.trim() ?? '', f: ctx.position?.fraction ?? 0, p: [ctx.fiche.page, ctx.fiche.pages], quand: Date.now() }
        n.couleur = couleur
        if (!meme) (ctx.fiche.notes ??= []).push(n)
        ctx.R.couleur = couleur; ctx.garderReglages()
        doc.getSelection()?.removeAllRanges()
        cacher(); garder(n)
        if (ecrire) ouvrirNote(n, true)
    }
    const copier = async t => {
        try { await navigator.clipboard.writeText(t); annoncer('Texte copié', { duree: 2000 }) }
        catch { annoncer('La copie n’est pas autorisée ici.') }
    }
    // toucher la barre ne doit pas faire perdre la sélection
    barre.addEventListener('pointerdown', e => { enMain = Date.now(); e.preventDefault() })
    for (const [k, [nom, c]] of Object.entries(COULEURS)) barre.append(el('button', { class: 'pastille', style: `--c:${c}`, 'aria-label': `Surligner en ${nom.toLowerCase()}`, onclick: () => creer(k) }))
    barre.append(el('button', { class: 'agir', onclick: () => creer(ctx.R.couleur ?? 'jaune', true) }, icone('crayon'), 'Note'),
        el('button', { class: 'agir', onclick: () => { const t = choix?.texte; if (t) copier(t); choix?.doc.getSelection()?.removeAllRanges(); cacher() } }, icone('pile'), 'Copier'))

    /* ---------- feuilles ---------- */
    const zoneTexte = (valeur, indication, sauver) => {
        const z = el('textarea', { class: 'champ zone', rows: '4', placeholder: indication, 'aria-label': indication })
        z.value = valeur
        let t
        z.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => sauver(z.value.trim()), 500) })
        z.finir = () => { clearTimeout(t); if (z.value.trim() !== valeur) sauver(z.value.trim()) }
        return z
    }
    const ouvrirNote = (n, ecrire) => {
        let z
        const c = feuille('Surlignage', { ton: ctx.ton, leger: true, fermeture: () => { if (!n.supprime) z.finir() } })
        ctx.outils(false)
        z = zoneTexte(n.note ?? '', 'Écris une note…', t => { if (t !== n.note) { n.note = t; garder(n) } })
        const rang = el('div', { class: 'couleurs', role: 'group', 'aria-label': 'Couleur' })
        for (const [k, [nom, t]] of Object.entries(COULEURS)) rang.append(el('button', { class: 'pastille', style: `--c:${t}`, 'aria-label': nom, 'aria-pressed': n.couleur === k, onclick: e => {
            n.couleur = k; ctx.R.couleur = k; ctx.garderReglages(); garder(n)
            for (const b of rang.children) b.setAttribute('aria-pressed', b === e.currentTarget)
        } }))
        c.append(el('blockquote', { class: 'citation', style: `--c:${teinte(n)}` }, n.texte), rang, z,
            el('div', { class: 'deux' }, el('button', { class: 'puce', onclick: () => copier(n.note ? `${n.texte}\n\n${z.value.trim()}` : n.texte) }, 'Copier'),
                el('button', { class: 'puce danger', onclick: () => supprimer(n) }, 'Supprimer')))
        if (ecrire) z.focus()
    }
    const supprimer = n => {
        const copie = { ...n }
        // on garde une trace de la suppression, pour les autres appareils
        const i = ctx.fiche.notes.indexOf(n), f = ctx.fiche
        n.supprime = true
        f.notes[i] = { id: n.id, supprime: true, maj: Date.now() }
        fermerFeuille(); ctx.garder(); redessiner()
        annoncer('Surlignage supprimé', { libelle: 'Annuler', action: () => {
            const j = f.notes.findIndex(x => x.id === copie.id)
            if (j < 0 || ctx.fiche !== f) return
            f.notes[j] = copie; garder(copie)
        } })
    }
    const page = n => n.parts ? n.page + 1 : ctx.pageDe(n)
    const remplir = zone => {
        const l = liste()
        if (!l.length) {
            zone.append(el('p', { class: 'note' }, ctx.vue.isFixedLayout && !estPDF() && !ctx.livre.sections.some(s => s.createDocument)
                ? 'Ce livre est fait d’images : on ne peut pas y surligner de texte. Pose un signet, tu pourras lui ajouter une note.'
                : 'Aucun surlignage. Appuie longuement sur un mot, étends la sélection, puis choisis une couleur ou « Note ».'))
        }
        for (const n of l) zone.append(el('div', { class: 'ligne' }, el('button', { class: 'corps-note', style: `--c:${teinte(n)}`, onclick: () => ctx.aller(n.parts ? n.page : n.cfi) },
            el('q', {}, n.texte), n.note ? el('b', {}, n.note) : null, el('small', {}, [n.chap, `Page ${page(n)}`].filter(Boolean).join(' · '))),
        el('button', { class: 'plume', 'aria-label': 'Modifier', onclick: () => ouvrirNote(n) }, icone('crayon'))))
        if (l.length || ctx.fiche.signets.some(s => s.note)) zone.append(el('button', { class: 'ligne', onclick: exporter }, icone('envoi'), el('span', {}, 'Partager mes notes')))
    }
    const exporter = async () => {
        const f = ctx.fiche, l = liste(), s = f.signets.filter(x => x.note)
        const t = [f.titre, f.auteur, '', ...l.flatMap(n => [`« ${n.texte} »`, ...(n.note ? [n.note] : []), `(${[n.chap, `page ${page(n)}`].filter(Boolean).join(', ')})`, '']),
            ...(s.length ? ['Signets', '', ...s.flatMap(x => [x.note, `(page ${ctx.pageDe(x)})`, ''])] : [])].filter((x, i) => x || i > 1).join('\n')
        const nom = `Notes - ${f.titre.replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 80) || 'livre'}.txt`
        const fichier = new File([t], nom, { type: 'text/plain' })
        if (navigator.canShare?.({ files: [fichier] })) try { return await navigator.share({ files: [fichier] }) } catch (e) { if (e.name === 'AbortError') return }
        const u = URL.createObjectURL(fichier)
        el('a', { href: u, download: nom }).click()
        setTimeout(() => URL.revokeObjectURL(u), 60000)
    }
    const noterSignet = s => {
        let z
        const c = feuille('Signet', { ton: ctx.ton, fermeture: () => z.finir() })
        z = zoneTexte(s.note ?? '', 'Écris une note…', t => { if (ctx.fiche?.signets.includes(s)) { s.note = t; ctx.garderSignets() } })
        c.append(el('p', { class: 'note', style: 'padding-top:0' }, [s.extrait || s.chap, `Page ${ctx.pageDe(s)}`].filter(Boolean).join(' · ')), z,
            el('div', { class: 'deux' }, el('button', { class: 'puce danger', onclick: () => { ctx.fiche.signets = ctx.fiche.signets.filter(x => x !== s); ctx.garderSignets(); fermerFeuille() } }, 'Supprimer le signet')))
        z.focus()
    }
    addEventListener('notes-changees', () => { if (ctx.fiche) redessiner() })
    return { brancher, sous, cacher, ouvrirNote, remplir, noterSignet, occupee: () => !barre.hidden }
}
