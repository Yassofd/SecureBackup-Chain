import { NavLink, Outlet, Link, useLocation } from 'react-router-dom';
import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  HardDrive, CheckCircle, LayoutDashboard, LogOut,
  Server, CloudUpload, CalendarClock, Bell, ClipboardList, Network,
  Boxes, Activity, ChevronLeft, ChevronRight, Search, Settings,
  Users, ShieldCheck, Cpu, RotateCcw, Command, HardDriveDownload,
  Sparkles, Crown, X,
} from 'lucide-react';
import clsx from 'clsx';
import ThemeToggle from './ThemeToggle';
import DeployProgressWidget from './DeployProgressWidget';
import Button from './ui/Button';
import { useAuth } from '../context/AuthContext';
import { notificationsApi } from '../services/api';

/* ── Nav structure ──────────────────────────────────────────────────────────── */
const NAV_GROUPS = [
  {
    label: 'Données',
    items: [
      { to: '/',              label: 'Dashboard',      icon: LayoutDashboard },
      { to: '/backups',       label: 'Sauvegardes',    icon: HardDrive },
      { to: '/remote-backup', label: 'Distante SSH/SFTP', icon: CloudUpload },
      { to: '/schedules',     label: 'Planifications', icon: CalendarClock },
      { to: '/verify',        label: 'Vérifier',       icon: CheckCircle },
    ],
  },
  {
    label: 'Infrastructure',
    items: [
      { to: '/network',    label: 'Réseau',      icon: Network },
      { to: '/deployment', label: 'Déploiement', icon: Boxes },
      { to: '/monitoring', label: 'Monitoring',  icon: Activity },
      { to: '/servers',     label: 'Serveurs SSH/SFTP', icon: Server },
    ],
  },
  {
    label: 'Administration',
    items: [
      { to: '/audit',    label: 'Audit',      icon: ClipboardList },
      { to: '/users',    label: 'Utilisateurs',icon: Users },
      { to: '/security', label: 'Sécurité',   icon: ShieldCheck },
      { to: '/settings', label: 'Paramètres', icon: Settings },
    ],
  },
];

const roleLabel = { admin: 'Admin', responsable: 'Responsable', auditeur: 'Auditeur' };
const roleBadge = {
  admin:       'bg-red-500/15    text-red-400    border border-red-500/25',
  responsable: 'bg-brand/15     text-brand      border border-brand/25',
  auditeur:    'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25',
};

/* ── Sidebar nav item ────────────────────────────────────────────────────────── */
function NavItem({ to, label, icon: Icon, collapsed }) {
  return (
    <NavLink
      to={to}
      end={to === '/'}
      title={collapsed ? label : undefined}
      className={({ isActive }) => clsx(
        'flex items-center gap-3 py-2.5 text-[12px] font-medium transition-all duration-200 group rounded-[var(--ds-radius)] mx-2 mb-1',
        collapsed ? 'justify-center px-2 mb-0' : 'pl-3 pr-4',
        isActive
          ? 'bg-brand/10 border border-brand/20 text-brand shadow-[0_0_8px_rgb(var(--c-brand-500)_/_0.15)]'
          : 'text-ink-300 hover:text-ink-50 hover:bg-ink-600/40 border border-transparent',
      )}
    >
      {({ isActive }) => (
        <>
          <Icon
            size={14}
            className={clsx(
              'shrink-0 transition-colors duration-200',
              isActive ? 'text-brand icon-glow' : 'text-ink-500 group-hover:text-ink-300',
            )}
          />
          <AnimatePresence>
            {!collapsed && (
              <motion.span
                initial={{ opacity: 0, width: 0 }}
                animate={{ opacity: 1, width: 'auto' }}
                exit={{ opacity: 0, width: 0 }}
                transition={{ duration: 0.2 }}
                className="overflow-hidden whitespace-nowrap"
              >
                {label}
              </motion.span>
            )}
          </AnimatePresence>
        </>
      )}
    </NavLink>
  );
}

