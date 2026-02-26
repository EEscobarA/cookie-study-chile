// Spanish-language word corpus for cookie/consent banner detection
// Adapted from the CHI'25 paper methodology for Chilean context

// Words that indicate a consent interface is present (used to detect the banner element)
const BANNER_WORDS = [
  // Spanish core terms
  'cookie', 'cookies', 'galleta', 'galletas',
  'privacidad', 'política de privacidad', 'política de cookies',
  'consentimiento', 'datos personales', 'protección de datos',
  'seguimiento', 'rastreo', 'tracking',
  'preferencias de privacidad', 'aviso de privacidad',
  'usamos cookies', 'utilizamos cookies', 'este sitio usa cookies',
  'este sitio utiliza cookies', 'nuestra política',
  'experiencia de navegación', 'mejorar tu experiencia',
  'personalizar', 'personalización',
  'términos y condiciones', 'condiciones de uso',
  'acepta nuestra', 'acepta el uso',
  'información sobre cookies', 'aviso legal',
  'recopilamos', 'recopilar datos', 'recoger datos',
  'terceros', 'anunciantes', 'publicidad',
  'analytics', 'google analytics', 'estadísticas',
  'funcionales', 'necesarias', 'esenciales',
  'preferencias', 'configuración de cookies',
  'banner', 'aviso', 'notificación',
  // English fallbacks (many Chilean sites use English CMPs)
  'privacy', 'consent', 'gdpr', 'we use cookies', 'this site uses',
  'accept cookies', 'cookie policy', 'cookie settings',
  'your privacy', 'privacy settings', 'privacy preferences',
  'necessary cookies', 'functional cookies', 'marketing cookies',
  'analytics cookies', 'performance cookies',
];

// Words for ACCEPT buttons
const ACCEPT_WORDS = [
  'aceptar', 'aceptar todo', 'aceptar todos', 'aceptar todas',
  'aceptar cookies', 'aceptar y continuar', 'aceptar y cerrar',
  'acepto', 'acepto todo', 'acepto todos',
  'de acuerdo', 'estoy de acuerdo', 'ok', 'entendido',
  'continuar', 'continuar navegando', 'continuar sin cambiar',
  'confirmar', 'confirmar selección', 'confirmar todas',
  'permitir', 'permitir todas', 'permitir todo', 'permitir cookies',
  'autorizar', 'autorizar todo',
  'sí', 'si', 'sí, acepto', 'si, acepto',
  'listo', 'cerrar', 'cerrar y continuar',
  // English (many Chilean sites)
  'accept', 'accept all', 'accept all cookies', 'i accept', 'i agree',
  'agree', 'agree and close', 'agree and continue',
  'allow all', 'allow cookies', 'allow all cookies',
  'got it', 'ok', 'okay', 'i understand', 'understood',
  'continue', 'confirm', 'confirm all', 'save and close',
  'yes', 'yes, i agree', 'close', 'dismiss',
];

// Words for REJECT buttons
const REJECT_WORDS = [
  'rechazar', 'rechazar todo', 'rechazar todos', 'rechazar todas',
  'rechazar cookies', 'no acepto', 'no aceptar',
  'denegar', 'denegar todo', 'no gracias',
  'solo necesarias', 'solo las necesarias', 'solo esenciales', 'solo las esenciales',
  'cookies necesarias', 'cookies esenciales',
  'aceptar necesarias', 'aceptar solo necesarias',
  'declinar', 'declinar todo', 'no, gracias',
  'seguir sin aceptar', 'continuar sin aceptar',
  'no permitir', 'no autorizar',
  'saltar', 'omitir',
  // English
  'reject', 'reject all', 'decline', 'decline all', 'deny', 'deny all',
  'refuse', 'refuse all', 'no thanks', 'no, thanks',
  'necessary only', 'only necessary', 'essential only', 'only essential',
  'accept necessary', 'accept required', 'use necessary',
  'do not accept', 'do not allow', 'do not consent',
];

// Words for SETTINGS/CONFIGURE buttons
const SETTINGS_WORDS = [
  'configurar', 'configuración', 'configurar cookies', 'configurar preferencias',
  'preferencias', 'mis preferencias', 'personalizar', 'personalizar cookies',
  'gestionar', 'gestionar cookies', 'gestionar preferencias',
  'más información', 'más opciones', 'ver opciones',
  'opciones', 'opciones de privacidad', 'opciones de cookies',
  'ajustes', 'ajustar', 'ajustar cookies',
  'política de cookies', 'ver política', 'saber más', 'leer más',
  'detalles', 'ver detalles', 'más detalles',
  // English
  'manage', 'manage cookies', 'manage preferences', 'manage settings',
  'settings', 'cookie settings', 'privacy settings', 'preferences',
  'customize', 'customise', 'customize cookies',
  'more options', 'options', 'see options',
  'learn more', 'more info', 'details', 'see details',
  'read more', 'privacy policy', 'cookie policy',
];

// Words for SAVE buttons (save custom preferences)
const SAVE_WORDS = [
  'guardar', 'guardar preferencias', 'guardar configuración', 'guardar selección',
  'guardar y cerrar', 'guardar y continuar',
  'aplicar', 'aplicar selección',
  // English
  'save', 'save preferences', 'save settings', 'save my preferences',
  'save selection', 'save and close', 'save and exit', 'apply',
];

// Normalize text for corpus matching
function normalizeText(text) {
  if (!text) return '';
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // strip diacritics
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')        // punctuation to space
    .replace(/\s+/g, ' ')
    .trim();
}

// Check if text matches any word in a corpus.
// Short corpus words (<=4 chars) require word-boundary match to avoid false substrings.
function matchesCorpus(text, corpus) {
  const norm = normalizeText(text);
  if (!norm) return false;
  for (const word of corpus) {
    const normWord = normalizeText(word);
    if (normWord.length <= 4) {
      // Require word boundary: must be whole word in norm
      const re = new RegExp('(^|\\s)' + normWord + '(\\s|$)');
      if (re.test(norm)) return true;
    } else {
      if (norm === normWord || norm.includes(normWord)) return true;
    }
  }
  return false;
}

module.exports = { BANNER_WORDS, ACCEPT_WORDS, REJECT_WORDS, SETTINGS_WORDS, SAVE_WORDS, normalizeText, matchesCorpus };
