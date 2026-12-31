const pdfjsPath = path => new URL(`vendor/pdfjs/${path}`, import.meta.url).toString()

import * as pdfjsLib from './vendor/pdfjs/pdf.js'
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsPath('pdf.worker.js')

const fetchText = async url => await (await fetch(url)).text()

// https://raw.githubusercontent.com/mozilla/pdf.js/refs/tags/v5.5.207/web/text_layer_builder.css
const textLayerBuilderCSS = await fetchText(pdfjsPath('text_layer_builder.css'))

// https://raw.githubusercontent.com/mozilla/pdf.js/refs/tags/v5.5.207/web/annotation_layer_builder.css
const annotationLayerBuilderCSS = await fetchText(pdfjsPath('annotation_layer_builder.css'))

// [Marge] surlignage des résultats de recherche sur la couche de texte
const surligner = (doc, couche, marques, nom = 'marques') => {
    doc.querySelector(`#${nom}`)?.remove()
    if (!marques?.length || !couche) return
    const zone = doc.querySelector('.textLayer'), z = zone.getBoundingClientRect()
    if (!z.width) return
    const calque = doc.createElement('div')
    calque.id = nom
    calque.style.cssText = `position:absolute;left:0;top:0;width:${zone.offsetWidth}px;height:${zone.offsetHeight}px;pointer-events:none;mix-blend-mode:multiply`
    for (const { parts, choisie, id, couleur, pastille } of marques) for (const [k, { f, de, fin }] of parts.entries()) {
        const n = couche.textDivs[f]?.firstChild
        if (!n) continue
        const r = doc.createRange()
        r.setStart(n, Math.min(de, n.length)); r.setEnd(n, Math.min(fin, n.length))
        for (const q of r.getClientRects()) {
            const m = doc.createElement('div')
            m.style.cssText = `position:absolute;border-radius:3px;background:${couleur ?? (choisie ? '#ff9a7d' : '#ffe08a')};${couleur ? 'opacity:.55;' : ''}left:${(q.left - z.left) / z.width * 100}%;top:${(q.top - z.top) / z.height * 100}%;width:${q.width / z.width * 100}%;height:${q.height / z.height * 100}%`
            if (id) m.dataset.id = id
            calque.append(m)
            if (pastille && k === parts.length - 1) {
                const p = doc.createElement('div')
                p.style.cssText = `position:absolute;width:9px;height:9px;border-radius:50%;background:${couleur};margin:-5px 0 0 -4px;transform:scale(${z.width / zone.offsetWidth < 1 ? zone.offsetWidth / z.width : 1});left:${(q.right - z.left) / z.width * 100}%;top:${(q.top - z.top) / z.height * 100}%`
                calque.append(p)
            }
        }
    }
    zone.before(calque)
}

