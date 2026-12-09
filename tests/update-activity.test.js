'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  renderAbout, renderFeatured, isVisibleEvent, loadPublicRepositories, replaceSection,
} = require('../update-activity');

const repo = (name, overrides = {}) => ({
  name, owner: { login: 'furkankoykiran' }, private: false, visibility: 'public',
  archived: false, fork: false, language: 'TypeScript', stargazers_count: 8,
  html_url: `https://github.com/furkankoykiran/${name}`, ...overrides,
});
const about = '```python\nclass Developer:\n    self_note = "Keep my personal statements"\n\n    def building(self):\n        return {\n            "stale": ["no-longer-public"],\n        }\n\nme = Developer()\n```';

test('About excludes private, archived, forked and missing projects while retaining personal copy', () => {
  const result = renderAbout([
    repo('DevTo-MCP'),
    repo('freqtrade-mcp', { private: true, visibility: 'private' }),
    repo('OmniWire-MCP', { archived: true }),
    repo('.claude', { fork: true }),
    repo('fcode'), repo('fsecurity'),
  ], about);
  assert.match(result, /"mcp_servers": \["DevTo-MCP"\]/);
  assert.match(result, /"dev_tools": \["fcode", "fsecurity"\]/);
  assert.match(result, /Keep my personal statements/);
  for (const name of ['freqtrade-mcp', 'OmniWire-MCP', '.claude', 'upwork-mcp', 'no-longer-public']) {
    assert.ok(!result.includes(name), name);
  }
});

test('About removes old project names even when no public candidates remain', () => {
  const result = renderAbout([], about);
  assert.ok(!result.includes('no-longer-public'));
  assert.match(result, /return \{\n\n        \}/);
});

test('Featured tolerates missing projects and uses live public metadata only', () => {
  const result = renderFeatured([
    repo('DevTo-MCP', { stargazers_count: 19, language: 'Python' }),
    repo('freqtrade-mcp', { private: true, visibility: 'private' }),
    repo('OmniWire-MCP', { archived: true }),
    repo('.claude', { fork: true }),
  ]);
  assert.match(result, /Python · ★ 19/);
  assert.ok(result.includes('DevTo-MCP'));
  for (const name of ['freqtrade-mcp', 'OmniWire-MCP', '.claude', 'Quorum']) assert.ok(!result.includes(name), name);
  assert.equal(renderFeatured([]), 'No active public projects are currently featured.');
});

test('Old public events cannot reintroduce an owned repository that is now private', () => {
  const available = new Set(['furkankoykiran/fcode']);
  const event = (name, isPublic = true) => ({ repo: { name }, public: isPublic });
  assert.equal(isVisibleEvent(event('furkankoykiran/no-longer-public'), available), false);
  assert.equal(isVisibleEvent(event('furkankoykiran/furkankoykiran'), available), false);
  assert.equal(isVisibleEvent(event('furkankoykiran/fcode'), available), true);
  assert.equal(isVisibleEvent(event('other/public-project'), available), true);
  assert.equal(isVisibleEvent(event('other/private-project', false), available), false);
});

test('Public repository discovery paginates past 100 and filters owner and visibility', async (t) => {
  const urls = [];
  t.mock.method(global, 'fetch', async (url) => {
    urls.push(url);
    const page = new URL(url).searchParams.get('page');
    const data = page === '1'
      ? Array.from({ length: 100 }, (_, index) => repo(`first-${index}`))
      : [repo('second-page'), repo('secret', { private: true, visibility: 'private' }), repo('fork', { fork: true }), repo('old', { archived: true }), repo('foreign', { owner: { login: 'other' } })];
    return new Response(JSON.stringify(data));
  });
  const result = await loadPublicRepositories();
  assert.equal(urls.length, 2);
  assert.equal(result.length, 101);
  assert.equal(result.at(-1).name, 'second-page');
});

test('A failed metadata request rejects instead of publishing an empty or stale section', async (t) => {
  t.mock.method(global, 'fetch', async () => new Response('{}', { status: 503 }));
  await assert.rejects(loadPublicRepositories(), /HTTP 503/);
});

test('Missing and duplicate section markers fail visibly', () => {
  assert.throws(() => replaceSection('no marker', 'ABOUT', 'replacement'), /missing or ambiguous/);
  const section = '<!-- ABOUT_START -->\nold\n<!-- ABOUT_END -->';
  assert.throws(() => replaceSection(section + section, 'ABOUT', 'replacement'), /missing or ambiguous/);
  assert.equal(replaceSection(section, 'ABOUT', 'new'), '<!-- ABOUT_START -->\nnew\n<!-- ABOUT_END -->');
});

test('All generated sections exist exactly once in the README', () => {
  const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
  for (const name of ['ABOUT', 'ACTIVITY', 'BLOG', 'FEATURED', 'CONTRIBUTIONS']) {
    assert.doesNotThrow(() => replaceSection(readme, name, 'fixture'));
  }
});
