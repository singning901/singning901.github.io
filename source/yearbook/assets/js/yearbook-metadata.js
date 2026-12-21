/* Presentation only. Metadata is extracted from the original upload by the local admin. */
(() => {
  'use strict';
  const text = value => typeof value === 'string' ? value.trim() : '';
  const positive = value => typeof value === 'number' && Number.isFinite(value) && value > 0;
  const decimal = (value, digits = 2) => Number(value.toFixed(digits)).toString();

  function shutter(seconds) {
    if (!positive(seconds)) return '';
    if (seconds >= 1) return `${decimal(seconds, 3)} s`;
    const inverse = 1 / seconds;
    const denominator = Math.round(inverse);
    return Math.abs(inverse - denominator) / inverse < .015
      ? `1/${denominator} s` : `${decimal(seconds, 5)} s`;
  }

  function gps(photo) {
    const coordinates = photo?.exif?.gps;
    if (photo?.publishGps !== true || !coordinates) return null;
    const { latitude, longitude, altitude } = coordinates;
    if (![latitude, longitude].every(value => typeof value === 'number' && Number.isFinite(value)) ||
        Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
    const label = `${Math.abs(latitude).toFixed(5)}° ${latitude < 0 ? 'S' : 'N'}, ${Math.abs(longitude).toFixed(5)}° ${longitude < 0 ? 'W' : 'E'}`;
    const result = {
      label,
      href: `https://www.openstreetmap.org/?mlat=${encodeURIComponent(latitude)}&mlon=${encodeURIComponent(longitude)}#map=15/${encodeURIComponent(latitude)}/${encodeURIComponent(longitude)}`
    };
    if (typeof altitude === 'number' && Number.isFinite(altitude)) result.altitude = `${decimal(altitude, 1)} m`;
    return result;
  }

  function entries(photo = {}, compact = false) {
    const e = photo.exif && typeof photo.exif === 'object' ? photo.exif : {};
    const result = [];
    const add = (label, value, key) => { if (value) result.push({ label, value, key }); };
    let model = text(e.model);
    const make = text(e.make);
    if (make && !model) model = make;
    else if (make && model && !model.toLowerCase().includes(make.toLowerCase())) {
      const brand = make.split(/\s+/)[0];
      if (!brand || !model.toLowerCase().includes(brand.toLowerCase())) model = `${make} ${model}`;
    }
    add('相机', model || text(photo.camera), 'camera');
    add('镜头', text(e.lens) || text(photo.lens), 'lens');
    if (positive(e.focalLength)) add('焦距', `${decimal(e.focalLength)} mm`, 'focal');
    if (positive(e.aperture)) add('光圈', `f/${decimal(e.aperture)}`, 'aperture');
    add('快门', shutter(e.exposureTime), 'shutter');
    if (positive(e.iso)) add('ISO', decimal(e.iso, 0), 'iso');
    if (!compact) {
      add('拍摄时间', text(e.captured) || text(photo.captured), 'captured');
      if (positive(e.width) && positive(e.height)) add('原图尺寸', `${Math.round(e.width)} × ${Math.round(e.height)} px`, 'size');
      else add('导出尺寸', text(photo.exported), 'size');
      const location = gps(photo);
      if (location) {
        result.push({ label: 'GPS', value: location.label, href: location.href, key: 'gps' });
        add('海拔', location.altitude, 'altitude');
      }
    }
    return result;
  }

  function render(photo, compact = false) {
    const values = entries(photo, compact);
    if (!values.length) return null;
    const list = document.createElement('dl');
    list.className = compact ? 'yb-exif yb-exif--compact' : 'yb-exif';
    list.setAttribute('aria-label', compact ? '关键拍摄参数' : '拍摄档案');
    for (const item of values) {
      const group = document.createElement('div');
      group.className = 'yb-exif__item';
      if (item.key === 'camera' || item.key === 'lens') group.classList.add('yb-exif__item--wide');
      const label = document.createElement('dt'); label.textContent = item.label;
      const value = document.createElement('dd');
      if (item.href) {
        const link = document.createElement('a');
        link.className = 'yb-gps-link';
        link.href = item.href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.referrerPolicy = 'no-referrer';
        link.textContent = item.value + ' ↗';
        link.setAttribute('aria-label', `${item.value}，在 OpenStreetMap 中查看位置（新窗口）`);
        value.append(link);
      } else value.textContent = item.value;
      group.append(label, value); list.append(group);
    }
    return list;
  }
  window.YearbookMetadata = Object.freeze({ shutter, gps, entries, render });
})();
