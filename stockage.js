// Stockage local (IndexedDB) : tout reste sur l'appareil.
// La base garde son nom d'origine, « marge » : la renommer ferait perdre les livres déjà ajoutés.
let base
const ouvrir = () => base ??= new Promise((ok, ko) => {
    const r = indexedDB.open('marge', 2)
    r.onupgradeneeded = () => {
        const db = r.result, a = db.objectStoreNames
        if (!a.contains('livres')) db.createObjectStore('livres', { keyPath: 'id' })
        if (!a.contains('fichiers')) db.createObjectStore('fichiers')
        if (!a.contains('collections')) db.createObjectStore('collections', { keyPath: 'id' })
    }
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); base = null }; ok(r.result) }
    r.onblocked = () => dispatchEvent(new Event('base-bloquee'))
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
// remplace ou retire (null) le fichier d'un livre
export const garderFichier = (livre, blob) =>
    action(['livres', 'fichiers'], 'readwrite', (l, f) => { blob ? f.put(blob, livre.id) : f.delete(livre.id); return l.put(livre) })
export const supprimer = id =>
    action(['livres', 'fichiers'], 'readwrite', (l, f) => { f.delete(id); return l.delete(id) })

// collections : { id, nom, livres: [ids dans l'ordre] } ; l'ordre de toute la bibliothèque porte l'id « _ordre »
export const toutesLesCollections = () => action(['collections'], 'readonly', c => c.getAll())
export const enregistrerCollection = x => action(['collections'], 'readwrite', c => c.put(x))
export const supprimerCollection = id => action(['collections'], 'readwrite', c => c.delete(id))

export const reglages = {
    lire(cle, defaut) {
        try { return { ...defaut, ...JSON.parse(localStorage.getItem(cle) ?? '{}') } }
        catch { return { ...defaut } }
    },
    ecrire(cle, valeur) {
        try { localStorage.setItem(cle, JSON.stringify(valeur)) } catch { /* stockage indisponible */ }
    },
}
