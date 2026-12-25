// Only touch scalars owned by the home editor. Leave comments and other theme sections intact.
const ranges = {
  speed: [25,180], depth: [0,100], sun_size: [60,135], tilt: [0,7], mark_size: [70,120], rpm: [1,9],
  model_size: [65,120], model_opacity: [25,100], model_speed: [35,180], model_orbit: [0,140]
};
const options = {
  mark: ['auto','carbon','porcelain','signal'],
  tone_day: ['light','dark'], tone_night: ['light','dark'], projects: ['split','rows'],
  transition: ['layers','fade','none'], accent: ['ink','amber','stone']
};
const checks = [
  'effects','birds','boat','enable','once_per_session','shortcuts','motion3d','shore',
  'models','model_archive','model_lab','model_links','model_journal','model_lines','model_motion','model_follow'
];
const keys = [...Object.keys(ranges), ...Object.keys(options), ...checks, 'image','image_night','tagline','vertical'];
function decode(raw) {
  const v = raw.trim();
  if (v.startsWith('"')) return JSON.parse(v);
  if (v.startsWith("'")) return v.slice(1,-1).replaceAll("''","'");
  if (v === 'true' || v === 'false') return v === 'true';
  return v;
}

export function homeSettings(source, changes = {}) {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) throw Error('首页设置格式有误');
  for (const key of Object.keys(changes)) {
    if (!keys.includes(key)) throw Error('未知设置项 ' + key);
    const val = changes[key];
    let ok = typeof val === 'string' && val.length <= 180 && !/[\u0000-\u001f]/.test(val);
    if (key in ranges) {
      const [min,max] = ranges[key];
      ok = Number.isFinite(val) && val >= min && val <= max;
    } else if (checks.includes(key)) ok = typeof val === 'boolean';
    else if (key in options) ok = options[key].includes(val);
    else if (key.startsWith('image')) ok = ok && (!val || /^\/img\/[^/\\'"<>?#]+$/.test(val));
    if (!ok) throw Error('请检查设置项 ' + key);
  }
  let section = '';
  const hero = {};
  const text = source.split('\n').map(line => {
    const header = /^([\w-]+):/.exec(line);
    if (header) section = header[1];
    const match = /^  (\w+):[ \t]*(.*?)(\r?)$/.exec(line);
    if (!match) return line;
    const [,key,raw,cr] = match;
    if (!keys.includes(key) || section !== (['enable','once_per_session'].includes(key) ? 'intro' : 'hero')) return line;
    const value = key in ranges ? Number(raw) : decode(raw);
    hero[key] = value;
    if (!Object.hasOwn(changes,key) || changes[key] === value) return line;
    hero[key] = changes[key];
    return '  ' + key + ': ' + JSON.stringify(changes[key]) + cr;
  }).join('\n');
  for (const key of Object.keys(changes)) if (!Object.hasOwn(hero,key)) throw Error('配置中缺少 ' + key);
  return { hero, text };
}
