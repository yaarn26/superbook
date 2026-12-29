// Accès à Google Drive et Dropbox, directement depuis l'appareil.
import { GOOGLE_CLIENT_ID, GOOGLE_RELAIS, DROPBOX_APP_KEY } from './config.js'
import { reglages } from './stockage.js'

export class ErreurDrive extends Error { constructor(m, code) { super(m); this.code = code } }
const RETOUR = new URL('./', location.href.split(/[?#]/)[0]).href
const CLE = 'superbook-drives'
const jetons = reglages.lire(CLE, {})
const garder = () => reglages.ecrire(CLE, jetons)
const alea = n => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replace(/[+/=]/g, c => ({ '+': '-', '/': '_', '=': '' })[c])
const pkce = async () => {
    const verif = alea(48)
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verif)))
    return { verif, defi: btoa(String.fromCharCode(...h)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '') }
}
const RELAIS = GOOGLE_RELAIS.trim().replace(/\/+$/, '')
const propre = s => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(-140) || 'livre'

const verifier = async (r, id) => {
    if (r.ok) return r
    const t = await r.text().catch(() => '')
    if (r.status === 401) {
        jetons[id].expire = 0; garder()
        // avec une connexion durable, le prochain essai renouvelle l'accès tout seul
        throw jetons[id].renouveler ? new ErreurDrive('Connexion renouvelée, réessaie.', 'reessayer') : new ErreurDrive('Connexion expirée', 'expire')
    }
    if (/storageQuotaExceeded|insufficient_space/.test(t)) throw new ErreurDrive('Ce drive est plein.', 'plein')
    if (/accessNotConfigured|SERVICE_DISABLED/.test(t)) throw new ErreurDrive('L’API Google Drive n’est pas activée dans ton projet Google Cloud.', 'config')
    if (/missing_scope/.test(t)) throw new ErreurDrive('Il manque des permissions à ton app Dropbox (onglet Permissions).', 'config')
    throw new ErreurDrive(`Réponse inattendue du drive (${r.status}).`, r.status === 404 || /not_found/.test(t) ? 'absent' : r.status === 429 || r.status >= 500 ? 'reessayer' : 'autre')
}
const reseau = async (id, url, o) => {
    let r
    try { r = await fetch(url, o) } catch { throw new ErreurDrive('Pas de connexion', 'reseau') }
    return verifier(r, id)
}
// envoi et réception avec avancement
const transferer = (id, methode, url, entetes, corps, suivi, type = 'text') => new Promise((ok, ko) => {
    const x = new XMLHttpRequest()
    x.open(methode, url); x.responseType = type
    for (const [k, v] of Object.entries(entetes)) x.setRequestHeader(k, v)
    const p = e => e.lengthComputable && suivi?.(e.loaded / e.total)
    if (type === 'blob') x.onprogress = p
    else x.upload.onprogress = p
    x.onerror = () => ko(new ErreurDrive('Pas de connexion', 'reseau'))
    x.onload = async () => {
        if (x.status >= 200 && x.status < 300) return ok(x.response)
        const t = type === 'blob' ? await x.response?.text().catch(() => '') : x.response
        verifier(new Response(t, { status: Math.max(400, x.status) }), id).catch(ko)
    }
    x.send(corps)
})

