// Reconnaissance des formats, import et ouverture des livres.
import { makeBook } from './moteur/view.js'

export class ErreurLivre extends Error {}

const ext = nom => nom.toLowerCase().match(/\.(fb2\.zip|kepub\.epub|[a-z0-9]+)$/)?.[1] ?? ''
const octets = async (f, a, b) => new Uint8Array(await f.slice(a, b).arrayBuffer())
const ascii = u => String.fromCharCode(...u)
const estImage = n => /\.(jpe?g|png|gif|webp|avif|bmp)$/i.test(n) && !/(^|\/)(__MACOSX\/|\._)/.test(n)

const listerZip = async file => {
    const { configure, ZipReader, BlobReader, TextWriter } = await import('./moteur/vendor/zip.js')
    configure({ useWebWorkers: false })
    const entrees = await new ZipReader(new BlobReader(file)).getEntries()
    return {
        noms: entrees.map(e => e.filename),
        texte: n => entrees.find(e => e.filename === n)?.getData(new TextWriter()),
    }
}

// CBR, CB7, CBT : converti une fois en CBZ, bien plus rapide à relire
const versCBZ = async file => {
    const { Archive } = await import('./moteur/vendor/libarchive/libarchive.js')
    const { Zip, ZipPassThrough } = await import('./moteur/vendor/zip-ecriture.js')
    Archive.init({ workerUrl: new URL('./moteur/vendor/libarchive/worker-bundle.js', import.meta.url).href })
    const archive = await Archive.open(file)
    try {
        if (await archive.hasEncryptedData()) throw new ErreurLivre('Cette archive est protégée par un mot de passe.')
        const pages = (await archive.getFilesArray())
            .filter(({ file, path }) => estImage(path + file.name))
        if (!pages.length) throw new ErreurLivre('Aucune image trouvée dans cette archive.')
        const morceaux = []
        const zip = new Zip((err, data) => { if (err) throw err; morceaux.push(new Blob([data])) })
        for (const { file, path } of pages) {
            const contenu = await file.extract()
            const e = new ZipPassThrough(path + file.name)
            zip.add(e)
            e.push(new Uint8Array(await contenu.arrayBuffer()), true)
        }
        zip.end()
        return new Blob(morceaux, { type: 'application/vnd.comicbook+zip' })
    } finally { archive.close?.() }
}

// Renvoie { format, blob } prêt à stocker, ou lève une ErreurLivre lisible
export const reconnaitre = async file => {
    const e = ext(file.name)
    const t = await octets(file, 0, 80)
    const debut = ascii(t.slice(0, 8))
    if (!file.size) throw new ErreurLivre('Le fichier est vide.')
    if (debut.startsWith('%PDF-')) return { format: 'pdf', blob: file }
    if (debut.startsWith('Rar!') || (t[0] === 0x37 && t[1] === 0x7a && t[2] === 0xbc) || e === 'cbt')
        return { format: 'cbz', blob: await versCBZ(file) }
    if (debut.startsWith('CONT') || debut.includes('DRMION') || ['kfx', 'kfx-zip', 'kpf'].includes(e))
        throw new ErreurLivre('Le format KFX de Kindle est verrouillé. Cherche une version AZW3 ou EPUB.')
    if (debut.startsWith('PK\x03\x04')) {
        const { noms, texte } = await listerZip(file).catch(() => {
            throw new ErreurLivre('Le fichier est incomplet ou abîmé. Télécharge-le à nouveau.')
        })
        if (noms.includes('META-INF/container.xml')) {
            const chiffre = await texte('META-INF/encryption.xml') ?? ''
            const algos = [...chiffre.matchAll(/EncryptionMethod[^>]*Algorithm="([^"]+)"/g)].map(m => m[1])
            if (noms.includes('META-INF/license.lcpl') || noms.includes('META-INF/sinf.xml')
                || algos.some(a => !/idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc/.test(a)))
                throw new ErreurLivre('Ce livre est protégé par DRM : seule l’app du vendeur peut l’ouvrir.')
            return { format: 'epub', blob: file }
        }
        if (noms.some(n => /\.fb2$/i.test(n))) return { format: 'fbz', blob: file }
        if (noms.some(estImage) && !noms.includes('[Content_Types].xml')) return { format: 'cbz', blob: file }
        throw new ErreurLivre(noms.includes('[Content_Types].xml')
            ? 'Les documents Word ne sont pas pris en charge. Exporte-le en EPUB ou PDF.'
            : 'Cette archive ne contient pas de livre lisible.')
    }
    if (ascii(t.slice(60, 68)) === 'BOOKMOBI') {
        const v = new DataView((await octets(file, 78, 82)).buffer)
        const chiffrement = new DataView((await octets(file, v.getUint32(0) + 12, v.getUint32(0) + 14)).buffer)
        if (chiffrement.getUint16(0)) throw new ErreurLivre('Ce livre Kindle est protégé par DRM : seule l’app Kindle peut l’ouvrir.')
        return { format: /^azw/.test(e) ? e : 'mobi', blob: file }
    }
    const tete = new TextDecoder().decode(await octets(file, 0, 2000))
    if (e === 'fb2' || /<FictionBook/.test(tete)) return { format: 'fb2', blob: file }
    if (['html', 'htm', 'xhtml'].includes(e)) return { format: 'html', blob: file }
    if (['md', 'markdown'].includes(e)) return { format: 'md', blob: file }
    if (['txt', 'text', ''].includes(e) && !tete.includes('\0')) return { format: 'txt', blob: file }
    throw new ErreurLivre(`Le format ${e ? '.' + e : 'de ce fichier'} n’est pas pris en charge.`)
}

