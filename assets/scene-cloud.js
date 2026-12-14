(() => {
  'use strict';
  const idPattern = /^[a-f0-9]{48}$/;
  window.OrangeSceneCloud = {
    create({ runtime, schema, root, key, say, getRevision, saveLocal }) {
      const api = (window.OrangeCloudConfig?.apiUrl || '').replace(/\/$/, '');
      if (!api) return null;
      let sceneId = '';
      const query = new URL(location.href).searchParams;
      const requested = query.get('scene');
      const badLink = requested !== null && !idPattern.test(requested);
      if (requested && !badLink) sceneId = requested;
      if (requested === null) {
        try {
          const previous = localStorage.getItem(key + '_last_cloud');
          if (idPattern.test(previous || '')) sceneId = previous;
        } catch (_) {}
      }
      let access;
      function readAccess() {
        access = null;
        try {
          const stored = JSON.parse(localStorage.getItem(key + '_access_' + sceneId));
          if (/^[a-f0-9]{64}$/.test(stored?.token || '') && Number.isInteger(stored.revision)) access = stored;
        } catch (_) {}
      }
      readAccess();
      const english = () => document.documentElement.lang === 'en';
      const localKey = () => sceneId ? key + '_scene_' + sceneId : key;
      const button = document.createElement('button');
      button.id = 'sceneSaveCloud';
      button.type = 'button';
      button.disabled = true;
      root.querySelector('#sceneSaveGithub').before(button);
      root.querySelector('#sceneSaveGithub').hidden = true;
      const group = document.createElement('div');
      group.id = 'sceneCloudLinkGroup';
      group.hidden = true;
      group.innerHTML = '<label for="sceneCloudLink"></label><input id="sceneCloudLink" type="text" readonly /><button id="sceneCloudCopy" type="button"></button>';
      button.after(group);
      const input = group.querySelector('input');
      const copy = group.querySelector('button');
      function translate() {
        button.textContent = english() ? 'Save to cloud · no account' : '保存到云端 · 免登录';
        group.querySelector('label').textContent = english() ? 'Your scene link' : '专属场景链接';
        copy.textContent = english() ? 'Copy scene link' : '复制场景链接';
        root.querySelector('#sceneSaveNotice').textContent = english()
          ? 'This device remembers your changes. Cloud saves open on other devices using your scene link.'
          : '本机自动记住修改。云端保存后，收藏或发送专属链接，下次打开直接恢复。';
      }
      new MutationObserver(translate).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
      translate();
      function showLink() {
        if (!sceneId) return;
        const url = new URL(location.href);
        url.search = '';
        url.hash = '';
        url.searchParams.set('scene', sceneId);
        input.value = url.href;
        group.hidden = false;
      }
      input.addEventListener('click', () => input.select());
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(input.value);
          say(english() ? 'Link copied. Open it to restore this scene.' : '链接已复制，收藏或发送给朋友即可。');
        } catch (_) {
          input.focus(); input.select();
          say(english() ? 'Press and hold the selected link to copy.' : '请长按选中的链接复制。');
        }
      });
      async function request(path, options = {}) {
        const response = await fetch(api + path, { ...options, cache: 'no-store', signal: AbortSignal.timeout(20000) });
        if (!response.ok) {
          const error = new Error('Cloud save failed');
          error.status = response.status;
          throw error;
        }
        return response.json();
      }
      function message(error, restoring = false) {
        const zh = {
          404: '这个云端存档不存在，请检查链接。',
          409: '云端存档已有更新，请刷新后再保存。本机修改仍已保留。',
          413: '场景照片过大，请减少照片后重试。本机修改仍已保留。',
          429: '保存太频繁，请稍等一分钟再试。本机修改仍已保留。',
          507: '云端存储暂时已满，本机修改仍已保留。'
        };
        const en = {
          404: 'Scene not found. Check the link.',
          409: 'The cloud scene changed. Reload before saving. Local changes are kept.',
          413: 'Scene too large. Remove some photos. Local changes are kept.',
          429: 'Please wait a minute before saving again. Local changes are kept.',
          507: 'Cloud storage is full. Local changes are kept.'
        };
        return (english() ? en : zh)[error.status] || (restoring
          ? (english() ? 'Cloud unavailable. Cached scenes still work on this device.' : '暂时无法读取云端；这台设备已缓存的场景仍可使用。')
          : (english() ? 'Cloud save failed. Local changes are kept; please retry.' : '云端保存失败，本机修改仍已保留，请联网后重试。'));
      }
      button.addEventListener('click', async () => {
        if (!runtime.isReady()) return;
        button.disabled = true;
        try {
          const snapshot = schema.normalize(runtime.capture());
          saveLocal();
          say(english() ? 'Saving to cloud…' : '正在保存到云端…');
          const token = access?.token || Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
          const updating = !!(sceneId && access);
          const result = await request(updating ? '/scenes/' + sceneId : '/scenes', {
            method: updating ? 'PUT' : 'POST',
            headers: { 'Content-Type': 'application/json', ...(updating ? { Authorization: 'Bearer ' + token, 'If-Match': String(access.revision) } : {}) },
            body: JSON.stringify({ snapshot, ...(updating ? {} : { writeToken: token }) })
          });
          if (!idPattern.test(result.id) || !Number.isInteger(result.revision)) throw new Error('Invalid cloud response');
          sceneId = result.id;
          access = { token, revision: result.revision };
          let stored = true;
          try {
            localStorage.setItem(key + '_access_' + sceneId, JSON.stringify(access));
            localStorage.setItem(key + '_last_cloud', sceneId);
          } catch (_) { stored = false; }
          const url = new URL(location.href);
          url.searchParams.set('scene', sceneId);
          history.replaceState(null, '', url.href);
          saveLocal();
          showLink();
          say(stored ? (english() ? 'Saved to cloud. Keep the link below to reopen this scene.' : '已保存到云端！收藏或复制下方链接，下次打开直接恢复。')
            : (english() ? 'Saved to cloud. Copy the link now; browser storage is unavailable.' : '已保存到云端。浏览器无法记住存档，请立即复制下方链接。'));
        } catch (error) { say(message(error), 'error'); }
        finally { button.disabled = false; }
      });
      return {
        localKey,
        hasScene: () => !!sceneId || badLink,
        ready: () => { button.disabled = false; },
        async restore() {
          if (badLink) { say(english() ? 'Invalid scene link.' : '场景链接格式不正确，请检查链接。', 'error'); return; }
          let local;
          try {
            local = schema.normalize(JSON.parse(localStorage.getItem(localKey())));
            await runtime.restore(local);
            say(english() ? 'Restored your cached scene.' : '已恢复这台设备缓存的场景。');
          } catch (_) { local = null; }
          const startRevision = getRevision();
          try {
            const result = await request('/scenes/' + sceneId);
            const snapshot = schema.normalize(result.snapshot);
            if (getRevision() !== startRevision) return;
            if (!local || Date.parse(snapshot.savedAt) > Date.parse(local.savedAt)) {
              await runtime.restore(snapshot);
              try { localStorage.setItem(localKey(), JSON.stringify(snapshot)); } catch (_) {}
              say(english() ? 'Restored the cloud scene.' : '已恢复云端保存的场景。');
            }
            if (access) {
              access.revision = result.revision;
              try { localStorage.setItem(key + '_access_' + sceneId, JSON.stringify(access)); } catch (_) {}
            }
            try { localStorage.setItem(key + '_last_cloud', sceneId); } catch (_) {}
            showLink();
          } catch (error) { say(message(error, true), 'error'); }
        }
      };
    }
  };
})();
