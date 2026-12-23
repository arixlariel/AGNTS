// Interface language. Spanish by default; `?lang=en` shows the English one.
// To switch the default back, change FALLBACK.
const FALLBACK = 'es';
const asked = globalThis.location && new URLSearchParams(location.search).get('lang');
export const LANG = asked === 'en' || asked === 'es' ? asked : FALLBACK;

/** Both wordings live side by side where they are used. */
export const t = (en, es) => (LANG === 'es' ? es : en);

const KIND_ES = { waiting: 'espera', quota: 'límite', fault: 'fallo', context: 'contexto', check: 'revisando', ship: 'publicando', working: 'trabajando', done: 'terminado' };
export const kindName = (kind) => (LANG === 'es' ? KIND_ES[kind] || kind : kind);
