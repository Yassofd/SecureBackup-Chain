import { useState, useEffect } from 'react';
import { Bell, CheckCheck, Trash2, CheckCircle, XCircle, CalendarClock, AlertTriangle, RotateCcw, Ban } from 'lucide-react';
import clsx from 'clsx';
import { notificationsApi } from '../services/api';
import Button from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';

const TYPE_CONFIG = {
  backup_success:   { icon: CheckCircle,  cls: 'text-emerald-400', bg: 'bg-emerald-500/10 border-emerald-500/20' },
  schedule_success: { icon: CalendarClock, cls: 'text-emerald-400', bg: 'bg-emerald-500/10 border-emerald-500/20' },
  integrity_failure:{ icon: XCircle,      cls: 'text-red-400',     bg: 'bg-red-500/10 border-red-500/20' },
  schedule_error:   { icon: XCircle,      cls: 'text-red-400',     bg: 'bg-red-500/10 border-red-500/20' },
  restore_success:  { icon: RotateCcw,    cls: 'text-emerald-400', bg: 'bg-emerald-500/10 border-emerald-500/20' },
  schedule_cancelled:{ icon: Ban,         cls: 'text-amber-400',   bg: 'bg-amber-500/10 border-amber-500/20' },
  node_alert:       { icon: AlertTriangle, cls: 'text-amber-400',  bg: 'bg-amber-500/10 border-amber-500/20' },
  default:          { icon: Bell,         cls: 'text-ink-300',     bg: 'bg-ink-600 border-ink-500' },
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
    <div className="p-6 max-w-3xl">
      <div className="ds-section">
        <div>
          <h1 className="ds-section-title">Notifications</h1>
          <p className="ds-section-sub">{unread} non lue{unread !== 1 ? 's' : ''}</p>
        </div>
        {unread > 0 && (
          <Button onClick={markAllRead} variant="primary" className="flex items-center gap-1.5">
            <CheckCheck size={13} /> Tout marquer lu
          </Button>
        )}
      </div>

      {loading ? (
        <div className="ds-empty">
          <div className="ds-skeleton ds-skeleton-text w-1/2 mx-auto" />
          <div className="ds-skeleton ds-skeleton-text w-1/3 mx-auto mt-2" />
        </div>
      ) : notifications.length === 0 ? (
        <div className="ds-empty">
          <Bell size={36} className="ds-empty-icon" />
          <p className="ds-empty-title">Aucune notification</p>
          <p className="ds-empty-desc">Vous êtes à jour.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {notifications.map((n) => {
            const { icon: Icon, cls, bg } = typeConf(n.type);
            return (
              <div key={n.id} className={clsx('flex items-start gap-3 p-4 rounded-xl border transition-colors', n.read ? 'bg-ink-700 border-ink-500' : 'bg-ink-650 border-brand/30')}>
                <div className={clsx('p-2 rounded-lg border shrink-0 mt-0.5', bg)}>
                  <Icon size={14} className={cls} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-ink-50">{n.title}</p>
                  <p className="text-xs text-ink-200 mt-0.5">{n.message}</p>
                  <p className="text-[10px] text-ink-400 mt-1 font-mono">{new Date(n.createdAt).toLocaleString('fr-FR')}</p>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  {!n.read && (
                    <Button onClick={() => markRead(n.id)} title="Marquer lu" variant="ghost" size="sm" className="p-1.5 text-ink-300 hover:text-brand rounded-lg hover:bg-ink-600 transition-colors">
                      <CheckCheck size={13} />
                    </Button>
                  )}
                  <Button onClick={() => remove(n.id)} title="Supprimer" variant="ghost" size="sm" className="p-1.5 text-ink-300 hover:text-red-400 rounded-lg hover:bg-red-500/10 transition-colors">
                    <Trash2 size={13} />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
