// Same accounts as `analytics` in the blog's _config.yml, so the home page keeps
// being counted now that Jekyll no longer renders it.
const GOOGLE_ID = 'G-79H465PMM8';
const GOATCOUNTER_URL = 'https://cleissonbarbosa.goatcounter.com/count';

declare global {
  interface Window {
    dataLayer?: unknown[];
  }
}

function addScript(src: string, data: Record<string, string> = {}) {
  const script = document.createElement('script');
  script.async = true;
  script.src = src;
  Object.assign(script.dataset, data);
  document.head.append(script);
}

export function loadAnalytics() {
  // Local previews of the production build must not count as visits.
  if (window.location.hostname !== 'cleissonbarbosa.github.io') return;

  const dataLayer = (window.dataLayer ??= []);
  // gtag.js only accepts `arguments` objects, not arrays.
  function gtag(..._args: unknown[]) {
    dataLayer.push(arguments);
  }
  gtag('js', new Date());
  gtag('config', GOOGLE_ID);

  addScript(`https://www.googletagmanager.com/gtag/js?id=${GOOGLE_ID}`);
  addScript('https://gc.zgo.at/count.js', { goatcounter: GOATCOUNTER_URL });
}
