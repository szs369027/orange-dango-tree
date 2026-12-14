(function (root) {
  'use strict';
  function number(value, min, max) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
      throw new Error('存档中的数值无效');
    }
    return Math.round(value * 100000) / 100000;
  }
  function choice(value, options) {
    if (!options.includes(value)) throw new Error('存档中的选项无效');
    return value;
  }
  function text(value, max) {
    if (typeof value !== 'string' || value.length > max) throw new Error('存档文字过长');
    return value;
  }
  function normalize(input) {
    if (!input || input.version !== 1 || !Number.isFinite(Date.parse(input.savedAt))) {
      throw new Error('存档格式或版本无效');
    }
    const source = input.settings;
    if (!source) throw new Error('存档缺少场景设置');
    const settings = {
      spatialMode: choice(source.spatialMode, ['tree', 'heart', 'scatter', 'nebula', 'vortex']),
      nailongPose: choice(source.nailongPose, ['hang', 'neat', 'stack']),
      glazeEdition: choice(source.glazeEdition, ['classic', 'matcha', 'cocoa', 'berry'])
    };
    for (const [key, min, max] of [
      ['bounciness', .15, 1], ['wiggleTempo', .1, 1], ['swayFlexibility', .15, 1.4],
      ['shimmerIntensity', .2, 1], ['lensIdx', 0, 2], ['auroraIdx', 0, 5],
      ['weatherMode', 0, 3], ['sitLookYaw', -1.35, 1.35], ['sitLookPitch', -.15, .88],
      ['targetPitchOffset', -.52, .72], ['yawTarget', -1e9, 1e9]
    ]) settings[key] = number(source[key], min, max);
    for (const key of ['lensIdx', 'auroraIdx', 'weatherMode']) {
      if (!Number.isInteger(settings[key])) throw new Error('存档选项索引无效');
    }
    for (const key of ['snowGlobeEnabled', 'gatherActive', 'sitPovActive']) {
      if (typeof source[key] !== 'boolean') throw new Error('存档开关无效');
      settings[key] = source[key];
    }
    if (!Array.isArray(source.lensDistances) || source.lensDistances.length !== 3) {
      throw new Error('存档镜头无效');
    }
    settings.lensDistances = source.lensDistances.map(value => number(value, 5, 16.5));
    if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 108) {
      throw new Error('团子数量无效');
    }
    const items = input.items.map(item => ({
      hNorm: number(item.hNorm, 0, 1), theta: number(item.theta, -1e6, 1e6),
      baseScale: number(item.baseScale, .1, 3), wavePhase: number(item.wavePhase, -1e6, 1e6),
      spinAngle: number(item.spinAngle, -1e6, 1e6)
    }));
    if (!Array.isArray(input.cards) || input.cards.length > 100) throw new Error('贺卡数量过多');
    const cards = input.cards.map(card => ({
      to: text(card.to, 28), body: text(card.body, 160), from: text(card.from, 24),
      paper: choice(card.paper, ['custard', 'blush', 'mint', 'velvet']), userCreated: true
    }));
    if (!Array.isArray(input.photos) || input.photos.length > 8) throw new Error('照片数量无效');
    const used = new Set();
    const photos = input.photos.map(photo => {
      const slot = number(photo.slot, 0, 7);
      if (!Number.isInteger(slot) || used.has(slot)) throw new Error('照片位置无效');
      used.add(slot);
      if (typeof photo.data !== 'string' || photo.data.length > 220000 ||
        !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(photo.data)) {
        throw new Error('照片数据无效或过大');
      }
      return { slot, data: photo.data };
    });
    const result = {
      version: 1, savedAt: new Date(input.savedAt).toISOString(),
      language: choice(input.language, ['zh', 'en']), settings, items, cards, photos
    };
    if (JSON.stringify(result).length > 1500000) throw new Error('存档过大');
    return result;
  }
  if (typeof module === 'object' && module.exports) module.exports = { normalize };
  else root.OrangeSceneSchema = { normalize };
})(typeof globalThis === 'object' ? globalThis : this);
