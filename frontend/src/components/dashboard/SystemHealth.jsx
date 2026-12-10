import { useState, useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import clsx from 'clsx';
import { backupsApi, networkApi } from '../../services/api';
import { Card, CardHeader, CardTitle, CardBody } from '../ui/Card';

function HealthRow({ label, status, detail }) {
  const ok = status === 'ok' || status === 'healthy' || status === 'online';
  const warn = status === 'degraded';
  const color = ok ? 'text-emerald-400' : warn ? 'text-amber-400' : 'text-red-400';
  const bar = ok ? 'bg-emerald-400' : warn ? 'bg-amber-400' : 'bg-red-400';

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_88px_56px] items-center gap-3 py-2.5" title={detail}>
      <span className="text-sm text-ink-100 truncate">{label}</span>
      <span className="h-1.5 rounded-full bg-ink-600 overflow-hidden">
        <span className={clsx('block h-full rounded-full', bar)} style={{ width: ok ? '100%' : warn ? '55%' : '12%' }} />
      </span>
      <span className={clsx('text-xs font-semibold text-right', color)}>{ok ? 'OK' : warn ? 'Dégradé' : 'Erreur'}</span>
    </div>
  );
}

export default function SystemHealth() {
  const [health, setHealth] = useState(null);
  const [net, setNet]       = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.allSettled([backupsApi.health(), networkApi.health()])
      .then(([sysRes, netRes]) => {
        if (sysRes.status === 'fulfilled') setHealth(sysRes.value.data);
        if (netRes.status === 'fulfilled') setNet(netRes.value.data);
      })
      .finally(() => setLoading(false));
    const iv = setInterval(() => {
      Promise.allSettled([backupsApi.health(), networkApi.health()])
        .then(([sysRes, netRes]) => {
          if (sysRes.status === 'fulfilled') setHealth(sysRes.value.data);
          if (netRes.status === 'fulfilled') setNet(netRes.value.data);
        });
    }, 30_000);
    return () => clearInterval(iv);
  }, []);

  return (
    <Card className="flex flex-col">
      <CardHeader>
        <CardTitle>Santé du système</CardTitle>
        {loading && <Loader2 size={12} className="animate-spin text-ink-400" />}
      </CardHeader>
      <CardBody className="flex-1 px-5 overflow-y-auto">
        {loading && !health ? (
          <div className="flex items-center justify-center h-full">
            <div className="w-5 h-5 border-2 border-ink-500 border-t-brand rounded-full animate-spin" />
          </div>
        ) : (
          <>
            <HealthRow label="Hyperledger Fabric" status={health?.fabric} detail="Ledger + chaincode" />
            <HealthRow label="IPFS Cluster"       status={health?.ipfs}   detail="Stockage distribué" />
            <HealthRow
              label="Base de données"
              status={health?.database ?? 'ok'}
              detail="PostgreSQL"
            />
            {net && (
              <HealthRow
                label={`Nœuds ${net.online}/${net.total}`}
                status={net.status}
                detail={net.status === 'healthy' ? 'Tous opérationnels' : `${net.total - (net.online ?? 0)} hors ligne`}
              />
            )}
          </>
        )}
      </CardBody>
    </Card>
  );
}