/* ---------- Google Drive : l'app ne voit que les fichiers qu'elle a créés ---------- */
const G = 'https://www.googleapis.com/drive/v3/files', GU = 'https://www.googleapis.com/upload/drive/v3/files'
const google = {
    id: 'google', nom: 'Google Drive', configure: !!GOOGLE_CLIENT_ID, 
    // le relais (dossier super-book-relais) garde la connexion active ; il ne voit jamais les livres
    async relais(chemin, corps) {
        let r
        try { r = await fetch(RELAIS + chemin, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) }) }
        catch { throw new ErreurDrive(navigator.onLine ? 'Ton mini-serveur ne répond pas. Vérifie GOOGLE_RELAIS dans config.js.' : 'Pas de connexion', navigator.onLine ? 'relais' : 'reseau') }
        const j = await r.json().catch(() => ({}))
        if (r.ok) return j
        if (j.erreur === 'expire') throw new ErreurDrive('Connexion expirée', 'expire')
        if (j.erreur === 'invalid_client' || j.erreur === 'config') throw new ErreurDrive('Le code secret ou l’ID client de ton mini-serveur est incorrect.', 'config')
        throw new ErreurDrive(`Ton mini-serveur a répondu : ${j.erreur ?? r.status}.`, 'relais')
    },
    async entetes() {
        if (!(jetons.google?.expire > Date.now() + 60000)) {
            if (!jetons.google?.renouveler || !RELAIS) throw new ErreurDrive('Connexion expirée', 'expire')
            await (this.attente ??= this.relais('/renouveler', { jeton: jetons.google.renouveler }).then(j => {
                jetons.google.acces = j.acces; jetons.google.expire = Date.now() + j.duree * 1000; garder()
            }).catch(e => {
                if (e.code === 'expire') { delete jetons.google.renouveler; garder() }
                throw e
            }).finally(() => { this.attente = null }))
        }
        return { Authorization: `Bearer ${jetons.google.acces}` }
    },
    async connecter() {
        const etat = `google.${alea(18)}`
        const p = new URLSearchParams({ client_id: GOOGLE_CLIENT_ID, redirect_uri: RETOUR, state: etat, scope: 'https://www.googleapis.com/auth/drive.file' })
        if (RELAIS) {
            const { verif, defi } = await pkce()
            reglages.ecrire('superbook-retour', { etat, verif })
            for (const [k, v] of Object.entries({ response_type: 'code', access_type: 'offline', prompt: 'consent', code_challenge: defi, code_challenge_method: 'S256' })) p.set(k, v)
        } else {
            reglages.ecrire('superbook-retour', { etat })
            p.set('response_type', 'token')
        }
        if (jetons.google?.compte) p.set('login_hint', jetons.google.compte)
        location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${p}`)
    },
    async revenir(p, { verif }) {
        const j = p.has('code') ? await this.relais('/connexion', { code: p.get('code'), verif }) : { acces: p.get('access_token'), duree: p.get('expires_in'), scope: p.get('scope') }
        if (!/drive\.file/.test(j.scope ?? '')) throw new ErreurDrive('Coche l’accès à Google Drive sur la page de Google, puis réessaie.')
        jetons.google = { ...jetons.google, acces: j.acces, expire: Date.now() + j.duree * 1000, ...(j.jeton && { renouveler: j.jeton }) }
        garder()
        const a = await (await reseau('google', 'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', { headers: await this.entetes() })).json()
        // autre compte Google : on oublie les dossiers de l'ancien
        if (jetons.google.compte && jetons.google.compte !== a.user?.emailAddress) { delete jetons.google.dossier; delete jetons.google.couvertures }
        jetons.google.compte = a.user?.emailAddress ?? ''
        garder()
    },
    async trouver(role) {
        const q = `trashed=false and appProperties has { key='superbook' and value='${role}' }`
        const r = await (await reseau('google', `${G}?${new URLSearchParams({ q, orderBy: 'createdTime', fields: 'files(id)', pageSize: '1' })}`, { headers: await this.entetes() })).json()
        return r.files[0]?.id
    },
    async creer(meta) {
        return (await (await reseau('google', `${G}?fields=id`, { method: 'POST', headers: { ...await this.entetes(), 'Content-Type': 'application/json' }, body: JSON.stringify(meta) })).json()).id
    },
    async dossier() {
        return jetons.google.dossier ??= await this.trouver('dossier') ?? await this.creer({ name: 'Super Book', mimeType: 'application/vnd.google-apps.folder', appProperties: { superbook: 'dossier' } })
    },
    async couvertures() {
        return jetons.google.couvertures ??= await this.trouver('couvertures') ?? await this.creer({ name: 'Couvertures', parents: [await this.dossier()], mimeType: 'application/vnd.google-apps.folder', appProperties: { superbook: 'couvertures' } })
    },
    async lireEtat() {
        this.etat = await this.trouver('etat')
        return this.etat ? (await reseau('google', `${G}/${this.etat}?alt=media`, { headers: await this.entetes(), cache: 'no-store' })).json() : null
    },
    async ecrireEtat(e) {
        this.etat ??= await this.creer({ name: 'super-book.json', parents: [await this.dossier()], mimeType: 'application/json', appProperties: { superbook: 'etat' } })
        await reseau('google', `${GU}/${this.etat}?uploadType=media`, { method: 'PATCH', headers: { ...await this.entetes(), 'Content-Type': 'application/json' }, body: JSON.stringify(e) })
    },
    async envoyer(nom, blob, suivi, sousDossier) {
        const faire = async () => reseau('google', `${GU}?uploadType=resumable&fields=id`, { method: 'POST', headers: { ...await this.entetes(), 'Content-Type': 'application/json', 'X-Upload-Content-Type': blob.type || 'application/octet-stream' },
            body: JSON.stringify({ name: propre(nom), parents: [await (sousDossier ? this.couvertures() : this.dossier())], appProperties: { superbook: 'fichier' } }) })
        let r
        try { r = await faire() }
        catch (e) { // dossier supprimé à la main dans Drive : on le recrée
            if (e.code !== 'absent') throw e
            delete jetons.google.dossier; delete jetons.google.couvertures
            r = await faire()
        }
        garder()
        return JSON.parse(await transferer('google', 'PUT', r.headers.get('Location'), {}, blob, suivi)).id
    },
    async recevoir(ref, suivi) { return transferer('google', 'GET', `${G}/${encodeURIComponent(ref)}?alt=media`, await this.entetes(), null, suivi, 'blob') },
    async effacer(ref) { await reseau('google', `${G}/${encodeURIComponent(ref)}`, { method: 'PATCH', headers: { ...await this.entetes(), 'Content-Type': 'application/json' }, body: '{"trashed":true}' }) },
    revoquer() {
        if (jetons.google.renouveler && RELAIS) this.relais('/delier', { jeton: jetons.google.renouveler }).catch(() => {})
        else fetch(`https://oauth2.googleapis.com/revoke?token=${jetons.google.acces}`, { method: 'POST', mode: 'no-cors' }).catch(() => {})
    },
}

