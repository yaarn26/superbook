// Stockage local (IndexedDB) : tout reste sur l'appareil.
let base
const ouvrir = () => base ??= new Promise((ok, ko) => {
    const r = indexedDB.open('marge', 1)
    r.onupgradeneeded = () => {
        r.result.createObjectStore('livres', { keyPath: 'id' })
        r.result.createObjectStore('fichiers')
    }
    r.onsuccess = () => ok(r.result)
    r.onerror = () => { base = null; ko(r.error) }
})
const action = async (magasins, mode, f) => {
    const db = await ouvrir()
    return new Promise((ok, ko) => {
        const t = db.transaction(magasins, mode)
        const r = f(...magasins.map(m => t.objectStore(m)))
        t.oncomplete = () => ok(r?.result)
        t.onerror = t.onabort = () => ko(t.error ?? r?.error)
    })
}
export const tousLesLivres = () => action(['livres'], 'readonly', l => l.getAll())
export const lireFichier = id => action(['fichiers'], 'readonly', f => f.get(id))
export const enregistrer = livre => action(['livres'], 'readwrite', l => l.put(livre))
export const ajouter = (livre, blob) =>
    action(['livres', 'fichiers'], 'readwrite', (l, f) => { f.put(blob, livre.id); return l.put(livre) })
export const supprimer = id =>
    action(['livres', 'fichiers'], 'readwrite', (l, f) => { f.delete(id); return l.delete(id) })

export const reglages = {
    lire(cle, defaut) {
        try { return { ...defaut, ...JSON.parse(localStorage.getItem(cle) ?? '{}') } }
        catch { return { ...defaut } }
    },
    ecrire(cle, valeur) {
        try { localStorage.setItem(cle, JSON.stringify(valeur)) } catch { /* stockage indisponible */ }
    },
}
