import { Link } from 'react-router-dom';
import { FileText, Download } from 'lucide-react';
import { backupsApi } from '../services/api';
import Button from './ui/Button';
import { formatSize, formatDate } from '../lib/format';

export default function BackupRow({ backup }) {
  const handleDownload = async (e) => {
    e.preventDefault();
    const { data } = await backupsApi.download(backup.backupId);
    const url = URL.createObjectURL(data);
    const a = document.createElement('a');
    a.href = url; a.download = backup.fileName; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <tr className="border-b border-ink-600 hover:bg-ink-600/40 transition-colors group">
      <td className="td">
        <div className="flex items-center gap-2">
          <FileText size={13} className="text-ink-400 shrink-0" />
          <Link
            to={`/backups/${backup.backupId}`}
            className="text-brand hover:text-brand-300 font-medium text-sm truncate max-w-xs transition-colors"
          >
            {backup.fileName}
          </Link>
        </div>
      </td>
      <td className="td">
        <span className="badge-green">{backup.status}</span>
      </td>
      <td className="td text-right text-ink-200 whitespace-nowrap font-mono text-xs tabular-nums">{formatSize(backup.fileSize)}</td>
      <td className="td text-right text-ink-300 whitespace-nowrap font-mono text-xs tabular-nums">{formatDate(backup.timestamp)}</td>
      <td className="td text-right pr-5">
        <Button
          variant="ghost"
          size="sm"
          onClick={handleDownload}
          className="text-ink-300 hover:text-brand transition-colors opacity-60 group-hover:opacity-100 focus-visible:opacity-100"
          title="Télécharger" aria-label={`Télécharger ${backup.fileName}`}
        >
          <Download size={14} aria-hidden="true" />
        </Button>
      </td>
    </tr>
  );
}
