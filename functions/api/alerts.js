// Same-origin proxy + normalizer for live air raid alert data.
// Upstream feeds send no CORS header, so the browser cannot fetch them
// directly. Ukrainian data: siren.pp.ua public wrapper of the official
// Ukraine Alarm system (api.ukrainealarm.com), keyless. Russian-region
// alerts and cross-border launch-site activity: alerts.in.ua public
// Markdown situation report (alerts.in.ua/llm), parsed server-side,
// with start times for launch-site records from its structured feed.
// No API key is used or needed.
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


const RU = {
  'ru-ru-smo':'Smolensk','ru-ru-klu':'Kaluga','ru-ru-bry':'Bryansk','ru-ru-orl':'Oryol',
  'ru-ru-tul':'Tula','ru-ru-krs':'Kursk','ru-ru-bel':'Belgorod','ru-ru-vor':'Voronezh',
  'ru-ru-lip':'Lipetsk','ru-ru-tam':'Tambov','ru-ru-rya':'Ryazan','ru-ru-pnz':'Penza',
  'ru-ru-sar':'Saratov','ru-ru-ros':'Rostov','ru-ru-vgg':'Volgograd','ru-ru-ast':'Astrakhan',
  'ru-ru-kl':'Kalmykia','ru-ru-kda':'Krasnodar','ru-ru-ad':'Adygea','ru-ru-sta':'Stavropol',
  'ru-ru-kc':'Karachay-Cherkessia','ru-ru-kb':'Kabardino-Balkaria','ru-ru-se':'North Ossetia',
  'ru-ru-in':'Ingushetia','ru-ru-ce':'Chechnya','ru-ru-da':'Dagestan'
};
// alerts.in.ua transliterates Ukrainian names; map those spellings to map ids.
const RU_ALIASES = {
  'Smolenska':'ru-ru-smo','Kaluzka':'ru-ru-klu','Bryanska':'ru-ru-bry','Orlovska':'ru-ru-orl',
  'Tulska':'ru-ru-tul','Kurska':'ru-ru-krs','Bielhorodska':'ru-ru-bel','Voronezska':'ru-ru-vor','Voronezka':'ru-ru-vor',
  'Lipetska':'ru-ru-lip','Tambovska':'ru-ru-tam','Riazanska':'ru-ru-rya','Penzenska':'ru-ru-pnz',
  'Saratovska':'ru-ru-sar','Rostovska':'ru-ru-ros','Volhohradska':'ru-ru-vgg','Astrakhanska':'ru-ru-ast',
  'Respublika Kalmykiia':'ru-ru-kl','Kalmykiia':'ru-ru-kl','Krasnodarskyi krai':'ru-ru-kda',
  'Respublika Adyheia':'ru-ru-ad','Stavropolskyi krai':'ru-ru-sta',
  'Karachaievo-Cherkeska Respublika':'ru-ru-kc','Kabardyno-Balkarska Respublika':'ru-ru-kb',
  'Respublika Pivnichna Osetiia':'ru-ru-se','Pivnichna Osetiia':'ru-ru-se',
  'Respublika Inhushetiia':'ru-ru-in','Inhushetiia':'ru-ru-in','Chechenska Respublika':'ru-ru-ce',
  'Respublika Dahestan':'ru-ru-da','Dahestan':'ru-ru-da',
  // Cyrillic names used by the structured feed
  'Смоленська':'ru-ru-smo','Калузька':'ru-ru-klu','Брянська':'ru-ru-bry','Орловська':'ru-ru-orl',
  'Тульська':'ru-ru-tul','Курська':'ru-ru-krs','Бєлгородська':'ru-ru-bel','Воронезька':'ru-ru-vor',
  'Липецька':'ru-ru-lip','Тамбовська':'ru-ru-tam','Рязанська':'ru-ru-rya','Пензенська':'ru-ru-pnz',
  'Саратовська':'ru-ru-sar','Ростовська':'ru-ru-ros','Волгоградська':'ru-ru-vgg','Астраханська':'ru-ru-ast',
  'Республіка Калмикія':'ru-ru-kl','Краснодарський край':'ru-ru-kda','Республіка Адигея':'ru-ru-ad',
  'Ставропольський край':'ru-ru-sta','Карачаєво-Черкеська Республіка':'ru-ru-kc',
  'Кабардино-Балкарська Республіка':'ru-ru-kb','Республіка Північна Осетія':'ru-ru-se',
  'Республіка Інгушетія':'ru-ru-in','Чеченська Республіка':'ru-ru-ce','Республіка Дагестан':'ru-ru-da'
};
const MONTHS = {Jan:0,Feb:1,Mar:2,Apr:3,May:4,Jun:5,Jul:6,Aug:7,Sep:8,Oct:9,Nov:10,Dec:11};