/* ---------- Dropbox : dossier Applications/<nom de ton app> ---------- */
const D = 'https://api.dropboxapi.com/2/files', DC = 'https://content.dropboxapi.com/2/files'
const arg = o => JSON.stringify(o).replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
const TRANCHE = 8 * 1048576
const dropbox = {
    id: 'dropbox', nom: 'Dropbox', configure: !!DROPBOX_APP_KEY, 
    async jeton(champs) {
        let r
        try { r = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body: new URLSearchParams({ client_id: DROPBOX_APP_KEY, ...champs }) }) }
        catch { throw new ErreurDrive('Pas de connexion', 'reseau') }
        if (!r.ok) {
            if (r.status < 500 && jetons.dropbox) { jetons.dropbox.expire = 0; delete jetons.dropbox.renouveler; garder() }
            throw new ErreurDrive('Connexion expirée', r.status < 500 ? 'expire' : 'reessayer')
        }
        const j = await r.json()
        jetons.dropbox = { ...jetons.dropbox, acces: j.access_token, expire: Date.now() + j.expires_in * 1000, ...(j.refresh_token && { renouveler: j.refresh_token }) }
        garder()
    },
    async entetes() {
        if (!(jetons.dropbox?.expire > Date.now() + 60000)) {
            if (!jetons.dropbox?.renouveler) throw new ErreurDrive('Connexion expirée', 'expire')
            await (this.attente ??= this.jeton({ grant_type: 'refresh_token', refresh_token: jetons.dropbox.renouveler }).finally(() => { this.attente = null }))
        }
        return { Authorization: `Bearer ${jetons.dropbox.acces}` }
    },
    async connecter() {
        const etat = `dropbox.${alea(18)}`, { verif, defi } = await pkce()
        reglages.ecrire('superbook-retour', { etat, verif })
        location.assign(`https://www.dropbox.com/oauth2/authorize?${new URLSearchParams({ client_id: DROPBOX_APP_KEY, redirect_uri: RETOUR, response_type: 'code', state: etat,
            code_challenge: defi, code_challenge_method: 'S256', token_access_type: 'offline' })}`)
    },
    async revenir(p, { verif }) {
        await this.jeton({ grant_type: 'authorization_code', code: p.get('code'), redirect_uri: RETOUR, code_verifier: verif })
    },
    async json(chemin, corps) { return (await reseau('dropbox', `${D}/${chemin}`, { method: 'POST', headers: { ...await this.entetes(), 'Content-Type': 'application/json' }, body: JSON.stringify(corps) })).json() },
    async contenu(chemin, a, corps, suivi) {
        return JSON.parse(await transferer('dropbox', 'POST', `${DC}/${chemin}`, { ...await this.entetes(), 'Dropbox-API-Arg': arg(a), 'Content-Type': 'application/octet-stream' }, corps, suivi) || 'null')
    },
    async lireEtat() {
        try {
            const r = await reseau('dropbox', `${DC}/download`, { method: 'POST', headers: { ...await this.entetes(), 'Dropbox-API-Arg': arg({ path: '/super-book.json' }) }, cache: 'no-store' })
            return await r.json()
        } catch (e) { if (e.code === 'absent') return null; throw e }
    },
    async ecrireEtat(e) { await this.contenu('upload', { path: '/super-book.json', mode: 'overwrite', mute: true }, new Blob([JSON.stringify(e)])) },
    async envoyer(nom, blob, suivi, dossier = 'Livres') {
        const commit = { path: `/${dossier}/${propre(nom)}`, mode: 'add', autorename: true, mute: true }
        if (blob.size <= TRANCHE) return (await this.contenu('upload', commit, blob, suivi)).id
        const { session_id } = await this.contenu('upload_session/start', {}, blob.slice(0, TRANCHE))
        let pos = TRANCHE
        for (; blob.size - pos > TRANCHE; pos += TRANCHE) {
            suivi?.(pos / blob.size)
            await this.contenu('upload_session/append_v2', { cursor: { session_id, offset: pos } }, blob.slice(pos, pos + TRANCHE))
        }
        return (await this.contenu('upload_session/finish', { cursor: { session_id, offset: pos }, commit }, blob.slice(pos))).id
    },
    async recevoir(ref, suivi) { return transferer('dropbox', 'POST', `${DC}/download`, { ...await this.entetes(), 'Dropbox-API-Arg': arg({ path: ref }) }, null, suivi, 'blob') },
    async effacer(ref) { await this.json('delete_v2', { path: ref }) },
    revoquer() { fetch('https://api.dropboxapi.com/2/auth/token/revoke', { method: 'POST', headers: { Authorization: `Bearer ${jetons.dropbox.acces}` } }).catch(() => {}) },
}

