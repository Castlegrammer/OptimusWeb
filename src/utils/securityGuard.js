// Guardia de Seguridad Anti-Overlay, Anti-Clickjacking y Validación de Hosted Checkout
// Protege el flujo de pago de suscripción contra inyección de modales externos,
// iframes no autorizados y redirecciones maliciosas.

const CHECKOUT_HOST_ALLOWLIST = {
  paypal: new Set([
    'www.paypal.com',
    'paypal.com',
    'checkout.paypal.com',
    'www.sandbox.paypal.com',
    'sandbox.paypal.com',
  ]),
  binance: new Set([
    'pay.binance.com',
    'app.binance.com',
    'www.binance.com',
  ]),
};

/**
 * Verifica si la aplicación está siendo cargada dentro de un <iframe> externo (Clickjacking).
 */
export function isRunningInFrame() {
  try {
    if (window.self !== window.top) return true;
    if (window.frameElement !== null) return true;
    return false;
  } catch {
    // Error de acceso cross-origin a window.top confirma que estamos embebidos en otro origen
    return true;
  }
}

/**
 * Valida estrictamente una URL de Hosted Checkout antes de redirigir al usuario.
 * Impide redirecciones a dominios no oficiales, esquemas inseguros o URLs manipuladas.
 */
export function validateCheckoutUrl(rawUrl, provider = null) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { valid: false, reason: 'URL de pago no proporcionada.' };
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, reason: 'La URL de pago tiene un formato inválido.' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Solo se permiten pasarelas con cifrado HTTPS.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'URL de pago rechazada por contener credenciales embebidas.' };
  }

  const host = parsed.hostname.toLowerCase();

  if (provider && CHECKOUT_HOST_ALLOWLIST[provider]) {
    if (!CHECKOUT_HOST_ALLOWLIST[provider].has(host)) {
      return {
        valid: false,
        reason: `El dominio "${host}" no pertenece a la pasarela oficial de ${provider}.`,
      };
    }
  } else {
    const allowedAll = Object.values(CHECKOUT_HOST_ALLOWLIST).some((set) => set.has(host));
    if (!allowedAll) {
      return {
        valid: false,
        reason: `El dominio "${host}" no está autorizado para procesar pagos.`,
      };
    }
  }

  return { valid: true, safeUrl: parsed.toString(), host };
}

/**
 * Redirige de forma segura en nivel superior (top-level navigation) hacia la pasarela oficial.
 * Nunca abre iframes ni formularios locales para evitar skimming o overlays.
 */
export function safeRedirectToCheckout(rawUrl, provider) {
  if (isRunningInFrame()) {
    throw new Error('Bloqueo de seguridad: no se permiten pagos desde ventanas embebidas.');
  }

  const check = validateCheckoutUrl(rawUrl, provider);
  if (!check.valid) {
    throw new Error(`Bloqueo de seguridad: ${check.reason}`);
  }

  window.location.assign(check.safeUrl);
}

/**
 * Comprueba mediante hit-testing (elementFromPoint) si un botón o contenedor de pago
 * está siendo cubierto visualmente por un modal o capa externa invisible/sobrepuesta.
 */
export function isElementObstructed(element) {
  if (!element || typeof element.getBoundingClientRect !== 'function') {
    return { obstructed: false, reason: null };
  }

  const rect = element.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) {
    return { obstructed: false, reason: null };
  }

  // Verificar solo si el elemento está dentro del viewport visible
  if (
    rect.bottom < 0 ||
    rect.top > window.innerHeight ||
    rect.right < 0 ||
    rect.left > window.innerWidth
  ) {
    return { obstructed: false, reason: null };
  }

  const samplePoints = [
    [rect.left + rect.width / 2, rect.top + rect.height / 2],
    [rect.left + Math.min(12, rect.width / 4), rect.top + Math.min(12, rect.height / 4)],
    [rect.right - Math.min(12, rect.width / 4), rect.bottom - Math.min(12, rect.height / 4)],
  ];

  for (const [x, y] of samplePoints) {
    if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) continue;
    const topEl = document.elementFromPoint(x, y);
    if (topEl && topEl !== element && !element.contains(topEl)) {
      return {
        obstructed: true,
        reason: `Se detectó una capa externa (${topEl.tagName.toLowerCase()}) cubriendo el área de pago.`,
      };
    }
  }

  return { obstructed: false, reason: null };
}

