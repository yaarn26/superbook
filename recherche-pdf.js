// Recherche dans un PDF : le texte y est stocké en fragments posés sur la page.
// On les recolle, puis on compare sans tenir compte des accents, des majuscules ni des traits d'union.
const plis = new Map([['œ', 'oe'], ['Œ', 'oe'], ['æ', 'ae'], ['Æ', 'ae'], ['ß', 'ss'], ['’', '\''], ['‘', '\''], ['“', '"'], ['”', '"'],
    ['-', ''], ['\u00ad', ''], ['\u2010', ''], ['\u2011', '']])
const plier = c => {
    let r = plis.get(c)
    if (r === undefined) {
        r = /\s/.test(c) ? ' ' : c.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
        plis.set(c, r)
    }
    return r
}

export const indexer = fragments => {
    let clair = ''                    // texte lisible, pour les extraits
    const ou = []                     // pour chaque caractère : [fragment, position]
    fragments.forEach(({ str = '', hasEOL }, i) => {
        for (let k = 0; k < str.length; k++) { clair += str[k]; ou.push([i, k]) }
        if (!hasEOL) return
        // fin de ligne : espace, sauf après un trait d'union (mot coupé)
        if (!/[\p{L}\p{N}][-\u00ad\u2010\u2011]$/u.test(clair)) { clair += ' '; ou.push(null) }
    })
    let net = ''
    const vers = []                   // position dans « net » -> position dans « clair »
    for (let i = 0; i < clair.length;) {
        const c = String.fromCodePoint(clair.codePointAt(i))
        let p = plier(c)
        if (p === ' ' && net.endsWith(' ')) p = ''
        for (let k = 0; k < p.length; k++) vers.push([i, i + c.length])
        net += p
        i += c.length
    }
    return { clair, ou, net, vers }
}

const AUTOUR = 50
export const trouver = ({ clair, ou, net, vers }, demande) => {
    const mot = [...demande.trim()].map(plier).join('').replace(/ +/g, ' ').trim()
    const resultats = []
    if (!mot) return resultats
    const joli = s => s.replace(/\s+/g, ' ')
    for (let p = net.indexOf(mot); p > -1; p = net.indexOf(mot, p + mot.length)) {
        const a = vers[p][0], b = vers[p + mot.length - 1][1]
        const parts = new Map()       // fragments touchés, pour surligner
        for (let k = a; k < b; k++) {
            if (!ou[k]) continue
            const [f, o] = ou[k], x = parts.get(f)
            if (x) x[1] = o + 1
            else parts.set(f, [o, o + 1])
        }
        resultats.push({
            pre: (a > AUTOUR ? '…' : '') + joli(clair.slice(Math.max(0, a - AUTOUR), a)).trimStart(),
            match: joli(clair.slice(a, b)),
            post: joli(clair.slice(b, b + AUTOUR)).trimEnd() + (b + AUTOUR < clair.length ? '…' : ''),
            parts: [...parts].map(([f, [de, fin]]) => ({ f, de, fin })),
        })
    }
    return resultats
}