export const DRIVES = { google, dropbox }
export const lie = id => !!jetons[id]
export const lies = () => Object.values(DRIVES).filter(d => lie(d.id))
export const compte = id => jetons[id]?.compte ?? ''
// Sans relais, l'accès Google dure environ une heure. Avec, il se renouvelle tout seul, comme Dropbox.
export const pret = id => !!jetons[id] && (jetons[id].expire > Date.now() + 30000 || !!jetons[id].renouveler)
export const delier = id => { try { DRIVES[id].revoquer() } catch { /* */ } delete jetons[id]; garder() }

// retour de la page de connexion Google ou Dropbox ; renvoie l'id du drive lié
export const retourConnexion = async () => {
    const p = new URLSearchParams(location.hash.slice(1) || location.search)
    const etat = p.get('state')
    if (!etat || !(p.has('access_token') || p.has('code') || p.has('error'))) return null
    history.replaceState(null, '', RETOUR) // le jeton ne reste pas dans l'adresse
    const attendu = reglages.lire('superbook-retour', {})
    reglages.ecrire('superbook-retour', {})
    if (attendu.etat !== etat) throw new ErreurDrive('La connexion a été interrompue. Réessaie.')
    if (p.has('error')) throw new ErreurDrive(p.get('error') === 'access_denied' ? 'Connexion annulée.' : `Connexion refusée (${p.get('error')}).`)
    const id = etat.split('.')[0]
    await DRIVES[id].revenir(p, attendu)
    return id
}