/* ── Notification bell ───────────────────────────────────────────────────────── */
function NotificationBell({ collapsed }) {
  const [unread, setUnread]  = useState(0);
  const [notifications, setNot] = useState([]);
  const [open, setOpen]      = useState(false);
  const ref = useRef(null);

  async function load() {
    try {
      const { data } = await notificationsApi.list();
      setUnread(data.unreadCount);
      setNot(data.notifications.slice(0, 8));
    } catch (_) {}
  }

  useEffect(() => { load(); const iv = setInterval(load, 30_000); return () => clearInterval(iv); }, []);
  useEffect(() => {
    function h(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false); }
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  async function markAll() { await notificationsApi.markAllRead(); load(); }

  const typeColor = {
    backup_success:    'text-emerald-400',
    schedule_success:  'text-emerald-400',
    integrity_failure: 'text-red-400',
    schedule_error:    'text-red-400',
  };

  return (
    <div className="relative" ref={ref}>
      <Button
        onClick={() => { setOpen((o) => !o); if (!open) load(); }}
        variant="ghost" size="sm"
        className="relative p-2 text-ink-300 hover:text-ink-50 hover:bg-white/[0.06] rounded-lg transition-colors"
        title="Notifications"
      >
        <Bell size={15} />
        {unread > 0 && (
          <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 bg-red-500 rounded-full animate-glow-pulse"
            style={{ boxShadow: '0 0 6px rgba(239,68,68,0.8)' }} />
        )}
      </Button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, x: -8, scale: 0.97 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -8, scale: 0.97 }}
            transition={{ duration: 0.15 }}
            className="absolute left-full ml-2 bottom-0 w-80 bg-ink-700/95 backdrop-blur-sm border border-ink-500/70 rounded-xl shadow-[0_8px_32px_rgb(var(--c-shadow-pop))] z-50 overflow-hidden"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-ink-500/50 bg-ink-800/80">
              <span className="text-xs font-semibold text-ink-50 uppercase tracking-wide">Notifications</span>
              <div className="flex items-center gap-3">
                {unread > 0 && (
                  <Button onClick={markAll} variant="unstyled" className="text-xs text-brand hover:text-brand-300 transition-colors">
                    Tout lire
                  </Button>
                )}
                <Link to="/notifications" onClick={() => setOpen(false)} className="text-xs text-ink-300 hover:text-ink-100 transition-colors">
                  Voir tout →
                </Link>
              </div>
            </div>
            {notifications.length === 0 ? (
              <p className="text-ink-300 text-xs text-center py-8">Aucune notification</p>
            ) : (
              <ul className="max-h-80 overflow-y-auto">
                {notifications.map((n) => (
                  <li key={n.id} className={clsx('px-4 py-3 border-b border-ink-600/60 last:border-0 transition-colors hover:bg-white/[0.02]', !n.read && 'bg-brand/[0.04]')}>
                    <p className={clsx('text-xs font-semibold', typeColor[n.type] || 'text-ink-50')}>{n.title}</p>
                    <p className="text-xs text-ink-200 mt-0.5 line-clamp-2">{n.message}</p>
                    <p className="text-[10px] text-ink-300 mt-1 font-mono">{new Date(n.createdAt).toLocaleString('fr-FR')}</p>
                  </li>
                ))}
              </ul>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ── Top search/command bar ──────────────────────────────────────────────────── */
function TopBar({ onOpenCommand }) {
  const location = useLocation();

  const crumbs = {
    '/':              [{ label: 'Dashboard', to: '/' }],
    '/backups':       [{ label: 'Dashboard', to: '/' }, { label: 'Sauvegardes', to: '/backups' }],
    '/backups/:id':   [{ label: 'Dashboard', to: '/' }, { label: 'Sauvegardes', to: '/backups' }, { label: 'Détail', to: '/backups/:id' }],
    '/remote-backup': [{ label: 'Dashboard', to: '/' }, { label: 'Distante SSH/SFTP', to: '/remote-backup' }],
    '/schedules':     [{ label: 'Dashboard', to: '/' }, { label: 'Planifications', to: '/schedules' }],
    '/verify':        [{ label: 'Dashboard', to: '/' }, { label: 'Vérifier', to: '/verify' }],
    '/network':       [{ label: 'Dashboard', to: '/' }, { label: 'Réseau', to: '/network' }],
    '/deployment':    [{ label: 'Dashboard', to: '/' }, { label: 'Déploiement', to: '/deployment' }],
    '/monitoring':    [{ label: 'Dashboard', to: '/' }, { label: 'Monitoring', to: '/monitoring' }],
    '/servers':       [{ label: 'Dashboard', to: '/' }, { label: 'Serveurs SSH/SFTP', to: '/servers' }],
    '/audit':         [{ label: 'Dashboard', to: '/' }, { label: 'Audit', to: '/audit' }],
    '/users':         [{ label: 'Dashboard', to: '/' }, { label: 'Utilisateurs', to: '/users' }],
    '/security':      [{ label: 'Dashboard', to: '/' }, { label: 'Sécurité', to: '/security' }],
    '/settings':      [{ label: 'Dashboard', to: '/' }, { label: 'Paramètres', to: '/settings' }],
    '/notifications': [{ label: 'Dashboard', to: '/' }, { label: 'Notifications', to: '/notifications' }],
  };

  // Routes dynamiques (/backups/<id>) : la clé du dictionnaire est '/backups/:id'
  const routeKey = /^\/backups\/[^/]+$/.test(location.pathname) ? '/backups/:id' : location.pathname;
  const pageCrumbs = crumbs[routeKey] || [{ label: 'Dashboard', to: '/' }];
  const pageTitle = pageCrumbs[pageCrumbs.length - 1].label;

  return (
    <div
      className="h-14 shrink-0 flex items-center justify-between px-6 border-b border-ink-line"
      style={{ background: 'rgb(var(--c-topbar))', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)' }}
    >
      <div className="flex items-center gap-4 flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-brand/60 shrink-0" />
          <h2 className="text-sm font-semibold text-ink-100 tracking-tight leading-none">{pageTitle}</h2>
        </div>
        {pageCrumbs.length > 1 && (
          <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-ink-800/40 border border-ink-600/40">
            <span className="text-[10px] text-ink-400 font-medium">›</span>
            {pageCrumbs.map((crumb, i) => i > 0 && (
              <span key={crumb.to} className="text-xs text-ink-200 font-medium whitespace-nowrap">{crumb.label}</span>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {/* Search / Command palette trigger */}
        <Button
          onClick={onOpenCommand}
          variant="ghost"
          size="sm"
          className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-ink-700/60 border border-ink-600/50 text-ink-400 hover:text-ink-200 hover:border-ink-500 transition-all text-xs"
        >
          <Search size={12} />
          <span className="hidden sm:inline whitespace-nowrap">Rechercher</span>
          <kbd className="hidden sm:flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-ink-600 text-[10px] font-mono text-ink-300 border border-ink-500/50">
            <Command size={9} />K
          </kbd>
        </Button>

        {/* Bascule thème clair / sombre */}
        <ThemeToggle />
      </div>
    </div>
  );
}

/* ── Command palette ─────────────────────────────────────────────────────────── */
const ALL_PAGES = [
  { label: 'Dashboard',       to: '/',              icon: LayoutDashboard },
  { label: 'Sauvegardes',     to: '/backups',       icon: HardDrive },
  { label: 'Distante SSH',    to: '/remote-backup', icon: CloudUpload },
  { label: 'Distante SFTP',  to: '/sftp-backup',   icon: HardDriveDownload },
  { label: 'Planifications',  to: '/schedules',     icon: CalendarClock },
  { label: 'Vérifier',        to: '/verify',        icon: CheckCircle },
  { label: 'Réseau',          to: '/network',       icon: Network },
  { label: 'Déploiement',     to: '/deployment',    icon: Boxes },
  { label: 'Monitoring',      to: '/monitoring',    icon: Activity },
  { label: 'Serveurs SSH/SFTP', to: '/servers', icon: Server },
  { label: 'Audit',           to: '/audit',         icon: ClipboardList },
  { label: 'Utilisateurs',    to: '/users',         icon: Users },
  { label: 'Sécurité',        to: '/security',      icon: ShieldCheck },
  { label: 'Paramètres',      to: '/settings',      icon: Settings },
];

function CommandPalette({ open, onClose }) {
  const [q, setQ] = useState('');
  const inputRef  = useRef(null);
  const location  = useLocation();

  useEffect(() => {
    if (open) { setQ(''); setTimeout(() => inputRef.current?.focus(), 50); }
  }, [open]);

  const results = q.trim()
    ? ALL_PAGES.filter((p) => p.label.toLowerCase().includes(q.toLowerCase()))
    : ALL_PAGES;

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-24 px-4">
      <div className="absolute inset-0 backdrop-veil backdrop-blur-sm" onClick={onClose} />
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: -8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: -8 }}
        transition={{ duration: 0.15 }}
        className="relative w-full max-w-md bg-ink-800 border border-ink-600 rounded-2xl shadow-[0_24px_64px_rgb(var(--c-shadow-modal))] overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-ink-600">
          <Search size={14} className="text-ink-400 shrink-0" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Naviguer vers…"
            className="flex-1 bg-transparent text-sm text-ink-50 placeholder:text-ink-400 outline-none"
            onKeyDown={(e) => e.key === 'Escape' && onClose()}
          />
          <kbd className="px-1.5 py-0.5 rounded bg-ink-700 text-[10px] font-mono text-ink-400">ESC</kbd>
        </div>
        <div className="py-2 max-h-80 overflow-y-auto">
          {results.map(({ label, to, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              onClick={onClose}
              className={clsx(
                'flex items-center gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-brand/10 hover:text-brand group',
                location.pathname === to ? 'text-brand bg-brand/8' : 'text-ink-200',
              )}
            >
              <Icon size={14} className="text-ink-400 group-hover:text-brand transition-colors shrink-0" />
              {label}
              {location.pathname === to && <span className="ml-auto text-[10px] text-brand font-mono">actuel</span>}
            </Link>
          ))}
        </div>
      </motion.div>
    </div>
  );
}

/* ── Layout principal ────────────────────────────────────────────────────────── */
export default function Layout() {
  const { user, logout }      = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  // Keyboard shortcut ⌘K / Ctrl+K
  useEffect(() => {
    function handler(e) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setCmdOpen((o) => !o);
      }
    }
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  return (
    <div className="flex h-screen overflow-hidden bg-ink-900">

      {/* ── Sidebar ───────────────────────────────────────────────────────────── */}
      <motion.aside
        animate={{ width: collapsed ? 68 : 240 }}
        transition={{ duration: 0.25, ease: [0.2, 0.8, 0.2, 1] }}
        className="h-screen flex flex-col shrink-0 border-r border-ink-line relative z-20"
        style={{
          background: 'linear-gradient(180deg, rgb(var(--c-ink-900)) 0%, rgb(var(--c-ink-950)) 100%)',
        }}
      >
        {/* Logo */}
        <div className="h-14 flex items-center px-4 border-b border-ink-line shrink-0">
          <div className="flex items-center gap-3 overflow-hidden min-w-0">
            <div className="w-9 h-9 shrink-0 flex items-center justify-center rounded-lg"
                 style={{
                   background: 'linear-gradient(135deg, rgb(var(--c-brand-500) / 0.2) 0%, rgb(var(--c-accent-500) / 0.15) 100%)',
                   border: '1px solid rgb(var(--c-brand-500) / 0.25)',
                 }}
            >
              <img
                src="/logo.png" alt="DATABLOCKNET"
                className="w-6 h-6 object-contain"
              />
            </div>
            <AnimatePresence>
              {!collapsed && (
                <motion.div
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -8 }}
                  transition={{ duration: 0.2 }}
                  className="overflow-hidden min-w-0"
                >
                  <div className="flex items-center gap-1">
                    <p className="text-[13px] font-bold text-ink-50 leading-none tracking-tight whitespace-nowrap">DATABLOCKNET</p>
                    <span className="w-1 h-3 rounded-full bg-brand/60" />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 py-4 overflow-y-auto overflow-x-hidden">
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="mb-5">
              <AnimatePresence>
                {!collapsed && (
                  <motion.p
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="section-title mt-2 mb-2 ml-1"
                  >
                    {group.label}
                  </motion.p>
                )}
              </AnimatePresence>
              {collapsed && <div className="h-px bg-ink-line mx-2 mb-3 mt-2" />}
              {group.items.map((item) => (
                <NavItem key={item.to} {...item} collapsed={collapsed} />
              ))}
            </div>
          ))}
        </nav>

        {/* User footer */}
        {user && (
          <div className={clsx('px-3 py-4 border-t border-ink-line shrink-0', collapsed && 'px-2')}>
            {!collapsed ? (
              <div className="flex items-center gap-2.5">
                <div
                  className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border border-ink-500/30"
                  style={{
                    background: 'linear-gradient(135deg, rgb(var(--c-brand-500) / 0.25) 0%, rgb(var(--c-accent-500) / 0.18) 100%)',
                  }}
                >
                  <span className="text-[12px] font-bold text-brand">{user.email?.[0]?.toUpperCase()}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] text-ink-100 truncate font-medium leading-none">{user.email}</p>
                  <span className={clsx('text-[10px] px-2 py-0.5 rounded font-semibold uppercase tracking-tighter', roleBadge[user.role])}>
                    {roleLabel[user.role]}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <NotificationBell />
                  <Button
                    onClick={logout}
                    variant="ghost" size="sm"
                    className="p-2 text-ink-400 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
                    title="Se déconnecter"
                  >
                    <LogOut size={13} />
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-1.5">
                <div className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 border border-ink-500/30"
                     style={{
                       background: 'linear-gradient(135deg, rgb(var(--c-brand-500) / 0.25) 0%, rgb(var(--c-accent-500) / 0.18) 100%)',
                     }}
                >
                  <span className="text-[11px] font-bold text-brand">{user.email?.[0]?.toUpperCase()}</span>
                </div>
                <NotificationBell />
                <Button
                  onClick={logout}
                  variant="ghost" size="sm"
                  className="p-2 text-ink-400 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
                  title="Se déconnecter"
                >
                  <LogOut size={13} />
                </Button>
              </div>
            )}
          </div>
        )}

        {/* Collapse toggle */}
        <Button
          onClick={() => setCollapsed((c) => !c)}
          variant="ghost" size="sm"
          className="absolute -right-2.5 top-20 w-7 h-7 bg-ink-700/80 border border-ink-600/60 rounded-full flex items-center justify-center text-ink-300 hover:text-ink-50 hover:bg-ink-600 transition-all shadow-md z-30 backdrop-blur-sm"
        >
          {collapsed ? <ChevronRight size={12} /> : <ChevronLeft size={12} />}
        </Button>
      </motion.aside>

      {/* ── Main content ─────────────────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <TopBar onOpenCommand={() => setCmdOpen(true)} />
        <main className="flex-1 overflow-y-auto bg-ink-900">
          <Outlet />
        </main>
      </div>

      <DeployProgressWidget />

      {/* Command palette */}
      <AnimatePresence>
        {cmdOpen && <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />}
      </AnimatePresence>
    </div>
  );
}
