import { useState, useMemo } from 'react';
import { ChevronUp, ChevronDown, Search, Filter, Plus } from 'lucide-react';
import clsx from 'clsx';
import { Badge } from './Badge';
import { Button } from './Button';
import { Card, CardBody } from './Card';
import { Input } from './Input';
import { Pagination, Skeleton } from './Display';

export function DataTable({
  columns,
  data,
  pageSize = 10,
  defaultSort,
  emptyState,
  loading,
  actions,
  className = '',
}) {
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState(defaultSort || { key: null, dir: 'asc' });
  const [filter, setFilter] = useState('');

  const filtered = useMemo(() => {
    if (!filter) return data;
    const f = filter.toLowerCase();
    return data.filter((row) =>
      columns.some((c) => {
        const v = row[c.key];
        return v != null && String(v).toLowerCase().includes(f);
      }),
    );
  }, [data, filter, columns]);

  const sorted = useMemo(() => {
    if (!sort.key) return filtered;
    return [...filtered].sort((a, b) => {
      const av = a[sort.key];
      const bv = b[sort.key];
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      if (av < bv) return sort.dir === 'asc' ? -1 : 1;
      if (av > bv) return sort.dir === 'asc' ? 1 : -1;
      return 0;
    });
  }, [filtered, sort]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const start = (currentPage - 1) * pageSize;
  const pageData = sorted.slice(start, start + pageSize);

  return (
    <div className={clsx('space-y-4', className)}>
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Search className="w-4 h-4 shrink-0 text-ink-400" />
          <Input
            placeholder="Rechercher…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="w-64 md:w-80"
          />
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setFilter('')}
            className="p-1.5 text-ink-400 hover:text-ink-50 hover:bg-ink-600/60 rounded-lg transition-colors"
            title="Réinitialiser le filtre"
            aria-label="Réinitialiser le filtre"
          >
            <Filter className="w-4 h-4" />
          </button>
          {actions && (
            <Button variant="primary" size="sm" onPress={actions.onAdd} startContent={<Plus size={14} />}>
              {actions.label || 'Nouveau'}
            </Button>
          )}
        </div>
      </div>

      {loading ? (
        <Card className="p-8 text-center">
          <CardBody className="text-center">
            <Skeleton className="h-8 w-32 mx-auto mb-3" />
            <p className="text-sm text-ink-300">Chargement…</p>
          </CardBody>
        </Card>
      ) : sorted.length === 0 ? (
        <Card className="p-8 text-center">
          <CardBody className="text-center">
            {emptyState || (
              <>
                <p className="text-sm text-ink-300">Aucune donnée disponible</p>
              </>
            )}
          </CardBody>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-ink-500/60 bg-ink-800/40">
                  {columns.map((col) => {
                    const sortable = col.sortable !== false;
                    const isSorted = sort.key === col.key;
                    return (
                      <th
                        key={col.key}
                        onClick={sortable ? () => setSort({ key: col.key, dir: isSorted ? (sort.dir === 'asc' ? 'desc' : 'asc') : 'asc' }) : undefined}
                        className={clsx(
                          'th cursor-pointer select-none',
                          sortable && 'hover:text-ink-200',
                          isSorted && 'text-brand',
                        )}
                        style={{ width: col.width }}
                      >
                        <div className="flex items-center gap-1">
                          {col.label}
                          {sortable && (
                            <span className="w-3 h-3">
                              {isSorted ? (
                                sort.dir === 'asc' ? (
                                  <ChevronUp size={10} className="text-brand" />
                                ) : (
                                  <ChevronDown size={10} className="text-brand" />
                                )
                              ) : (
                                <ChevronDown size={10} className="text-ink-400/50" />
                              )}
                            </span>
                          )}
                        </div>
                      </th>
                    );
                  })}
                  {actions && <th className="th w-20"></th>}
                </tr>
              </thead>
              <tbody>
                {pageData.map((row, i) => (
                  <tr
                    key={row.id || i}
                    className="tr-hover border-b border-ink-500/40"
                  >
                    {columns.map((col) => {
                      const cell = col.render ? col.render(row) : row[col.key];
                      return (
                        <td
                          key={col.key}
                          className={clsx(
                            'td',
                            col.className,
                            col.align === 'center' ? 'text-center' : col.align === 'right' ? 'text-right' : '',
                          )}
                        >
                          {cell}
                        </td>
                      );
                    })}
                    {actions && (
                      <td className="td text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {actions.onEdit && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onPress={() => actions.onEdit(row)}
                              startContent={<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>}
                              title="Modifier"
                              aria-label={`Modifier ${row.name || row.id}`}
                            />
                          )}
                          {actions.onDelete && (
                            <Button
                              variant="danger"
                              size="sm"
                              onPress={() => actions.onDelete(row)}
                              startContent={<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>}
                              title="Supprimer"
                              aria-label={`Supprimer ${row.name || row.id}`}
                            />
                          )}
                          {actions.custom && actions.custom(row)}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-ink-400">
          {currentPage} / {totalPages} pages ({sorted.length} résultat{sorted.length > 1 ? 's' : ''})
        </p>
        <Pagination page={currentPage} totalPages={totalPages} onChange={setPage} />
      </div>
    </div>
  );
}

DataTable.displayName = 'DataTable';