async function getText(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'lisaorg.ca members alert map' }, cf: { cacheTtl: 15 } });
  if (!r.ok) throw new Error(url + ' HTTP ' + r.status);
  return r.text();
}

// Parse Russian alerts + launch-site activity from the alerts.in.ua
// Markdown SITREP. Section 3 bold entries are regions under alert;
// the cross-border line lists launch-site activity, a distinct type.
function parseRussian(md, structured) {
  const regions = {};
  for (const [id, name] of Object.entries(RU)) {
    regions[id] = { id, name, country: 'Russia', level: 'none', type: 'none', launchActivity: false, since: null, launchSince: null, areas: [], coverage: 0, threat: 'none' };
  }
  const local = md.match(/\((?:Europe\/Kyiv, )?(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})([+-]\d{2}:\d{2})\)/);
  const reportDate = local ? { y:+local[1], mo:+local[2]-1, d:+local[3], offset: local[7] } : null;
  const reportTime = local ? `${local[1]}-${local[2]}-${local[3]}T${local[4]}:${local[5]}:${local[6]}${local[7]}` : null;
  const sinceISO = (txt) => {
    if (!reportDate || !txt) return null;
    let m = txt.match(/since (?:(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2}), )?(\d{1,2}):(\d{2})/);
    if (!m) return null;
    let { y, mo, d } = reportDate;
    if (m[1]) { mo = MONTHS[m[1]]; d = +m[2]; if (mo > reportDate.mo) y -= 1; }
    const pad = (n) => String(n).padStart(2, '0');
    let iso = `${y}-${pad(mo+1)}-${pad(d)}T${pad(+m[3])}:${m[4]}:00${reportDate.offset}`;
    // Bare time later than the report time means it started yesterday.
    if (!m[1] && reportTime && Date.parse(iso) > Date.parse(reportTime)) {
      iso = new Date(Date.parse(iso) - 86400000).toISOString();
    }
    return new Date(Date.parse(iso)).toISOString();
  };
  const sec3 = (md.split('## 3. CURRENT WARNING STATUS')[1] || '').split('## 4.')[0];
  for (const line of sec3.split('\n')) {
    const head = line.match(/^\*\*([^*]+?)(?: \([^)]*\))?\*\* — (.*)$/);
    if (!head) continue;
    const id = RU_ALIASES[head[1].trim().replace(/ oblast$/, '')];
    if (!id) continue;
    const r = regions[id];
    const lvl = head[2].match(/Alert level: (red|yellow)/) || head[2].match(/\[(red|yellow) \(/);
    r.level = lvl ? lvl[1] : 'red';
    r.threat = r.level === 'red' ? 'missile' : 'uav';
    r.type = 'alert';
    r.coverage = 1; // oblast-level alert in the report: whole region
    r.since = sinceISO(head[2]);
  }
  const launchLine = sec3.split('\n').find(l => l.startsWith('**Cross-border launch-site activity'));
  if (launchLine) {
    for (const [alias, id] of Object.entries(RU_ALIASES)) {
      if (/[А-Яа-я]/.test(alias)) continue;
      if (launchLine.includes(alias + ' (') || launchLine.includes(alias + ' oblast (')) {
        regions[id].launchActivity = true;
        // One tracked launch area, not a whole-region alert: partial
        // coverage so the fill renders proportionately lighter.
        if (regions[id].type !== 'alert') { regions[id].coverage = 0.15; regions[id].threat = 'uav'; }
        if (regions[id].type === 'none') regions[id].type = 'launch';
      }
    }
  }
  // Structured feed carries start times for launch-site records, which
  // the Markdown report does not state. Its timestamps are seconds
  // since an offset epoch (value + 1640000000 = Unix seconds).
  let structuredLatest = null;
  // Oblast-level UAV threats (structured feed "pt", at=90): alerts.in.ua
  // paints the whole oblast yellow for these even where the air raid
  // alert itself is held only at raion level (e.g. Kharkiv, Dec 21 2026).
  // The siren feed carries no equivalent record, so without this layer
  // the map shows a dark wedge alerts.in.ua does not. Map fill only:
  // these do not change oblast counts or the side list.
  const oblastThreats = [];
  if (structured && Array.isArray(structured.fa)) {
    for (const a of structured.fa) {
      const id = RU_ALIASES[(a.n || '').trim()];
      if (!id || !regions[id].launchActivity) continue;
      if (typeof a.s === 'number') regions[id].launchSince = new Date((a.s + 1640000000) * 1000).toISOString();
    }
    if (structured.meta && structured.meta.last_updated_at) structuredLatest = new Date(structured.meta.last_updated_at).toISOString();
  }
  if (structured && Array.isArray(structured.pt)) {
    for (const a of structured.pt) {
      const id = String(a.luid || '');
      if (a.t !== 'o' || a.at !== 90 || !NAMES[id] || NOMINAL.has(id)) continue;
      oblastThreats.push({ oblastId: id, since: typeof a.s === 'number' ? new Date((a.s + 1640000000) * 1000).toISOString() : null });
    }
  }
  const list = Object.values(regions);
  return {
    available: true,
    reportTime: reportTime ? new Date(Date.parse(reportTime)).toISOString() : null,
    structuredLatest,
    alertCount: list.filter(r => r.type === 'alert').length,
    launchCount: list.filter(r => r.launchActivity).length,
    oblastThreats,
    regions: list
  };
}

