import { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';

const BASE = '/api';
const STORAGE_KEY = 'sbc-deploy-job';
const token = () => localStorage.getItem('accessToken');

const DeployJobContext = createContext(null);
export const useDeployJob = () => useContext(DeployJobContext);

/**
 * Suivi du déploiement d'un nœud, indépendant de la page affichée : le flux SSE
 * vit ici (au niveau du Layout), l'utilisateur peut donc naviguer librement.
 * L'identifiant du job est mémorisé pour reprendre le suivi après un rechargement.
 */
export function DeployJobProvider({ children }) {
  const [job, setJob] = useState(null); // { id, orgNum, status, progress, label, events }
  const [version, setVersion] = useState(0); // incrémenté à la fin : les pages rechargent leurs données
  const abortRef = useRef(null);

  const follow = useCallback(async (id, orgNum) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setJob({ id, orgNum, status: 'running', progress: 0, label: 'Démarrage…', events: [] });
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ id, orgNum }));

    const patch = (fn) => setJob((j) => (j && j.id === id ? fn(j) : j));
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));

    // Une coupure réseau n'interrompt pas le déploiement (il tourne côté serveur) :
    // on se reconnecte, le serveur rejoue tous les événements depuis le début.
    let failures = 0;
    while (!ctrl.signal.aborted) {
      try {
        const resp = await fetch(`${BASE}/deployment/jobs/${id}/stream`, {
          headers: { Authorization: `Bearer ${token()}` }, signal: ctrl.signal,
        });
        // Job inconnu (backend redémarré) ou session expirée : plus rien à suivre
        if (resp.status === 404 || resp.status === 401) { localStorage.removeItem(STORAGE_KEY); setJob(null); return; }
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);

        const rd = resp.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        let first = true;
        for (;;) {
          const { done, value } = await rd.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          const parts = buf.split('\n\n');
          buf = parts.pop();
          for (const part of parts) {
            const line = part.replace(/^data: /, '').trim();
            if (!line) continue;
            let evt;
            try { evt = JSON.parse(line); } catch { continue; }
            if (first) { first = false; failures = 0; patch((j) => ({ ...j, events: [] })); }
            if (evt.done) {
              patch((j) => ({ ...j, status: evt.status === 'error' ? 'error' : 'done', progress: evt.status === 'error' ? j.progress : 100 }));
              setVersion((v) => v + 1);
              return;
            }
            patch((j) => ({
              ...j,
              progress: typeof evt.progress === 'number' && evt.progress > 0 ? Math.max(j.progress, evt.progress) : j.progress,
              label: evt.label || j.label,
              events: evt.log || evt.error
                ? [...j.events, {
                    type: evt.step === 'error' ? 'ERROR' : evt.success ? 'SUCCESS' : evt.warn ? 'WARN' : 'LOG',
                    text: evt.log || evt.error,
                  }]
                : j.events,
            }));
          }
        }
      } catch (e) {
        if (e.name === 'AbortError') return;
      }
      // Flux terminé sans événement final : nouvelle tentative (≈ 3 min au maximum)
      failures += 1;
      if (failures > 60) {
        patch((j) => ({ ...j, status: 'error', label: 'Suivi perdu — vérifiez la liste des nœuds' }));
        setVersion((v) => v + 1);
        return;
      }
      patch((j) => ({ ...j, label: 'Reconnexion au suivi…' }));
      await wait(3000);
    }
  }, []);

  // Lancement d'un déploiement : retourne { jobId, orgNum } ou lève une erreur
  const start = useCallback(async () => {
    const resp = await fetch(`${BASE}/deployment/nodes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` },
      body: JSON.stringify({}),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.jobId) throw new Error(data.error || 'Échec du lancement du déploiement');
    follow(data.jobId, data.orgNum);
    return data;
  }, [follow]);

  const dismiss = useCallback(() => {
    abortRef.current?.abort();
    localStorage.removeItem(STORAGE_KEY);
    setJob(null);
  }, []);

  // Reprise après rechargement de la page
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (saved?.id) follow(saved.id, saved.orgNum);
    } catch { localStorage.removeItem(STORAGE_KEY); }
    return () => abortRef.current?.abort();
  }, [follow]);

  return (
    <DeployJobContext.Provider value={{ job, version, start, dismiss }}>
      {children}
    </DeployJobContext.Provider>
  );
}
