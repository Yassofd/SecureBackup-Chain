import { useState, useEffect } from 'react';
import { Bell, CheckCheck, Trash2 } from 'lucide-react';
import { notificationsApi } from '../services/api';
import Button from '../components/ui/Button';
import { PageHead, Panel, BarRow } from '../components/ui/Hax';

const TYPE_CONFIG = {
  backup_success:     { tone: 'green', label: 'Sauvegarde' },
  schedule_success:   { tone: 'green', label: 'Planification' },
  integrity_failure:  { tone: 'red',   label: 'Intégrité' },
  schedule_error:     { tone: 'red',   label: 'Échec' },
  restore_success:    { tone: 'green', label: 'Restauration' },
  schedule_cancelled: { tone: 'amber', label: 'Annulée' },
  node_alert:         { tone: 'amber', label: 'Nœud' },
  default:            { tone: 'muted', label: 'Info' },
};

function typeConf(type) { return TYPE_CONFIG[type] || TYPE_CONFIG.default; }

export default function Notifications() {
  const [notifications, setNot] = useState([]);
  const [unread, setUnread]     = useState(0);
  const [loading, setLoading]   = useState(true);

  async function load() {
    const { data } = await notificationsApi.list();
    setNot(data.notifications); setUnread(data.unreadCount); setLoading(false);
  }

  useEffect(() => { load(); }, []);

  async function markRead(id) {
    await notificationsApi.markRead(id);
    setNot((ns) => ns.map((n) => n.id === id ? { ...n, read: true } : n));
    setUnread((u) => Math.max(0, u - 1));
  }

  async function markAllRead() {
    await notificationsApi.markAllRead();
    setNot((ns) => ns.map((n) => ({ ...n, read: true }))); setUnread(0);
  }

  async function remove(id) {
    const wasUnread = notifications.find((n) => n.id === id && !n.read);
    await notificationsApi.remove(id);
    setNot((ns) => ns.filter((n) => n.id !== id));
    if (wasUnread) setUnread((u) => Math.max(0, u - 1));
  }

  return (
    <div className="p-6 xl:px-10 max-w-[1700px] mx-auto">
      <PageHead title="Notifications" sub="Alertes et événements de vos sauvegardes" actions={unread > 0 && (
        <Button onClick={markAllRead} variant="primary" className="flex items-center gap-1.5">
          <CheckCheck size={13} /> Tout marquer lu
        </Button>
      )} />

      <Panel title="Activité" extra={`${unread} non lue${unread !== 1 ? 's' : ''}`} bodyClass="">
        {loading ? (
          <div className="ds-empty"><p className="ds-empty-title">Chargement…</p></div>
        ) : notifications.length === 0 ? (
          <div className="ds-empty">
            <Bell size={36} className="ds-empty-icon" />
            <p className="ds-empty-title">Aucune notification</p>
            <p className="ds-empty-desc">Vous êtes à jour.</p>
          </div>
        ) : (
          notifications.map((n) => {
            const { tone, label } = typeConf(n.type);
            return (
              <BarRow key={n.id} tone={tone} title={n.title}
                sub={`${n.message} · ${new Date(n.createdAt).toLocaleString('fr-FR')}`}>
                {!n.read && <span className="w-2 h-2 rounded-full bg-brand-600" title="Non lue" />}
                <span className="hidden sm:inline text-xs font-medium px-2.5 py-1 rounded-full bg-ink-600 text-ink-300">{label}</span>
                {!n.read && (
                  <Button onClick={() => markRead(n.id)} title="Marquer lu" aria-label="Marquer lu" variant="ghost" size="sm" className="p-1.5 text-ink-300 hover:text-brand">
                    <CheckCheck size={14} />
                  </Button>
                )}
                <Button onClick={() => remove(n.id)} title="Supprimer" aria-label="Supprimer" variant="ghost" size="sm" className="p-1.5 text-ink-300 hover:text-red-400">
                  <Trash2 size={14} />
                </Button>
              </BarRow>
            );
          })
        )}
      </Panel>
    </div>
  );
}
