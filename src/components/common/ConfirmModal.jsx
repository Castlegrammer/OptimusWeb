import React from 'react';
import { AlertTriangle, Trash2, Info, X, Loader2 } from 'lucide-react';

export default function ConfirmModal({
  isOpen,
  title = 'Confirmar acción',
  message = '',
  confirmText = 'Confirmar',
  cancelText = 'Cancelar',
  variant = 'danger', // 'danger' | 'warning' | 'info'
  loading = false,
  onConfirm,
  onCancel,
}) {
  if (!isOpen) return null;

  const styles = {
    danger: {
      iconBg: 'bg-rose-100 text-rose-600',
      confirmBtn: 'bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-700 hover:to-red-700 shadow-rose-500/25',
      Icon: Trash2,
    },
    warning: {
      iconBg: 'bg-amber-100 text-amber-600',
      confirmBtn: 'bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 shadow-amber-500/25',
      Icon: AlertTriangle,
    },
    info: {
      iconBg: 'bg-blue-100 text-blue-600',
      confirmBtn: 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 shadow-blue-500/25',
      Icon: Info,
    },
  };

  const active = styles[variant] || styles.danger;
  const IconComp = active.Icon;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={!loading ? onCancel : undefined}
    >
      <div
        className="bg-white border border-slate-200/90 rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-5 animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${active.iconBg}`}>
              <IconComp className="w-5 h-5" />
            </div>
            <div className="pt-0.5">
              <h3 className="text-sm font-extrabold text-slate-900 leading-snug">{title}</h3>
              {message && (
                <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{message}</p>
              )}
            </div>
          </div>

          {!loading && (
            <button
              type="button"
              onClick={onCancel}
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors shrink-0"
              aria-label="Cerrar"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
          {cancelText && (
            <button
              type="button"
              disabled={loading}
              onClick={onCancel}
              className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 transition-colors"
            >
              {cancelText}
            </button>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={`px-4 py-2 rounded-xl text-xs font-bold text-white shadow-md disabled:opacity-50 transition-all flex items-center gap-1.5 ${active.confirmBtn}`}
          >
            {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{confirmText}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