const render = async (page, doc, zoom, suivi) => {
    // [Marge] deux rendus rapprochés (zoom) : seul le dernier compte
    const tour = suivi.tour = (suivi.tour ?? 0) + 1
    suivi.couche?.cancel()
    suivi.couche = null
    // [Marge] iOS refuse les canvas de plus de ~16 millions de pixels
    const base = page.getViewport({ scale: zoom })
    const ratio = Math.min(devicePixelRatio, Math.sqrt(12e6 / (base.width * base.height)))
    const scale = zoom * ratio
    doc.documentElement.style.transform = `scale(${1 / ratio})`
    doc.documentElement.style.transformOrigin = 'top left'
    doc.documentElement.style.setProperty('--scale-factor', scale)
    const viewport = page.getViewport({ scale })

    // the canvas must be in the `PDFDocument`'s `ownerDocument`
    // (`globalThis.document` by default); that's where the fonts are loaded
    const canvas = document.createElement('canvas')
    canvas.height = viewport.height
    canvas.width = viewport.width
    const canvasContext = canvas.getContext('2d')
    await page.render({ canvasContext, viewport }).promise
    if (tour !== suivi.tour) return
    doc.querySelector('#canvas').replaceChildren(doc.adoptNode(canvas))

    const container = doc.querySelector('.textLayer')
    container.replaceChildren()
    const textLayer = new pdfjsLib.TextLayer({
        textContentSource: await page.streamTextContent(),
        container, viewport,
    })
    if (tour !== suivi.tour) return
    suivi.couche = textLayer
    try { await textLayer.render() }
    catch (e) { if (tour !== suivi.tour) return; throw e }
    if (tour !== suivi.tour) return
    suivi.doc = doc
    surligner(doc, textLayer, suivi.marques)
    surligner(doc, textLayer, suivi.notes, 'notes')

    // hide "offscreen" canvases appended to docuemnt when rendering text layer
    // https://github.com/mozilla/pdf.js/blob/642b9a5ae67ef642b9a8808fd9efd447e8c350e2/web/pdf_viewer.css#L51-L58
    for (const canvas of document.querySelectorAll('.hiddenCanvasElement'))
        Object.assign(canvas.style, {
            position: 'absolute',
            top: '0',
            left: '0',
            width: '0',
            height: '0',
            display: 'none',
        })

    // fix text selection
    // https://github.com/mozilla/pdf.js/blob/642b9a5ae67ef642b9a8808fd9efd447e8c350e2/web/text_layer_builder.js#L105-L107
    const endOfContent = document.createElement('div')
    endOfContent.className = 'endOfContent'
    container.append(endOfContent)
    // TODO: this only works in Firefox; see https://github.com/mozilla/pdf.js/pull/17923
    container.onpointerdown = () => container.classList.add('selecting')
    container.onpointerup = () => container.classList.remove('selecting')

    const div = doc.querySelector('.annotationLayer')
    div.replaceChildren()
    const linkService = {
        goToDestination: () => {},
        getDestinationHash: dest => JSON.stringify(dest),
        addLinkAttributes: (link, url) => link.href = url,
    }
    await new pdfjsLib.AnnotationLayer({ page, viewport, div, linkService })
        .render({ annotations: await page.getAnnotations() })
}

const renderPage = async (page, getImageBlob, suivi) => {
    const viewport = page.getViewport({ scale: 1 })
    if (getImageBlob) {
        const canvas = document.createElement('canvas')
        canvas.height = viewport.height
        canvas.width = viewport.width
        const canvasContext = canvas.getContext('2d')
        await page.render({ canvasContext, viewport }).promise
        return new Promise(resolve => canvas.toBlob(resolve))
    }
    const src = URL.createObjectURL(new Blob([`
        <!DOCTYPE html>
        <html lang="en">
        <meta charset="utf-8">
        <meta name="viewport" content="width=${viewport.width}, height=${viewport.height}">
        <style>
        html, body {
            margin: 0;
            padding: 0;
        }
        /*
        https://github.com/mozilla/pdf.js/commit/bd05b255fabfc313b194bfe9a17ccded4d90fb5a
        */
        :root {
          --user-unit: 1;
          --total-scale-factor: calc(var(--scale-factor) * var(--user-unit));
          --scale-round-x: 1px;
          --scale-round-y: 1px;
        }
        ${textLayerBuilderCSS}
        ${annotationLayerBuilderCSS}
        </style>
        <div id="canvas"></div>
        <div class="textLayer"></div>
        <div class="annotationLayer"></div>
    `], { type: 'text/html' }))
    const onZoom = ({ doc, scale }) => render(page, doc, scale, suivi)
    return { src, onZoom }
}

const makeTOCItem = item => ({
    label: item.title,
    href: JSON.stringify(item.dest),
    subitems: item.items.length ? item.items.map(makeTOCItem) : null,
})