/**
 * Detecta si un nodo DOM externo fuera de #root intenta comportarse como modal/overlay.
 */
function isSuspiciousExternalNode(node) {
  if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
  const tag = node.tagName.toUpperCase();

  // Scripts propios o elementos de metadatos benignos
  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK' || tag === 'NOSCRIPT') {
    return false;
  }

  // Cualquier iframe/object/embed fuera de #root durante el pago es sospechoso
  if (tag === 'IFRAME' || tag === 'OBJECT' || tag === 'EMBED') {
    return true;
  }

  try {
    const style = window.getComputedStyle(node);
    const pos = style.position;
    const zIndex = Number.parseInt(style.zIndex, 10) || 0;
    const rect = node.getBoundingClientRect();
    const isVisible =
      style.display !== 'none' &&
      style.visibility !== 'hidden' &&
      Number.parseFloat(style.opacity || '1') > 0 &&
      rect.width > 20 &&
      rect.height > 20;

    // Cualquier elemento fixed/absolute/sticky inyectado fuera de #root con z-index o tamaño significativo
    if (isVisible && (pos === 'fixed' || pos === 'sticky' || (pos === 'absolute' && zIndex >= 10))) {
      return true;
    }

    // Shadow DOM externo montado sobre body
    if (node.shadowRoot && isVisible) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

/**
 * Inicia un observador en tiempo real que protege la pantalla de pago contra
 * inyección de modales externos (extensiones, scripts de terceros o overlays DOM).
 * Elimina nodos externos no autorizados fuera de #root y notifica si detecta manipulación.
 */
export function startOverlayGuard({ rootSelector = '#root', onThreatDetected } = {}) {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  let active = true;

  // 1. Verificación inmediata de framing (Clickjacking)
  if (isRunningInFrame()) {
    onThreatDetected?.({
      type: 'FRAME_EMBEDDING',
      message: 'La aplicación fue cargada dentro de un marco externo no autorizado.',
    });
  }

  const rootEl = document.querySelector(rootSelector);

  const inspectAndNeutralize = () => {
    if (!active || !document.body) return;

    const children = Array.from(document.body.children);
    for (const child of children) {
      if (child === rootEl) continue;
      if (child.getAttribute?.('data-optimus-trusted') === 'true') continue;

      if (isSuspiciousExternalNode(child)) {
        const tag = child.tagName.toLowerCase();
        try {
          child.remove();
        } catch {
          // Si no se pudo remover, al menos ocultar e inhabilitar eventos
          child.style.setProperty('display', 'none', 'important');
          child.style.setProperty('pointer-events', 'none', 'important');
        }
        onThreatDetected?.({
          type: 'EXTERNAL_OVERLAY',
          message: `Se bloqueó un intento de sobreponer un elemento externo (<${tag}>) sobre la pantalla de pago.`,
        });
      }
    }

    // Verificar también iframes inyectados inesperadamente dentro de #root
    if (rootEl) {
      const rogueIframes = rootEl.querySelectorAll('iframe, object, embed');
      rogueIframes.forEach((el) => {
        if (el.getAttribute('data-optimus-trusted') !== 'true') {
          const tag = el.tagName.toLowerCase();
          try {
            el.remove();
          } catch {
            el.style.setProperty('display', 'none', 'important');
          }
          onThreatDetected?.({
            type: 'ROGUE_IFRAME',
            message: `Se bloqueó un marco embebido no autorizado (<${tag}>) dentro del área de pago.`,
          });
        }
      });
    }
  };

  inspectAndNeutralize();

  const observer = new MutationObserver(() => {
    inspectAndNeutralize();
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['style', 'class'],
  });

  const intervalId = window.setInterval(inspectAndNeutralize, 1500);

  return () => {
    active = false;
    observer.disconnect();
    window.clearInterval(intervalId);
  };
}
