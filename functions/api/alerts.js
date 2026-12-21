// Same-origin proxy + normalizer for live air raid alert data.
// Upstream JSON feeds send no CORS header, so the browser cannot fetch
// them directly. Data: siren.pp.ua public wrapper of the official
// Ukraine Alarm system (api.ukrainealarm.com), keyless. Cross-checked
// against alerts.in.ua. No API key is used or needed.
const NAMES = {
  '3':'Khmelnytskyi','4':'Vinnytsia','5':'Rivne','8':'Volyn','9':'Dnipropetrovsk',
  '10':'Zhytomyr','11':'Zakarpattia','12':'Zaporizhzhia','13':'Ivano-Frankivsk',
  '14':'Kyiv Oblast','15':'Kirovohrad','16':'Luhansk','17':'Mykolaiv','18':'Odesa',
  '19':'Poltava','20':'Sumy','21':'Ternopil','22':'Kharkiv','23':'Kherson',
  '24':'Cherkasy','25':'Chernihiv','26':'Chernivtsi','27':'Lviv','28':'Donetsk',
  '31':'Kyiv City','9999':'Crimea','564':'Zaporizhzhia','926':'Mykolaiv','1293':'Kharkiv'
};
const NOMINAL = new Set(['16','9999']); // standing alerts, occupied territory
let regionCache = null, regionCacheAt = 0;

async function getJSON(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'lisaorg.ca members alert map' }, cf: { cacheTtl: 15 } });
  if (!r.ok) throw new Error(url + ' HTTP ' + r.status);
  return r.json();
}

export async function onRequestGet() {
  const fetchedAt = new Date();
  try {
    if (!regionCache || Date.now() - regionCacheAt > 3600000) {
      regionCache = await getJSON('https://siren.pp.ua/api/v3/regions');
      regionCacheAt = Date.now();
    }
    const alerts = await getJSON('https://siren.pp.ua/api/v3/alerts');
    const parent = {}; const stateIds = [];
    for (const s of regionCache.states || []) {
      if (NAMES[s.regionId] && !['564','926','1293'].includes(s.regionId)) stateIds.push(s.regionId);
      const walk = (node) => { parent[node.regionId] = s.regionId; (node.regionChildIds || []).forEach(walk); };
      walk(s);
    }
    parent['564'] = '12'; parent['926'] = '17'; parent['1293'] = '22';
    const byState = {};
    for (const id of stateIds) byState[id] = { id, name: NAMES[id], level: 'none', areas: [], since: null, latestUpdate: null, nominal: NOMINAL.has(id) };
    let feedLatest = null, longStanding = 0;
    const weekAgo = Date.now() - 7 * 86400000;
    for (const entry of alerts) {
      for (const a of entry.activeAlerts || []) {
        if (a.type !== 'AIR') continue;
        const lvl = (a.activeAlertLevels || [])[0] || {};
        const created = Date.parse(lvl.createdAt || a.lastUpdate || entry.lastUpdate);
        const updated = Date.parse(a.lastUpdate || entry.lastUpdate);
        if (!isNaN(updated) && (!feedLatest || updated > feedLatest)) feedLatest = updated;
        const sid = parent[entry.regionId] || parent[a.regionId];
        if (!sid || !byState[sid]) continue;
        if (!NOMINAL.has(sid) && created < weekAgo) { longStanding++; continue; }
        const st = byState[sid];
        const level = (lvl.alertLevel || 'Red').toLowerCase();
        if (level === 'red' || st.level === 'none') st.level = level;
        const areaName = entry.regionEngName || entry.regionName;
        if (areaName && !st.areas.some(x => x.name === areaName)) st.areas.push({ name: areaName, level, since: isNaN(created) ? null : new Date(created).toISOString() });
        if (!isNaN(created) && (!st.since || created < Date.parse(st.since))) st.since = new Date(created).toISOString();
        if (!isNaN(updated) && (!st.latestUpdate || updated > Date.parse(st.latestUpdate))) st.latestUpdate = new Date(updated).toISOString();
      }
    }
    const regions = Object.values(byState);
    const active = regions.filter(r => r.level !== 'none' && !r.nominal);
    return Response.json({
      ok: true,
      fetchedAt: fetchedAt.toISOString(),
      feedLatestUpdate: feedLatest ? new Date(feedLatest).toISOString() : null,
      source: 'siren.pp.ua public wrapper of the official Ukraine Alarm system, cross-checked against alerts.in.ua',
      activeOblastCount: active.length,
      redCount: active.filter(r => r.level === 'red').length,
      yellowCount: active.filter(r => r.level === 'yellow').length,
      nominal: regions.filter(r => r.nominal && r.level !== 'none').map(r => r.name),
      longStandingExcluded: longStanding,
      regions
    }, { headers: { 'Cache-Control': 'public, max-age=15', 'Content-Type': 'application/json' } });
  } catch (e) {
    return Response.json({ ok: false, fetchedAt: fetchedAt.toISOString(), error: String(e && e.message || e) },
      { status: 502, headers: { 'Cache-Control': 'no-store' } });
  }
}
