(() => {
  'use strict';
  const runtime = window.orangeSceneRuntime;
  const schema = window.OrangeSceneSchema;
  if (!runtime || !schema) return;
  const key = 'orange_dango_scene_v1';
  const repo = 'https://github.com/szs369027/orange-dango-tree';
  const root = document.createElement('aside');
  root.id = 'sceneSave';
  root.innerHTML = `<button id="sceneSaveToggle" type="button" aria-expanded="false" aria-controls="sceneSavePanel">保存场景</button>
    <section id="sceneSavePanel" hidden aria-label="保存场景">
      <p id="sceneSaveStatus" role="status" aria-live="polite">正在读取存档…</p>
      <button id="sceneSaveLocal" type="button" disabled>保存到本机</button>
      <button id="sceneSaveGithub" type="button" disabled>保存到 GitHub</button>
      <p id="sceneSaveNotice">本机自动记住场景。保存到 GitHub 后，其他设备也能打开。</p>
      <textarea id="sceneSavePayload" aria-label="复制此存档到 GitHub 正文" readonly hidden></textarea>
      <a id="sceneSaveIssue" target="_blank" rel="noopener noreferrer" hidden>打开 GitHub 提交保存</a>
    </section>`;
  document.body.append(root);
  const toggle = root.querySelector('#sceneSaveToggle');
  const panel = root.querySelector('#sceneSavePanel');
  const status = root.querySelector('#sceneSaveStatus');
  const localButton = root.querySelector('#sceneSaveLocal');
  const githubButton = root.querySelector('#sceneSaveGithub');
  const payloadBox = root.querySelector('#sceneSavePayload');
  const issueLink = root.querySelector('#sceneSaveIssue');
  let initialized = false;
  let revision = 0;
  let lastContent = '';
  let timer;
  let language = '';
  let pendingAt = '';
  let checking = false;
  try { pendingAt = sessionStorage.getItem(key + '_pending') || ''; } catch (_) {}
  const cloud = window.OrangeSceneCloud?.create({
    runtime, schema, root, key, say, getRevision: () => revision, saveLocal: saveSafely
  });

  function say(message, type = 'ready') {
    status.textContent = message;
    status.dataset.status = type;
  }
  function fingerprint(snapshot) {
    const { yawTarget, ...settings } = snapshot.settings;
    return JSON.stringify({
      settings, language: snapshot.language, cards: snapshot.cards,
      photos: snapshot.photos, items: snapshot.items.map(({ spinAngle, ...item }) => item)
    });
  }
  function persist() {
    if (!initialized || !runtime.isReady()) return null;
    const snapshot = schema.normalize(runtime.capture());
    localStorage.setItem(cloud?.localKey() || key, JSON.stringify(snapshot));
    lastContent = fingerprint(snapshot);
    say(language === 'en' ? 'Saved on this device.' : '已保存在这台设备，下次打开会自动恢复。');
    return snapshot;
  }
  function saveSafely() {
    try { return persist(); }
    catch (error) {
      say(language === 'en' ? 'Could not save locally. Please save to cloud.' : '本机保存失败，请保存到云端。' + error.message, 'error');
      return null;
    }
  }
  function queueSave(event) {
    if (event && root.contains(event.target)) return;
    revision += 1;
    clearTimeout(timer);
    timer = setTimeout(saveSafely, 900);
  }
  toggle.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
  });
  root.addEventListener('pointerdown', event => event.stopPropagation());
  root.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.key === 'Escape') {
      panel.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
      toggle.focus();
    }
  });
  document.addEventListener('pointerdown', event => {
    if (!root.contains(event.target)) {
      panel.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
    }
  });
  for (const event of ['click', 'input', 'change', 'pointerup', 'keyup', 'wheel']) {
    document.addEventListener(event, queueSave, { passive: true });
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveSafely(); });
  window.addEventListener('pagehide', saveSafely);
  localButton.addEventListener('click', saveSafely);

  async function encodeSnapshot(snapshot) {
    let format = 'json';
    let bytes = new TextEncoder().encode(JSON.stringify(snapshot));
    if (typeof CompressionStream === 'function') {
      const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
      bytes = new Uint8Array(await new Response(stream).arrayBuffer());
      format = 'gzip';
    }
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return 'ORANGE_DANGO_SAVE_V1\n' + format + '\n' + btoa(binary);
  }
  async function resizePhotos(photos, size) {
    return Promise.all(photos.map(async photo => {
      const image = new Image();
      image.src = photo.data;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      canvas.getContext('2d').drawImage(image, 0, 0, size, size);
      return { slot: photo.slot, data: canvas.toDataURL('image/jpeg', .75) };
    }));
  }
  githubButton.addEventListener('click', async () => {
    if (!runtime.isReady()) {
      say(language === 'en' ? 'Enter the tree scene first.' : '请先进入树景，再保存场景。', 'error');
      return;
    }
    githubButton.disabled = true;
    let popup;
    try {
      const snapshot = schema.normalize(runtime.capture());
      saveSafely();
      // Open during the tap gesture, then navigate after compression.
      popup = window.open('about:blank', '_blank');
      if (popup) popup.opener = null;
      let body = await encodeSnapshot(snapshot);
      let resized = false;
      for (const size of [256, 128, 96, 64]) {
        if (body.length <= 62000 || !snapshot.photos.length) break;
        snapshot.photos = await resizePhotos(snapshot.photos, size);
        body = await encodeSnapshot(snapshot);
        resized = true;
      }
      if (body.length > 62000) {
        if (popup) popup.close();
        say(language === 'en' ? 'Too many photo details for GitHub. Remove some photos and retry. The scene remains saved locally.' : '照片细节过多，超过 GitHub 单次保存大小。请减少照片后重试，本机场景仍已保存。', 'error');
        return;
      }
      const url = new URL(repo + '/issues/new');
      url.searchParams.set('title', '[场景存档] ' + snapshot.savedAt);
      if (body.length < 5800) {
        url.searchParams.set('body', body);
        payloadBox.hidden = true;
        say(language === 'en' ? 'Submit the issue in GitHub. Allow a moment for the website to update.' : '请在 GitHub 点击提交，随后等待网页更新。');
      } else {
        payloadBox.value = body;
        payloadBox.hidden = false;
        let copied = false;
        try { await navigator.clipboard.writeText(body); copied = true; } catch (_) {}
        url.searchParams.set('body', '请用复制的存档完整替换这段文字，然后提交。');
        say(copied
          ? (language === 'en' ? 'Photo save copied. Paste into the GitHub issue body and submit.' : '含照片的存档已复制，请在 GitHub 正文里粘贴替换后提交。')
          : (language === 'en' ? 'Copy the text below, paste into the GitHub issue body and submit.' : '请复制下方存档，在 GitHub 正文里粘贴替换后提交。'));
      }
      issueLink.href = url.href;
      issueLink.hidden = false;
      pendingAt = snapshot.savedAt;
      try { sessionStorage.setItem(key + '_pending', pendingAt); } catch (_) {}
      if (resized) {
        status.textContent += language === 'en'
          ? ' Repository photos were reduced in size. The local save keeps the larger photos.'
          : ' 仓库照片已缩小，本机保留较清晰的照片。';
      }
      if (popup) popup.location.replace(url.href);
      else say(language === 'en' ? 'Tap the GitHub link below to submit the save.' : '请点击下方 GitHub 链接提交保存。');
    } catch (error) {
      if (popup) popup.close();
      say((language === 'en' ? 'Save failed. ' : '保存失败。') + error.message, 'error');
    } finally { githubButton.disabled = false; }
  });

  function translate() {
    language = document.documentElement.lang === 'en' ? 'en' : 'zh';
    toggle.textContent = language === 'en' ? 'Save scene' : '保存场景';
    panel.setAttribute('aria-label', toggle.textContent);
    localButton.textContent = language === 'en' ? 'Save on this device' : '保存到本机';
    githubButton.textContent = language === 'en' ? 'Save to GitHub' : '保存到 GitHub';
    issueLink.textContent = language === 'en' ? 'Open GitHub to submit save' : '打开 GitHub 提交保存';
    if (!cloud) root.querySelector('#sceneSaveNotice').textContent = language === 'en'
      ? 'This device remembers your scene. GitHub saves work across devices.'
      : '本机自动记住场景。保存到 GitHub 后，其他设备也能打开。';
  }
  new MutationObserver(translate).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  translate();

  async function checkPublished() {
    if (cloud) return;
    if (!pendingAt || checking || document.hidden || !navigator.onLine) return;
    checking = true;
    try {
      const response = await fetch('data/latest.json', { cache: 'no-store', signal: AbortSignal.timeout(6000) });
      if (!response.ok) return;
      const data = await response.json();
      if (data.savedAt && Date.parse(data.savedAt) >= Date.parse(pendingAt)) {
        pendingAt = '';
        try { sessionStorage.removeItem(key + '_pending'); } catch (_) {}
        say(language === 'en' ? 'GitHub save published. Other devices can now open this scene.' : 'GitHub 存档已发布，其他设备现在可以打开这个场景。');
      }
    } catch (_) {} finally { checking = false; }
  }
  window.addEventListener('focus', checkPublished);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkPublished(); });
  setInterval(checkPublished, 10000);

  async function initialize() {
    if (cloud?.hasScene()) {
      await cloud.restore();
      finishInitialize();
      return;
    }
    let local;
    try {
      const stored = localStorage.getItem(key);
      if (stored) local = schema.normalize(JSON.parse(stored));
    } catch (_) { say('本机存档无法读取，正在检查 GitHub 存档。', 'error'); }
    if (local) {
      try {
        await runtime.restore(local);
        lastContent = fingerprint(local);
        say(language === 'en' ? 'Restored this device’s scene.' : '已恢复这台设备保存的场景。');
      } catch (_) {
        local = null;
        say('本机存档恢复失败，正在检查 GitHub 存档。', 'error');
      }
    }
    const startRevision = revision;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6000);
      let response;
      try { response = await fetch('data/latest.json', { cache: 'no-store', signal: controller.signal }); }
      finally { clearTimeout(timeout); }
      if (response.ok) {
        const data = await response.json();
        if (data.snapshot !== null) {
          const cloud = schema.normalize(data);
          if (revision === startRevision && (!local || Date.parse(cloud.savedAt) > Date.parse(local.savedAt))) {
            await runtime.restore(cloud);
            lastContent = fingerprint(cloud);
            try { localStorage.setItem(key, JSON.stringify(cloud)); } catch (_) {}
            say(language === 'en' ? 'Restored the GitHub scene.' : '已恢复 GitHub 保存的场景。');
          }
        }
      }
    } catch (_) {
      if (!local) say(language === 'en' ? 'Start playing. Changes save on this device.' : '开始游玩后会自动保存到这台设备。');
    }
    finishInitialize();
  }
  function finishInitialize() {
    initialized = true;
    localButton.disabled = githubButton.disabled = false;
    cloud?.ready();
    if (status.textContent === '正在读取存档…') say(language === 'en' ? 'Changes save automatically on this device.' : '游玩时会自动保存在这台设备。');
    // Photo decoding and dispenser bursts finish asynchronously after the tap event.
    setInterval(() => {
      if (!runtime.isReady()) return;
      try {
        if (fingerprint(schema.normalize(runtime.capture())) !== lastContent) saveSafely();
      } catch (_) {}
    }, 3000);
  }
  initialize().catch(error => say('恢复失败，请刷新重试。' + error.message, 'error'));
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
