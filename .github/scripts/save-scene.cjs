'use strict';
const fs = require('node:fs');
const zlib = require('node:zlib');
const { normalize } = require('../../assets/scene-schema.js');

async function main() {
  const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const owner = process.env.GITHUB_REPOSITORY.split('/')[0];
  const actor = event.issue ? event.issue.user.login : process.env.GITHUB_ACTOR;
  if (actor !== owner) throw new Error('Only the repository owner can publish a scene');
  const body = event.issue ? event.issue.body : event.inputs?.snapshot;
  if (!body) return;
  const lines = body.trim().split(/\r?\n/);
  if (lines.length !== 3 || lines[0] !== 'ORANGE_DANGO_SAVE_V1' ||
    !['json', 'gzip'].includes(lines[1]) || !/^[A-Za-z0-9+/]+={0,2}$/.test(lines[2]) ||
    body.length > 65000) throw new Error('Invalid scene save request');
  let buffer = Buffer.from(lines[2], 'base64');
  if (lines[1] === 'gzip') buffer = zlib.gunzipSync(buffer, { maxOutputLength: 1500000 });
  const snapshot = normalize(JSON.parse(buffer.toString('utf8')));
  if (Date.parse(snapshot.savedAt) > Date.now() + 300000) throw new Error('Save timestamp is in the future');
  const endpoint = 'https://api.github.com/repos/' + process.env.GITHUB_REPOSITORY + '/contents/data/latest.json';
  const headers = {
    Authorization: 'Bearer ' + process.env.GITHUB_TOKEN,
    Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28'
  };
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetch(endpoint + '?ref=main', { headers, signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error('Could not read saved scene: ' + response.status);
    const file = await response.json();
    const previous = JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'));
    if (previous.savedAt && Date.parse(previous.savedAt) >= Date.parse(snapshot.savedAt)) {
      console.log('A newer scene is already saved');
      return;
    }
    const saved = await fetch(endpoint, {
      method: 'PUT', headers, signal: AbortSignal.timeout(20000),
      body: JSON.stringify({
        message: 'save: 保存橘子团子场景',
        content: Buffer.from(JSON.stringify(snapshot, null, 2) + '\n').toString('base64'),
        sha: file.sha, branch: 'main'
      })
    });
    if (saved.ok) {
      console.log('Scene saved to data/latest.json');
      return;
    }
    if (![409, 422].includes(saved.status)) throw new Error('Could not save scene: ' + saved.status);
  }
  throw new Error('Concurrent updates prevented saving; retry this workflow');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
