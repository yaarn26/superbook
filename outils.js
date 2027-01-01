// Petites briques d'interface partagées
export const $ = s => document.querySelector(s)
export const el = (nom, attrs = {}, ...enfants) => {
    const n = document.createElement(nom)
    for (const [k, v] of Object.entries(attrs)) {
        if (k.startsWith('on')) n.addEventListener(k.slice(2), v)
        else if (k === 'disabled') n.disabled = v
        else n.setAttribute(k, v)
    }
    n.append(...enfants.filter(x => x != null))
    return n
}
export const icone = nom => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    const u = document.createElementNS('http://www.w3.org/2000/svg', 'use')
    u.setAttribute('href', `#i-${nom}`)
    s.append(u)
    return s
}
const f = $('#feuille')
let aLaFermeture, ouverteA = 0
export const feuille = (titre, { ton, leger, fermeture } = {}) => {
    if (f.open) fermerFeuille()
    aLaFermeture = fermeture
    if (ton) f.dataset.ton = ton
    else delete f.dataset.ton
    f.classList.toggle('leger', !!leger)
    const corps = el('div', { class: 'f-corps' })
    f.replaceChildren(el('div', { class: 'f-tete' }, el('h2', {}, titre),
        el('button', { class: 'rond', 'aria-label': 'Fermer', onclick: fermerFeuille }, icone('x'))), corps)
    f.setAttribute('aria-label', titre)
    f.showModal()
    ouverteA = performance.now()
    return corps
}
export const fermerFeuille = () => {
    if (!f.open) return
    f.close()
    const g = aLaFermeture
    aLaFermeture = null
    g?.()
}
f.addEventListener('cancel', e => { e.preventDefault(); fermerFeuille() })
f.addEventListener('click', e => {
    if (e.target !== f || performance.now() - ouverteA < 400) return
    const r = f.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) fermerFeuille()
})
let minuterie
export const annoncer = (texte, { duree = 4200, action, libelle } = {}) => {
    const a = $('#annonce')
    clearTimeout(minuterie)
    a.replaceChildren(el('span', {}, texte))
    if (action) a.append(el('button', { onclick: () => { a.hidden = true; action() } }, libelle))
    a.hidden = false
    if (duree) minuterie = setTimeout(() => a.hidden = true, duree)
}
export const bascule = (nom, aide, etat, f) => {
    const i = el('input', { type: 'checkbox', role: 'switch' })
    i.checked = etat
    i.addEventListener('change', () => f(i.checked))
    return el('label', { class: 'bascule' }, el('span', {}, nom, aide ? el('small', {}, aide) : ''), i)
}
