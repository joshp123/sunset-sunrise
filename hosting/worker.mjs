// Written by AI on 2026.10.21 by model GPT-6.1 Sol.
import { placeEvent, eventWords } from './solar.mjs';
import {lookupIpLocation, clearIpLocationCache} from './ip-location.mjs';
const WEB_ASSETS = /*WEB_ASSETS*/ {};
const POINT_ZONES = /*POINT_ZONES*/ '';
const decodedAssets = new Map();
const bytesFromBase64 = value => Uint8Array.from(atob(value), character => character.charCodeAt(0));
const unpack = async value => new Uint8Array(await new Response(new Blob([bytesFromBase64(value)]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
async function assetBytes(path) {
  if (!decodedAssets.has(path)) decodedAssets.set(path, unpack(WEB_ASSETS[path].data));
  return decodedAssets.get(path);
}
const assetText = async path => new TextDecoder().decode(await assetBytes(path));
let placesPromise, pointZonesPromise, zoneNamesPromise;
const plainName = name => name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/ß/g, 'ss').replace(/ł/g, 'l').toLowerCase();
function places() {
  return placesPromise ??= assetText('/data/cities.json').then(JSON.parse).then(rows => rows.map(([name, lat, lon, population, timeZone, country, capital, labelable, aliases]) => ({name, lat, lon, population, timeZone, capital: !!capital, searchNames: [name, ...(aliases ? aliases.split('|') : [])].map(plainName)})).sort((a, b) => b.population * (b.capital ? 10 : 1) - a.population * (a.capital ? 10 : 1)));
}
async function pointPlace(latitude, longitude, cityPlaces) {
  const zones = await (pointZonesPromise ??= unpack(POINT_ZONES));
  const zoneNames = await (zoneNamesPromise ??= assetText('/data/zones.json').then(JSON.parse).then(names => { names[0] = 'Etc/UTC'; return names; }));
  const column = ((Math.floor((longitude + 180) * 10) % 3600) + 3600) % 3600;
  const row = Math.min(1799, Math.max(0, Math.floor((90 - latitude) * 10)));
  const index = (row * 3600 + column) * 2;
  let near = null, nearestKm = 60;
  for (const place of cityPlaces) {
    if (Math.abs(place.lat - latitude) > 60 / 111) continue;
    const distance = 111 * Math.hypot(place.lat - latitude, (place.lon - longitude) * Math.cos(latitude * Math.PI / 180));
    if (distance < nearestKm) { near = place; nearestKm = distance; }
  }
  return {lat: latitude, lon: longitude, timeZone: zoneNames[(zones[index] << 8) | zones[index + 1]] || 'Etc/UTC', point: true,
    name: near ? `near ${near.name}` : `at ${Math.abs(latitude).toFixed(1)}° ${latitude >= 0 ? 'N' : 'S'}, ${Math.abs(longitude).toFixed(1)}° ${longitude >= 0 ? 'E' : 'W'}`};
}
const escapeHtml = value => String(value).replace(/[&<>"']/g, character => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[character]));
async function pageWithPreview(url) {
  const params = url.searchParams;
  const dateText = params.get('date');
  let dayUtcMs = dateText && /^\d{4}-\d{2}-\d{2}$/.test(dateText) ? Date.parse(dateText + 'T00:00:00Z') : NaN;
  if (!Number.isFinite(dayUtcMs)) { const now = new Date(); dayUtcMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()); }
  const event = params.get('show') === 'sunrise' ? 'sunrise' : 'sunset';
  const clocks = ['winter-time', 'summer-time'].includes(params.get('clocks')) ? params.get('clocks') : 'as-they-are';
  const cityPlaces = await places();
  let place;
  if (params.has('point')) {
    const coordinates = params.get('point').split(',').map(Number);
    if (coordinates.length === 2 && coordinates.every(Number.isFinite) && Math.abs(coordinates[0]) <= 90 && Math.abs(coordinates[1]) <= 180) place = await pointPlace(...coordinates, cityPlaces);
  }
  place ??= cityPlaces.find(place => place.searchNames.includes(plainName(params.get('place') || '')));
  const date = new Intl.DateTimeFormat('en-GB', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'}).format(dayUtcMs).replace(',', '');
  let title = `Sunset and sunrise — ${date}`;
  if (place) {
    const result = placeEvent(place, dayUtcMs, event, clocks);
    const phrase = place.point ? place.name : `in ${place.name}`;
    title = `${eventWords(result)}${result.polar ? '' : ` ${event}`} ${phrase}, ${date}`;
  }
  const clockDescription = clocks === 'winter-time' ? ' Year-round winter time.' : clocks === 'summer-time' ? ' Year-round summer time.' : '';
  const description = `${title}.${clockDescription} Explore sunset and sunrise times around the world.`;
  const image = `${url.origin}/share.png`;
  const tags = {
    'og:type': 'website', 'og:site_name': 'Sunset and sunrise', 'og:title': title, 'og:description': description,
    'og:url': url.href, 'og:image': image, 'og:image:width': '1800', 'og:image:height': '900', 'og:image:alt': 'Sunset in Rotterdam on Sunday 25 October 2026, with a map of sunset times.',
  };
  const metadata = Object.entries(tags).map(([property, content]) => `<meta property="${property}" content="${escapeHtml(content)}">`).join('\n')
    + `\n<meta name="twitter:card" content="summary_large_image">\n<meta name="twitter:title" content="${escapeHtml(title)}">\n<meta name="twitter:description" content="${escapeHtml(description)}">\n<meta name="twitter:image" content="${escapeHtml(image)}">`;
  return (await assetText('/index.html')).replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(title)}</title>`).replace('</head>', `${metadata}\n</head>`);
}
function referralSource(request) {
  const referrer = request.headers.get('referer');
  if (!referrer) return 'unknown';
  let url;
  try { url = new URL(referrer); } catch { return 'unknown'; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'unknown';
  const host = url.hostname.replace(/\.$/, '');
  if (host === new URL(request.url).hostname) return 'internal';
  if (/(^|\.)google\.(com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(host)) return 'google';
  const sources = {
    'x.com': 'x', 'twitter.com': 'x', 't.co': 'x', 'bing.com': 'bing',
    'duckduckgo.com': 'duckduckgo', 'github.com': 'github', 'linkedin.com': 'linkedin',
    'lnkd.in': 'linkedin', 'reddit.com': 'reddit', 'redd.it': 'reddit',
    'ycombinator.com': 'hackernews', 'chatgpt.com': 'chatgpt', 'perplexity.ai': 'perplexity',
    'claude.ai': 'claude', 'facebook.com': 'facebook', 'instagram.com': 'instagram',
    'youtube.com': 'youtube', 'youtu.be': 'youtube',
  };
  if (host === 'chat.openai.com') return 'chatgpt';
  const domain = host.split('.').slice(-2).join('.');
  return Object.hasOwn(sources, domain) ? sources[domain] : 'other';
}

function countPage(request, response, ctx) {
  if (!ctx || request.method !== 'GET' || response.status !== 200 ||
      !/^text\/html\b/i.test(response.headers.get('content-type') || '')) return;
  const { headers } = request;
  const destination = headers.get('sec-fetch-dest');
  if ((destination && destination !== 'document') || headers.has('next-router-prefetch') ||
      ['purpose', 'sec-purpose', 'x-purpose', 'x-moz'].some(key => /prefetch|prerender|preview/i.test(headers.get(key) || ''))) return;
  const ua = headers.get('user-agent') || '';
  const automated = /bot|crawl|spider|preview|headless|lighthouse|httpclient|facebookexternalhit|fetcher|curl|wget|python|monitor|scanner|censys|chatgpt-user|claude-user|perplexity|google-extended|bytespider|slack|discord|whatsapp|telegram|skypeuripreview|meta-external|embedly|iframely|unfurl|linkexpander/i;
  const kind = /Mozilla\//i.test(ua) && !automated.test(ua) ? 'human' : 'bot';
  const code = request.cf?.country || headers.get('cf-ipcountry') || '';
  const country = /^[A-Z]{2}$/.test(code) && code !== 'XX' ? code : 'ZZ';
  const endpoint = 'https://jjpcodes.com/_site-count/sunsetsunrise/' + referralSource(request) + '/' + kind + '/' + country;
  ctx.waitUntil(fetch(endpoint, {
    redirect: 'manual',
    headers: { 'CF-Connecting-IP': '192.0.2.1', 'X-Forwarded-For': '192.0.2.1', 'X-Real-IP': '192.0.2.1' },
  }).catch(() => {}));
}

export default {
  async fetch(request, env = {}, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/__location/')) {
      if (!env.IP_LOCATION_PUBLISH_TOKEN || request.headers.get('Authorization') !== `Bearer ${env.IP_LOCATION_PUBLISH_TOKEN}`) return new Response('Not found', {status: 404});
      if (request.method !== 'PUT') return new Response('Method not allowed', {status: 405, headers: {Allow: 'PUT'}});
      const key = url.pathname.slice('/__location/'.length);
      if (!key.startsWith('ip-location/') || key.split('/').some(part => !part || part === '..')) return new Response('Invalid object key', {status: 400});
      const length = Number(request.headers.get('Content-Length'));
      if (!Number.isInteger(length) || length <= 0 || length > 8 * 1048576) return new Response('Expected an object of at most 8 MiB', {status: 413});
      await env.IP_LOCATION.put(key, request.body);
      if (key === 'ip-location/current.json') clearIpLocationCache(env.IP_LOCATION);
      return new Response(null, {status: 201, headers: {'Cache-Control': 'no-store'}});
    }
    if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', {status: 405, headers: {Allow: 'GET, HEAD'}});
    if (url.pathname === '/api/home') {
      const address = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Real-IP');
      const location = address && env.IP_LOCATION ? await lookupIpLocation(env.IP_LOCATION, address) : null;
      const country = [request.cf?.country, request.headers.get('CF-IPCountry')].find(value => typeof value === 'string' && /^[A-Z]{2}$/.test(value) && value !== 'XX');
      const home = location || (country ? {country} : null);
      return new Response(request.method === 'HEAD' ? null : home ? JSON.stringify(home) : null, {status: home ? 200 : 404, headers: {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'}});
    }
    if (url.pathname === '/' || url.pathname === '/index.html') {
      const page = await pageWithPreview(url);
      const response = new Response(request.method === 'HEAD' ? null : page, {headers: {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=0, must-revalidate'}});
      countPage(request, response, ctx);
      return response;
    }
    if (url.pathname === '/favicon.ico') return new Response(null, {status: 204, headers: {'Cache-Control': 'public, max-age=86400'}});
    const asset = WEB_ASSETS[url.pathname];
    if (!asset) return new Response('Not found', {status: 404});
    const headers = {'Content-Type': asset.type, 'Cache-Control': 'public, max-age=3600, must-revalidate', ETag: asset.etag, Vary: 'Accept-Encoding'};
    if (request.headers.get('If-None-Match') === asset.etag) return new Response(null, {status: 304, headers});
    const acceptsGzip = /\bgzip\b/.test(request.headers.get('Accept-Encoding') || '');
    if (acceptsGzip) headers['Content-Encoding'] = 'gzip';
    return new Response(request.method === 'HEAD' ? null : acceptsGzip ? bytesFromBase64(asset.data) : await assetBytes(url.pathname), {headers, ...(acceptsGzip ? {encodeBody: 'manual'} : {})});
  },
};
