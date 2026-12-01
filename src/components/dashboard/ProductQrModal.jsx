import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, Printer, QrCode, X } from 'lucide-react';

/**
 * Extrae el SKU/código limpio de un producto (desde descripcion "SKU: ..." o uuid/id).
 */
export function extractProductCode(product) {
  if (!product) return '';
  if (product.codigo && String(product.codigo).trim()) return String(product.codigo).trim();
  if (product.sku && String(product.sku).trim()) return String(product.sku).trim();

  const desc = String(product.descripcion || '').trim();
  if (desc) {
    const skuMatch = desc.match(/SKU:\s*([^\s,|]+)/i);
    if (skuMatch?.[1]) return skuMatch[1].trim();
    if (desc.length <= 40 && !desc.includes(' ')) return desc;
  }

  const fallbackId = product.uuid || product.id;
  if (fallbackId) return `OP-${String(fallbackId).slice(0, 8).toUpperCase()}`;
  return 'OP-PROD';
}

/**
 * Genera un código SKU corto y único para productos nuevos sin código de barras previo.
 */
export function generateAutoProductCode() {
  const randomPart =
    typeof crypto !== 'undefined' && crypto.getRandomValues
      ? Array.from(crypto.getRandomValues(new Uint8Array(4)))
          .map((b) => b.toString(36).toUpperCase().padStart(2, '0'))
          .join('')
          .slice(0, 6)
      : Math.random().toString(36).substring(2, 8).toUpperCase();
  return `OP-${randomPart}`;
}

/**
 * Dibuja una etiqueta lista para imprimir/descargar (PNG alta resolución) en un Canvas.
 */
async function buildLabeledQrPng(product, code, bcvRate) {
  const width = 600;
  const height = 760;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // Fondo blanco con borde redondeado sutil
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 4;
  ctx.strokeRect(16, 16, width - 32, height - 32);

  // Encabezado marca
  ctx.fillStyle = '#1d4ed8';
  ctx.font = 'bold 20px "Plus Jakarta Sans", Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('OPTIMUS360', width / 2, 62);

  // Nombre del producto (con recorte elegante si es largo)
  const rawName = String(product?.nombre || 'Producto').trim();
  const displayName = rawName.length > 32 ? `${rawName.slice(0, 31)}…` : rawName;
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 28px "Plus Jakarta Sans", Inter, sans-serif';
  ctx.fillText(displayName, width / 2, 108);

  // Categoría
  ctx.fillStyle = '#64748b';
  ctx.font = '600 18px "Plus Jakarta Sans", Inter, sans-serif';
  ctx.fillText(product?.categoria || 'General', width / 2, 140);

  // Generar QR en canvas temporal de alta resolución
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, code, {
    width: 400,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
  ctx.drawImage(qrCanvas, (width - 400) / 2, 165, 400, 400);

  // Código SKU debajo del QR
  ctx.fillStyle = '#334155';
  ctx.font = 'bold 22px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(code, width / 2, 608);

  // Precio USD + Bs
  const priceUsd = Number(product?.precio) || 0;
  const priceBs = (priceUsd * (Number(bcvRate) || 0)).toLocaleString('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  ctx.fillStyle = '#0f172a';
  ctx.font = '800 38px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(`$${priceUsd.toFixed(2)}`, width / 2, 668);

  ctx.fillStyle = '#047857';
  ctx.font = '700 20px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(`Bs. ${priceBs} (BCV)`, width / 2, 706);

  return canvas.toDataURL('image/png');
}

export default function ProductQrModal({ product, bcvRate = 884.75, isNew = false, onClose }) {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const code = extractProductCode(product);
  const priceUsd = Number(product?.precio) || 0;
  const priceBs = (priceUsd * bcvRate).toLocaleString('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  useEffect(() => {
    if (!product || !code) return undefined;
    let cancelled = false;
    QRCode.toDataURL(code, {
      width: 320,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch((err) => {
        console.error('Error generando QR:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [product, code]);

  if (!product) return null;

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback silencioso
    }
  };

  const handleDownloadLabel = async () => {
    setDownloading(true);
    try {
      const pngUrl = await buildLabeledQrPng(product, code, bcvRate);
      const safeName = String(product.nombre || 'producto')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 32);
      const link = document.createElement('a');
      link.href = pngUrl;
      link.download = `qr-${safeName || 'producto'}-${code}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (err) {
      console.error('Error descargando etiqueta QR:', err);
    } finally {
      setDownloading(false);
    }
  };

  const handlePrintLabel = () => {
    window.print();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      {/* Reglas de impresión limpias para que al dar Imprimir solo salga la etiqueta QR */}
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          #optimus-qr-print-card, #optimus-qr-print-card * { visibility: visible !important; }
          #optimus-qr-print-card {
            position: fixed !important;
            left: 50% !important;
            top: 24px !important;
            transform: translateX(-50%) !important;
            box-shadow: none !important;
            border: 1px solid #cbd5e1 !important;
          }
        }
      `}</style>

      <div
        className="bg-white border border-slate-200 rounded-3xl p-6 max-w-sm w-full relative shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-blue-500/20">
              <QrCode className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                {isNew ? 'Producto Guardado • QR Listo' : 'Código QR del Producto'}
              </h3>
              <p className="text-[11px] text-slate-500">
                Escaneable en buscador y punto de venta
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
            title="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Vista previa de la etiqueta imprimible */}
        <div
          id="optimus-qr-print-card"
          className="bg-slate-50/80 border border-slate-200/90 rounded-2xl p-5 flex flex-col items-center text-center space-y-3"
        >
          <div className="space-y-0.5 max-w-full">
            <div className="text-[10px] font-extrabold uppercase tracking-widest text-blue-600">
              Optimus360
            </div>
            <h4 className="text-sm font-extrabold text-slate-900 truncate px-2">
              {product.nombre}
            </h4>
            <span className="inline-block text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">
              {product.categoria || 'General'}
            </span>
          </div>

          <div className="bg-white p-3 rounded-2xl border border-slate-200/80 shadow-2xs">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`Código QR de ${product.nombre}`}
                className="w-44 h-44 object-contain"
              />
            ) : (
              <div className="w-44 h-44 flex items-center justify-center text-xs text-slate-400">
                Generando QR...
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleCopyCode}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-mono font-bold text-slate-700 transition-colors cursor-pointer"
            title="Copiar código"
          >
            <span>{code}</span>
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-slate-400" />
            )}
          </button>

          <div className="pt-1 flex items-baseline justify-center gap-2.5">
            <span className="text-lg font-extrabold font-mono text-slate-950">
              ${priceUsd.toFixed(2)}
            </span>
            <span className="text-xs font-mono font-bold text-emerald-700">
              Bs. {priceBs}
            </span>
          </div>
        </div>

        {/* Acciones */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={downloading}
            onClick={handleDownloadLabel}
            className="py-2.5 px-3.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-md shadow-blue-500/20 transition-all cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloading ? 'Generando...' : 'Descargar PNG'}</span>
          </button>

          <button
            type="button"
            onClick={handlePrintLabel}
            className="py-2.5 px-3.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Imprimir</span>
          </button>
        </div>
      </div>
    </div>
  );
}