export const makePDF = async file => {
    const transport = new pdfjsLib.PDFDataRangeTransport(file.size, [])
    transport.requestDataRange = (begin, end) => {
        file.slice(begin, end).arrayBuffer().then(chunk => {
            transport.onDataRange(begin, chunk)
        })
    }
    const pdf = await pdfjsLib.getDocument({
        range: transport,
        cMapUrl: pdfjsPath('cmaps/'),
        standardFontDataUrl: pdfjsPath('standard_fonts/'),
        wasmUrl: pdfjsPath('wasm/'),
        useWorkerFetch: false,
        isEvalSupported: false,
    }).promise

    const book = { rendition: { layout: 'pre-paginated' } }

    const { metadata, info } = await pdf.getMetadata() ?? {}
    // TODO: for better results, parse `metadata.getRaw()`
    book.metadata = {
        title: metadata?.get('dc:title') ?? info?.Title,
        author: metadata?.get('dc:creator') ?? info?.Author,
        contributor: metadata?.get('dc:contributor'),
        description: metadata?.get('dc:description') ?? info?.Subject,
        language: metadata?.get('dc:language'),
        publisher: metadata?.get('dc:publisher'),
        subject: metadata?.get('dc:subject'),
        identifier: metadata?.get('dc:identifier'),
        source: metadata?.get('dc:source'),
        rights: metadata?.get('dc:rights'),
    }

    const outline = await pdf.getOutline()
    book.toc = outline?.map(makeTOCItem) ?? []

    const cache = new Map()
    const suivis = Array.from({ length: pdf.numPages }, () => ({}))
    // [Marge] fragments de texte d'une page, et surlignage d'une page (une seule à la fois)
    book.texte = async i => (await (await pdf.getPage(i + 1)).getTextContent()).items
    // surlignages de l'utilisateur : Map page -> [{ id, parts, couleur, pastille }]
    book.annoter = pages => suivis.forEach((s, j) => {
        const n = pages.get(j) ?? null
        if (!n && !s.notes) return
        s.notes = n
        if (s.couche && s.doc?.defaultView) surligner(s.doc, s.couche, n, 'notes')
    })
    // fragments couverts par une sélection
    book.selection = (i, range) => (suivis[i].couche?.textDivs ?? []).flatMap((d, f) => {
        const n = d.firstChild
        if (n?.nodeType !== 3 || !range.intersectsNode(n)) return []
        const de = n === range.startContainer ? range.startOffset : 0, fin = n === range.endContainer ? range.endOffset : n.length
        return fin > de && /\S/.test(n.data.slice(de, fin)) ? [{ f, de, fin }] : []
    })
    book.marquer = (i, marques) => suivis.forEach((s, j) => {
        const m = j === i ? marques : null
        if (!m && !s.marques) return
        s.marques = m
        if (s.couche && s.doc?.defaultView) surligner(s.doc, s.couche, m)
    })
    book.sections = Array.from({ length: pdf.numPages }).map((_, i) => ({
        id: i,
        load: async () => {
            const cached = cache.get(i)
            if (cached) return cached
            const url = await renderPage(await pdf.getPage(i + 1), false, suivis[i])
            cache.set(i, url)
            return url
        },
        size: 1000,
    }))
    book.isExternal = uri => /^\w+:/i.test(uri)
    book.resolveHref = async href => {
        const parsed = JSON.parse(href)
        const dest = typeof parsed === 'string'
            ? await pdf.getDestination(parsed) : parsed
        const index = await pdf.getPageIndex(dest[0])
        return { index }
    }
    book.splitTOCHref = async href => { try {
        const parsed = JSON.parse(href)
        const dest = typeof parsed === 'string'
            ? await pdf.getDestination(parsed) : parsed
        const index = await pdf.getPageIndex(dest[0])
        return [index, null]
    } catch { return [0, null] } }
    book.getTOCFragment = doc => doc.documentElement
    book.getCover = async () => renderPage(await pdf.getPage(1), true)
    book.destroy = () => pdf.destroy()
    return book
}
