const showLoadError = () => {
  document.documentElement.classList.add('load-failed');
  document.title = 'Unable to load the demo';
};
(async () => {
  'use strict';
  const code = new URL(location.href).searchParams.get('code');
  const deny = () => {
    document.documentElement.classList.remove('awaiting');
    document.title = '404 - Page Not Found';
  };
  if (!code) return;
  if (!window.crypto?.subtle) { showLoadError(); return; }
  const encoder = new TextEncoder();
  const response = await fetch('./gate.bin', {referrerPolicy:'no-referrer', credentials:'omit'});
  if (!response.ok) throw new Error('Unavailable');
  const packet = await response.arrayBuffer();
  const seed = await crypto.subtle.importKey('raw', encoder.encode(code), 'PBKDF2', false, ['deriveKey']);
  const gateKey = await crypto.subtle.deriveKey(
    {name:'PBKDF2', salt:packet.slice(0,16), iterations:350000, hash:'SHA-256'},
    seed, {name:'AES-GCM', length:256}, false, ['decrypt']);
  let unlocked;
  try {
    unlocked = await crypto.subtle.decrypt(
      {name:'AES-GCM', iv:packet.slice(16,28), additionalData:encoder.encode('legacy-route-v1')},
      gateKey, packet.slice(28));
  } catch { deny(); return; }
  const access = JSON.parse(new TextDecoder().decode(unlocked));
  if (!/^[a-f0-9]{32}$/.test(access.path) || !/^[a-f0-9]{64}$/.test(access.key)) { deny(); return; }
  for (const method of ['pushState', 'replaceState']) {
    const original = history[method].bind(history);
    history[method] = (state, title, target) => {
      if (typeof target !== 'string' && !(target instanceof URL))
        return original(state, title, target);
      const next = new URL(target, location.href);
      if (next.origin === location.origin) next.searchParams.set('code', code);
      return original(state, title, next.href);
    };
  }
  const contentKey = await crypto.subtle.importKey('raw',
    Uint8Array.from(access.key.match(/../g), h => parseInt(h,16)),
    'AES-GCM', false, ['decrypt']);
  const unpack = async id => {
    const result = await fetch('./' + access.path + '/' + id + '.bin' + (id === '0g' ? '?v=3' : ''),
      {referrerPolicy:'no-referrer', credentials:'omit'});
    if (!result.ok) throw new Error('Unavailable');
    const bytes = await result.arrayBuffer();
    return crypto.subtle.decrypt({name:'AES-GCM', iv:bytes.slice(0,12),
      additionalData:encoder.encode(id)}, contentKey, bytes.slice(12));
  };
  const compressed = await unpack('0g');
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
  const data = JSON.parse(await new Response(stream).text());
  const urls = Object.create(null);
  for (const [id, html] of Object.entries(data.documents))
    urls[id] = URL.createObjectURL(new Blob([html], {type:'text/html;charset=UTF-8'}));
  const media = new Map();
  const route = () => location.hash.slice(1) ||
    (location.pathname.endsWith('/workflow.html') ? 'workflow' :
      location.pathname.endsWith('/video.html') ? 'cases' : '');
  const url = path => {
    const page = path.startsWith('workflow') ? 'workflow.html' :
      path.startsWith('cases') ? 'video.html' : 'homepage.html';
    return new URL('./' + page + '?code=' + encodeURIComponent(code) +
      (path ? '#' + path : ''), location.href).href;
  };
  const file = id => {
    if (!media.has(id)) media.set(id, unpack(id).then(bytes =>
      URL.createObjectURL(new Blob([bytes], {type:'video/mp4'})))
      .catch(error => {media.delete(id); throw error;}));
    return media.get(id);
  };
  window.reader = Object.freeze({urls, url, route, file});
  const frame = document.createElement('iframe');
  frame.title = data.title;
  frame.referrerPolicy = 'no-referrer';
  frame.style.cssText = 'display:block;position:fixed;inset:0;border:0;width:100%;height:100%;background:white';
  const pageFor = () => route().startsWith('workflow') ? 'workflow' :
    route().startsWith('cases') ? 'cases' : 'home';
  const display = () => {
    const page = pageFor();
    if (frame.dataset.page !== page) {
      frame.dataset.page = page;
      frame.src = urls[page];
    }
  };
  display();
  document.title = data.title;
  document.body.replaceChildren(frame);
  document.body.style.margin = '0';
  addEventListener('popstate', display);
  addEventListener('hashchange', display);
})().catch(showLoadError);
