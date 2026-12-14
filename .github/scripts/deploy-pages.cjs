// Deploy the exact artifact returned by upload-pages-artifact, including on reruns.
const { appendFileSync } = require('node:fs');

async function deploy(env = process.env, request = fetch, pause = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  if (!/^\d+$/.test(env.PAGES_ARTIFACT_ID || '')) throw new Error('Missing Pages artifact ID');
  const base = `${env.GITHUB_API_URL || 'https://api.github.com'}/repos/${env.GITHUB_REPOSITORY}/pages/deployments`;
  const headers = {
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'X-GitHub-Api-Version': '2022-11-28'
  };
  async function json(url, options) {
    const response = await request(url, { ...options, signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`Pages request failed (${response.status})`);
    return response.json();
  }
  const identity = await json(env.ACTIONS_ID_TOKEN_REQUEST_URL, {
    headers: { Authorization: `Bearer ${env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}` }
  });
  if (!identity.value) throw new Error('Missing deployment identity');
  const deployment = await json(base, {
    method: 'POST', headers,
    body: JSON.stringify({ artifact_id: Number(env.PAGES_ARTIFACT_ID), pages_build_version: env.GITHUB_SHA, oidc_token: identity.value })
  });
  if (!deployment.id) throw new Error('Missing deployment ID');
  const endpoint = `${base}/${encodeURIComponent(deployment.id)}`;
  for (let attempt = 0; attempt < 120; attempt++) {
    await pause(5000);
    const result = await json(endpoint, { headers });
    if (result.status === 'succeed') {
      if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `page_url=${deployment.page_url}\n`);
      console.log('Pages deployment succeeded');
      return deployment;
    }
    if (['errored', 'canceled', 'deployment_failed', 'deployment_content_failed', 'deployment_cancelled'].includes(result.status)) {
      throw new Error(`Pages deployment failed: ${result.status}`);
    }
  }
  await json(`${endpoint}/cancel`, { method: 'POST', headers });
  throw new Error('Pages deployment timed out');
}

module.exports = { deploy };
if (require.main === module) deploy().catch(error => { console.error(error.message); process.exitCode = 1; });
