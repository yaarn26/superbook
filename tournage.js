// Page qui tourne : la feuille du dessus est découpée le long d'un pli, son verso est dessiné sur un calque.
const couper = (poly, d) => {
    const r = []
    poly.forEach((a, i) => {
        const b = poly[(i + 1) % poly.length], da = d(a), db = d(b)
        if (da >= 0) r.push(a)
        if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
            const t = da / (da - db)
            r.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
        }
    })
    return r
}
const trace = (c, poly) => { c.beginPath(); poly.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath() }

export const effacer = (calque, feuillet) => {
    if (feuillet) feuillet.style.clipPath = ''
    calque.hidden = true
}

// px : position du coin saisi, de L (à plat) à -L (tournée) ; lift : hauteur du coin
export const plier = (calque, feuillet, { px, lift, haut, miroir, papier, sombre }) => {
    const L = feuillet.offsetWidth, H = feuillet.offsetHeight
    px = Math.max(-L, Math.min(L - .5, px))
    // la feuille reste attachée à la reliure
    lift = Math.max(0, Math.min(lift, Math.sqrt(Math.max(0, L * L - px * px)) * .98))
    const cx = L, cy = haut ? 0 : H, py = haut ? lift : H - lift
    const long = Math.hypot(cx - px, cy - py), nx = (cx - px) / long, ny = (cy - py) / long
    const mx = (cx + px) / 2, my = (cy + py) / 2
    const dist = ([x, y]) => (x - mx) * nx + (y - my) * ny
    const feuille = [[0, 0], [L, 0], [L, H], [0, H]]
    const reste = couper(feuille, q => -dist(q)), leve = couper(feuille, dist)
    feuillet.style.clipPath = reste.length > 2
        ? `polygon(${reste.map(([x, y]) => `${(miroir ? L - x : x).toFixed(1)}px ${y.toFixed(1)}px`).join(',')})` : 'polygon(0 0,0 0,0 0)'

    const k = Math.min(devicePixelRatio || 1, 2)
    if (calque.width !== Math.round(L * k) || calque.height !== Math.round(H * k)) { calque.width = Math.round(L * k); calque.height = Math.round(H * k) }
    calque.hidden = false
    const c = calque.getContext('2d')
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.clearRect(0, 0, calque.width, calque.height)
    if (leve.length < 3) return
    c.setTransform(miroir ? -k : k, 0, 0, k, miroir ? L * k : 0, 0)
    const force = Math.min(1, long / (L * .3))

    // ombre portée sur la page du dessous
    const o = Math.min(90, long * .4) + 1
    let g = c.createLinearGradient(mx, my, mx + nx * o, my + ny * o)
    g.addColorStop(0, `rgba(0,0,0,${(sombre ? .6 : .3) * force})`)
    g.addColorStop(.35, `rgba(0,0,0,${(sombre ? .3 : .11) * force})`)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    trace(c, leve); c.fillStyle = g; c.fill()

    // verso de la feuille, replié
    const verso = leve.map(q => { const d = dist(q); return [q[0] - 2 * d * nx, q[1] - 2 * d * ny] })
    const large = Math.max(...leve.map(dist), 1)
    c.save()
    c.shadowColor = `rgba(0,0,0,${(sombre ? .7 : .28) * force})`; c.shadowBlur = 22 * k
    trace(c, verso); c.fillStyle = papier; c.fill()
    c.restore()
    // rondeur du papier : sombre dans le pli, reflet juste après, puis à plat
    g = c.createLinearGradient(mx, my, mx - nx * large, my - ny * large)
    const r = Math.min(.45, 46 / large)
    const blanc = sombre ? .13 : .55
    g.addColorStop(0, `rgba(0,0,0,${sombre ? .38 : .22})`)
    g.addColorStop(r * .28, `rgba(0,0,0,${sombre ? .14 : .07})`)
    g.addColorStop(r * .62, `rgba(255,255,255,${blanc})`)
    g.addColorStop(Math.min(.98, r * 1.5), 'rgba(255,255,255,0)')
    g.addColorStop(1, `rgba(${sombre ? '255,255,255,.05' : '0,0,0,.075'})`)
    trace(c, verso); c.fillStyle = g; c.fill()
}