async function getRussian() {
  const [md, structured] = await Promise.all([
    getText('https://api.alerts.in.ua/v3/alerts/active.md'),
    getJSON('https://api.alerts.in.ua/v3/alerts/active.json').catch(() => null)
  ]);
  return parseRussian(md, structured);
}

export async function onRequestGet() {
  const fetchedAt = new Date();
  try {
    if (!regionCache || Date.now() - regionCacheAt > 3600000) {
      regionCache = await getJSON('https://siren.pp.ua/api/v3/regions');
      regionCacheAt = Date.now();
    }
    const [alerts, russian] = await Promise.all([
      getJSON('https://siren.pp.ua/api/v3/alerts'),
      getRussian().catch(e => ({ available: false, error: String(e && e.message || e), alertCount: 0, launchCount: 0, oblastThreats: [], regions: [] }))
    ]);
    const parent = {}; const nodeInfo = {}; const stateIds = []; const districtCount = {};
    for (const s of regionCache.states || []) {
      if (NAMES[s.regionId] && !['564','926','1293'].includes(s.regionId)) { stateIds.push(s.regionId); districtCount[s.regionId] = (s.regionChildIds || []).length; }
      const walk = (node, districtId) => {
        parent[node.regionId] = s.regionId;
        nodeInfo[node.regionId] = { stateId: s.regionId, districtId: node.regionType === 'District' ? node.regionId : districtId, type: node.regionType, name: node.regionName };
        (node.regionChildIds || []).forEach(c => walk(c, node.regionType === 'District' ? node.regionId : districtId));
      };
      walk(s, null);
    }
    parent['564'] = '12'; parent['926'] = '17'; parent['1293'] = '22';
    // City-community pseudo-states: scope is the city hromada itself.
    nodeInfo['564'] = { stateId: '12', districtId: '149', type: 'Community', name: nodeInfo['564']?.name };
    nodeInfo['926'] = { stateId: '17', districtId: '98', type: 'Community', name: nodeInfo['926']?.name };
    nodeInfo['1293'] = { stateId: '22', districtId: '124', type: 'Community', name: nodeInfo['1293']?.name };
    const byState = {};
    for (const id of stateIds) byState[id] = { id, name: NAMES[id], level: 'none', areas: [], since: null, latestUpdate: null, nominal: NOMINAL.has(id), totalDistricts: districtCount[id] || 0, coverage: 0, threat: 'none', threats: [] };
    let feedLatest = null, longStanding = 0;
    const unitAlertMap = {};
    const weekAgo = Date.now() - 7 * 86400000;
    // English names by region id, from the entries themselves; the
    // regions tree carries Ukrainian names only.
    const engNames = {};
    for (const entry of alerts) if (entry.regionEngName) engNames[entry.regionId] = entry.regionEngName;
    const seenAgg = new Set();
    for (const entry of alerts) {
      for (const a of entry.activeAlerts || []) {
        if (a.type !== 'AIR' && a.type !== 'ARTILLERY') continue; // URBAN_FIGHTS not in legend
        const lvl = (a.activeAlertLevels || [])[0] || {};
        const created = Date.parse(lvl.createdAt || a.lastUpdate || entry.lastUpdate);
        const updated = Date.parse(a.lastUpdate || entry.lastUpdate);
        if (!isNaN(updated) && (!feedLatest || updated > feedLatest)) feedLatest = updated;
        // The alert's own regionId is its scope. A community entry also
        // lists alerts held at district/state scope above it (e.g. the
        // Nikopolskyi district alert appears under each Nikopol-area
        // community); attributing those to the entry's community paints
        // only that hromada and pollutes the oblast area list.
        const scopeId = a.regionId || entry.regionId;
        const sid = parent[scopeId] || parent[entry.regionId];
        if (!sid || !byState[sid]) continue;
        const level = (lvl.alertLevel || 'Red').toLowerCase();
        // Threat type drives colour, per alerts.in.ua legend: missile
        // threat red, threat of UAV use yellow, artillery orange.
        const threat = a.type === 'ARTILLERY' ? 'artillery' : level === 'red' ? 'missile' : 'uav';
        // Raion/hromada-level scope for the map. Long-standing records
        // (frontline artillery) still colour their hromada, matching
        // alerts.in.ua, even though they are excluded from oblast counts.
        const info = nodeInfo[scopeId] || nodeInfo[entry.regionId];
        const scopeName = engNames[scopeId] || (scopeId === entry.regionId ? entry.regionName : info && info.name);
        if (info) {
          const key = scopeId + '|' + threat;
          const rec = { scopeId, scopeType: info.type, oblastId: sid, districtId: info.districtId, name: scopeName, threat, level, type: a.type, since: isNaN(created) ? null : new Date(created).toISOString() };
          if (!unitAlertMap[key] || (rec.since && (!unitAlertMap[key].since || rec.since < unitAlertMap[key].since))) unitAlertMap[key] = rec;
        }
        // Oblast aggregation counts each scoped alert once, however
        // many child entries repeat it.
        const aggKey = scopeId + '|' + threat;
        if (seenAgg.has(aggKey)) continue;
        seenAgg.add(aggKey);
        if (!NOMINAL.has(sid) && created < weekAgo) { longStanding++; continue; }
        const st = byState[sid];
        if (!st.threats.includes(threat)) st.threats.push(threat);
        const prio = { missile: 3, uav: 2, artillery: 1, none: 0 };
        if (prio[threat] > prio[st.threat]) st.threat = threat;
        if (a.type === 'AIR' && (level === 'red' || st.level === 'none')) st.level = level;
        if (st.level === 'none' && a.type === 'ARTILLERY') st.level = 'artillery';
        if (info && info.type === 'State') st.stateScope = true;
        if (info && info.type === 'District') (st.districtScopes || (st.districtScopes = new Set())).add(scopeId);
        if (scopeName && !st.areas.some(x => x.name === scopeName && x.threat === threat)) st.areas.push({ name: scopeName, level, threat, since: isNaN(created) ? null : new Date(created).toISOString() });
        if (!isNaN(created) && (!st.since || created < Date.parse(st.since))) st.since = new Date(created).toISOString();
        if (!isNaN(updated) && (!st.latestUpdate || updated > Date.parse(st.latestUpdate))) st.latestUpdate = new Date(updated).toISOString();
      }
    }
    // Oblast-level UAV threats from alerts.in.ua: whole-oblast yellow
    // fill on the map, as there. Counts and list level stay siren-based.
    for (const t of russian.oblastThreats || []) {
      const key = t.oblastId + '|uav';
      if (!unitAlertMap[key]) {
        unitAlertMap[key] = { scopeId: t.oblastId, scopeType: 'Oblast threat', oblastId: t.oblastId, districtId: null, name: NAMES[t.oblastId], threat: 'uav', level: 'yellow', type: 'THREAT', since: t.since };
      }
      if (byState[t.oblastId]) byState[t.oblastId].stateScope = true;
    }
    for (const st of Object.values(byState)) {
      // Proportion of the oblast affected, for proportionate fill
      // intensity: distinct alert areas over district count, capped.
      st.coverage = st.level === 'none' ? 0 : st.totalDistricts ? Math.min(1, st.areas.length / st.totalDistricts) : 1;
      // Partial: alert held below oblast level and not covering every
      // district, so the side list can say so instead of implying the
      // whole oblast carries the headline level (Dnipropetrovsk red is
      // Nikopol hromada only; the rest is yellow or clear).
      st.partial = st.level !== 'none' && !st.stateScope &&
        (!st.districtScopes || st.districtScopes.size < st.totalDistricts);
      delete st.stateScope; delete st.districtScopes;
    }
    const regions = Object.values(byState);
    const active = regions.filter(r => r.level !== 'none' && !r.nominal);
    return Response.json({
      ok: true,
      fetchedAt: fetchedAt.toISOString(),
      feedLatestUpdate: feedLatest ? new Date(feedLatest).toISOString() : null,
      source: 'Ukraine: siren.pp.ua public wrapper of the official Ukraine Alarm system. Russia: alerts.in.ua situation report (alerts.in.ua/llm).',
      russian,
      activeOblastCount: active.length,
      redCount: active.filter(r => r.level === 'red').length,
      yellowCount: active.filter(r => r.level === 'yellow').length,
      nominal: regions.filter(r => r.nominal && r.level !== 'none').map(r => r.name),
      longStandingExcluded: longStanding,
      unitAlerts: Object.values(unitAlertMap),
      regions
    }, { headers: { 'Cache-Control': 'public, max-age=15', 'Content-Type': 'application/json' } });
  } catch (e) {
    return Response.json({ ok: false, fetchedAt: fetchedAt.toISOString(), error: String(e && e.message || e) },
      { status: 502, headers: { 'Cache-Control': 'no-store' } });
  }
}