const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const decoder = async blob => {
    const b = new Uint8Array(await blob.arrayBuffer())
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b)
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b)
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b) }
    catch { return new TextDecoder('windows-1252').decode(b) }
}

const enLigne = s => esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|\W)[*_](.+?)[*_](?=\W|$)/g, '$1<em>$2</em>')
const paragraphes = (texte, md) => texte.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean).map(p => {
    if (md) {
        const h = p.match(/^(#{1,6})\s+(.+)$/)
        if (h) return `<h${h[1].length}>${enLigne(h[2])}</h${h[1].length}>`
        if (/^([-*_]\s*){3,}$/.test(p)) return '<hr>'
        if (/^[-*+] /.test(p)) return `<ul>${p.split(/\n(?=[-*+] )/).map(l => `<li>${enLigne(l.replace(/^[-*+] /, ''))}</li>`).join('')}</ul>`
        if (/^>/.test(p)) return `<blockquote><p>${enLigne(p.replace(/^> ?/gm, ''))}</p></blockquote>`
        return `<p>${enLigne(p)}</p>`
    }
    // texte brut : une ligne courte isolée par ligne = vers ou dialogue, sinon on recolle
    const lignes = p.split('\n')
    const colle = lignes.length > 1 && lignes.slice(0, -1).every(l => l.length > 50)
    return `<p>${lignes.map(l => esc(l.trim())).join(colle ? ' ' : '<br>')}</p>`
}).join('\n')

const TITRE = /^(?:(?:chapitre|chapter|partie|livre|acte)\s+[\divxlc]+\b.{0,80}|(?:prologue|épilogue|epilogue|préface|avant-propos)\b.{0,60})$/i

const livreTexte = async (blob, format, titre) => {
    const texte = (await decoder(blob)).replace(/^\ufeff/, '').replace(/\r\n?/g, '\n')
    let parties = [], langue
    if (format === 'html') {
        const doc = new DOMParser().parseFromString(texte, 'text/html')
        doc.querySelectorAll('script, iframe, object, embed, meta[http-equiv], base').forEach(n => n.remove())
        titre = doc.title.trim() || titre
        langue = doc.documentElement.lang
        parties = [{ titre, html: doc.documentElement.outerHTML }]
    } else {
        const md = format === 'md'
        let courante = { titre: null, lignes: [], taille: 0 }
        const fermer = () => { if (courante.lignes.some(l => l.trim())) parties.push(courante) }
        for (const l of texte.split('\n')) {
            const m = md ? l.match(/^#{1,2}\s+(.+)/)?.[1] : TITRE.test(l.trim()) ? l.trim() : null
            // sans chapitre repérable, on coupe tous les ~60 000 signes pour rester fluide
            if (m || (courante.taille > 60000 && !l.trim())) {
                fermer()
                courante = { titre: m, lignes: [], taille: 0 }
                if (m && !md) continue
            }
            courante.lignes.push(l)
            courante.taille += l.length
        }
        fermer()
        parties = parties.map(p => ({
            titre: p.titre,
            html: `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>${p.titre && !md ? `<h2>${esc(p.titre)}</h2>` : ''}${paragraphes(p.lignes.join('\n'), md)}</body></html>`,
        }))
    }
    if (!parties.length) throw new ErreurLivre('Aucun texte trouvé dans ce fichier.')
    const urls = new Map()
    return {
        metadata: { title: titre, language: langue || 'fr' },
        sections: parties.map((p, id) => ({
            id, size: p.html.length,
            load: () => {
                if (!urls.has(id)) urls.set(id, URL.createObjectURL(new Blob([p.html], { type: 'text/html;charset=utf-8' })))
                return urls.get(id)
            },
            createDocument: () => new DOMParser().parseFromString(p.html, 'text/html'),
        })),
        toc: parties.flatMap((p, i) => p.titre ? [{ label: p.titre, href: String(i) }] : []),
        resolveHref: h => h.startsWith('#')
            ? { index: 0, anchor: d => d.getElementById(decodeURIComponent(h.slice(1))) ?? 0 } : { index: Number(h) || 0 },
        splitTOCHref: h => [Number(h), null],
        getTOCFragment: d => d.documentElement,
        isExternal: h => /^\w+:/.test(h),
        getCover: () => null,
        destroy: () => urls.forEach(u => URL.revokeObjectURL(u)),
    }
}

const EXT = { cbz: 'cbz', fbz: 'fbz', fb2: 'fb2' }
export const ouvrirLivre = async (blob, format, titre = '') => {
    if (['txt', 'md', 'html'].includes(format)) return livreTexte(blob, format, titre)
    return makeBook(new File([blob], `livre.${EXT[format] ?? 'bin'}`))
}

const texte = x => !x ? '' : typeof x === 'string' ? x : (x.fr ?? Object.values(x)[0] ?? '')
const personne = x => Array.isArray(x) ? x.map(personne).filter(Boolean).join(', ')
    : typeof x === 'string' ? x : texte(x?.name)
const serieDe = m => {
    const s = [m.belongsTo?.series].flat()[0]
    const nom = texte(s?.name).trim()
    return nom ? { nom, tome: Number.isFinite(+s.position) ? +s.position : null } : null
}
const nomPropre = nom => nom.replace(/\.(fb2\.zip|kepub\.epub|[a-z0-9]{2,5})$/i, '').replace(/_+/g, ' ').trim()

const reduire = async blob => {
    const url = URL.createObjectURL(blob)
    try {
        const img = new Image()
        img.src = url
        await img.decode()
        const r = Math.min(1, 520 / img.naturalWidth)
        const c = document.createElement('canvas')
        c.width = Math.round(img.naturalWidth * r)
        c.height = Math.round(img.naturalHeight * r)
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
        return await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.86))
    } catch { return null } finally { URL.revokeObjectURL(url) }
}

export const preparer = async file => {
    const { format, blob } = await reconnaitre(file)
    const nom = nomPropre(file.name)
    let livre
    try { livre = await ouvrirLivre(blob, format, nom) }
    catch (e) {
        if (e instanceof ErreurLivre) throw e
        console.error(e)
        throw new ErreurLivre(e?.name === 'PasswordException'
            ? 'Ce PDF est protégé par un mot de passe.' : 'Le fichier semble abîmé, impossible de l’ouvrir.')
    }
    let couverture = null
    try { const c = await livre.getCover?.(); if (c) couverture = await reduire(c) } catch (e) { console.warn(e) }
    const m = livre.metadata ?? {}
    const fiche = {
        id: crypto.randomUUID?.() ?? String(Date.now() + Math.random()),
        nom: file.name, taille: file.size, format,
        titre: format === 'cbz' ? nom : texte(m.title).trim() || nom,
        auteur: personne(m.author).trim(),
        serie: serieDe(m), couverture, ajout: Date.now(), ouvert: 0, position: null, progression: 0, fini: false,
        signets: [], rtl: livre.dir === 'rtl', double: true, inverse: false,
    }
    try { livre.destroy?.() } catch { /* sans gravité */ }
    // copie en mémoire : sur iOS, un File choisi peut devenir illisible après coup
    return { fiche, blob: new Blob([await blob.arrayBuffer()], { type: blob.type }) }
}
