// -----------------------------------------------------------------------------
// Fake GitHub REST API, in memory. Enough of the API for the launch steps:
// repositories, template generation, contents, Git Data, settings, topics,
// labels, secrets, issues. `deny` simulates a missing token permission.
// -----------------------------------------------------------------------------

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createHash } from 'node:crypto';
import sodium from 'libsodium-wrappers';
import { startFake } from './server.js';

const TEMPLATE_DIR = new URL('../fixtures/template/', import.meta.url).pathname;

function readTree(dir, root = dir, out = {}) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) readTree(path, root, out);
    else out[relative(root, path)] = readFileSync(path, 'utf8');
  }
  return out;
}

export const TEMPLATE_FILES = readTree(TEMPLATE_DIR);

const sha = (value) => createHash('sha1').update(String(value)).digest('hex');

export async function startFakeGitHub({ login = 'alice', ownerType = 'User', isTemplate = true } = {}) {
  await sodium.ready;
  const keyPair = sodium.crypto_box_keypair();
  const repos = new Map();
  const commits = new Map(); // sha -> { files, parents }
  const trees = new Map(); // sha -> files
  const blobs = new Map(); // sha -> base64 content
  let issueCounter = 0;

  function addRepo(fullName, files, { template = false, branch = 'main' } = {}) {
    const treeSha = sha(JSON.stringify(files));
    trees.set(treeSha, { ...files });
    const commitSha = sha(`${fullName}:${treeSha}:${Math.random()}`);
    commits.set(commitSha, { tree: treeSha, parents: [] });
    const [owner, name] = fullName.split('/');
    const repo = {
      full_name: fullName,
      name,
      owner: { login: owner },
      html_url: `https://github.com/${fullName}`,
      default_branch: branch,
      is_template: template,
      private: false,
      refs: { [branch]: commitSha },
      settings: {},
      topics: [],
      labels: new Map(),
      secrets: {},
      security: {},
      subscribed: false,
      workflowPermissions: null,
      issues: [],
      comments: [],
      runs: [],
      pulls: [],
      dispatches: [],
      branchInfo: {},
    };
    repos.set(fullName.toLowerCase(), repo);
    return repo;
  }

  addRepo('GladysAssistant/integration-template-js', TEMPLATE_FILES, { template: isTemplate });

  const filesOf = (repo, ref = repo.default_branch) => {
    const commitSha = repo.refs[ref] ?? ref;
    const commit = commits.get(commitSha);
    return commit ? trees.get(commit.tree) : null;
  };

  const fake = {
    login,
    repos,
    deny: {}, // "METHOD /path" -> accepted permissions header (403)
    branchDelay: 0, // GET ref answers 404 this many times after creation
    keyPair,
    filesOf,
    addRepo,
    shared: new Map(), // "owner/repo" (lower case) -> permissions of the token's user (collaborator)
    invitations: [], // { id, full, inviter, permissions } waiting for the token's user
    searches: [], // q of every /search/issues call
    // Answers to the next invitation accepts, before the normal one:
    // { status, accept?: true (GitHub accepted it anyway), headers?, message? }
    inviteFailures: [],
    tokens: {}, // other tokens accepted: token -> login
    authors: [], // every write: { method, path, login }
    rateLimited: null, // (method, path) => true: 403, hourly limit spent
    quotaHeaders: null, // x-ratelimit-… headers added to every answer
    calls: 0, // every call received
  };

  let ids = 100;
  const now = () => new Date().toISOString();
  const repoOf = (full) => repos.get(full.toLowerCase());
  // --- helpers to script what Claude / the CI do in a repository
  fake.comment = (full, body, { bot = true, login: who = bot ? 'github-actions[bot]' : login } = {}) => {
    const repo = repoOf(full);
    const c = { id: ++ids, body, user: { login: who, type: bot ? 'Bot' : 'User' }, created_at: now(), updated_at: now(), html_url: `${repo.html_url}/issues/1#issuecomment-${ids}` };
    repo.comments.push(c);
    return c;
  };
  fake.addRun = (full, run) => {
    const repo = repoOf(full);
    const r = {
      id: ++ids,
      status: 'completed',
      conclusion: 'success',
      event: 'issues',
      created_at: now(),
      run_started_at: now(),
      updated_at: now(),
      jobs: [],
      ...run,
    };
    r.html_url = `${repo.html_url}/actions/runs/${r.id}`;
    r.jobs = r.jobs.map((j) => ({ id: ++ids, status: 'completed', html_url: `${r.html_url}/job/${ids}`, steps: [], ...j }));
    repo.runs.unshift(r);
    return r;
  };
  /** A commit on a branch (e.g. Claude's work merged on main). */
  fake.commitTo = (full, branch, files, message = 'Work') => {
    const repo = repoOf(full);
    const base = filesOf(repo, branch) ?? {};
    const treeSha = sha(JSON.stringify({ ...base, ...files }) + Math.random());
    trees.set(treeSha, { ...base, ...files });
    const commitSha = sha(`${treeSha}:${message}`);
    commits.set(commitSha, { tree: treeSha, parents: [repo.refs[branch]], message });
    repo.refs[branch] = commitSha;
    repo.pushedAt = new Date().toISOString();
    return commitSha;
  };
  // What the dispatched workflows do (overridable per test).
  fake.storeCheck = { conclusion: 'success', log: '2026-01-01T00:00:00.0000000Z [warning] docker_image: registry check skipped\n' };
  fake.release = { conclusion: 'success', bump: 'minor' };
  fake.onDispatch = (full, workflow, body) => {
    const repo = repoOf(full);
    if (workflow === 'store-check.yml') {
      const failed = fake.storeCheck.conclusion !== 'success';
      fake.addRun(full, {
        path: '.github/workflows/store-check.yml',
        event: 'workflow_dispatch',
        conclusion: fake.storeCheck.conclusion,
        jobs: [{ name: 'store-check', conclusion: fake.storeCheck.conclusion, log: fake.storeCheck.log, steps: [{ name: 'Store admission checks', conclusion: failed ? 'failure' : 'success' }] }],
      });
    }
    if (workflow === 'release.yml') {
      const files = filesOf(repo, body.ref);
      const headSha = repo.refs[body.ref];
      const manifest = JSON.parse(files['gladys-assistant-integration.json']);
      const [major, minor, patch] = manifest.version.split('.').map(Number);
      const version = fake.release.bump === 'minor' ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;
      manifest.version = version;
      manifest.docker_image = manifest.docker_image.replace(/:[^:]+$/, `:${version}`);
      const failed = fake.release.conclusion !== 'success';
      // A run failing before the bump (release.failBeforeBump) pushes nothing.
      if (!(failed && fake.release.failBeforeBump)) {
        (repo.tags ??= {})[`v${version}`] = fake.commitTo(full, body.ref, { 'gladys-assistant-integration.json': `${JSON.stringify(manifest, null, 2)}\n` }, `chore(release): ${version}`);
        fake.lastReleaseVersion = version;
      }
      fake.addRun(full, {
        path: '.github/workflows/release.yml',
        event: 'workflow_dispatch',
        head_sha: headSha,
        conclusion: fake.release.conclusion,
        jobs: [
          { name: 'prepare', conclusion: 'success' },
          { name: 'build / build', conclusion: failed ? 'failure' : 'success', steps: [{ name: 'Build and push', conclusion: failed ? 'failure' : 'success' }] },
        ],
      });
    }
  };

  /** A pull request opened by someone else (Dependabot…), with its checks. */
  fake.addPull = (full, { title, author = 'dependabot[bot]', branch, checks = ['success'], conflict = false, fork = null }) => {
    const repo = repoOf(full);
    const sha = fake.commitTo(full, branch, { [`${branch}.txt`]: 'x\n' }, title);
    const number = repo.issues.length + repo.pulls.length + 1;
    const pr = { number, title, state: 'open', draft: false, merged_at: null, created_at: now(), conflict,
      head: { ref: branch, sha, repo: { full_name: fork ?? repo.full_name } }, base: { ref: repo.default_branch }, user: { login: author, type: 'Bot' }, html_url: `${repo.html_url}/pull/${number}` };
    repo.pulls.push(pr);
    repo.checkRuns ??= {};
    repo.checkRuns[sha] = checks.map((c, i) => ({ id: ++ids, name: `check-${i}`, status: c === 'running' ? 'in_progress' : 'completed', conclusion: c === 'running' ? null : c }));
    return pr;
  };
  /** An issue opened by someone (for the « Issues et PR » page). */
  fake.addIssue = (full, { title, author = 'bob', bot = false, comments = 0, state = 'open', labels = [] }) => {
    const repo = repoOf(full);
    issueCounter += 1;
    const issue = { number: issueCounter, title, state, comments, labels: labels.map((name) => ({ name, color: 'd73a4a' })),
      user: { login: author, type: bot ? 'Bot' : 'User' }, author_association: 'NONE', created_at: now(), updated_at: now(), html_url: `${repo.html_url}/issues/${issueCounter}` };
    repo.issues.push(issue);
    return issue;
  };
  /** Text of a file of a repository, on a branch (default branch by default). */
  fake.fileAt = (full, path, ref) => {
    const repo = repoOf(full);
    return filesOf(repo, ref ?? repo.default_branch)?.[path];
  };
  fake.pushBranch = (full, branch, commits, files) => {
    const repo = repoOf(full);
    const list = commits.map((message, i) => ({ sha: sha(`${branch}:${message}:${i}`), message, date: new Date(Date.now() + i * 1000).toISOString() }));
    repo.branchInfo[branch] = { commits: list, files };
    repo.refs[branch] = list.at(-1).sha;
    repo.pushedAt = new Date().toISOString();
    return list;
  };

  const server = await startFake(async (req) => {
    fake.calls += 1;
    if (fake.rateLimited?.(req.method, req.path)) {
      return {
        status: 403,
        headers: { 'x-ratelimit-limit': '5000', 'x-ratelimit-remaining': '0', 'x-ratelimit-resource': 'core', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 3600) },
        body: { message: 'API rate limit exceeded' },
      };
    }
    const answer = await handle(req);
    // Done, but the answer is lost on the way back (timeout, proxy): what a retry must survive.
    if (fake.loseAnswer?.(req.method, req.path)) return { status: 502, body: { message: 'Bad Gateway' } };
    const reply = answer && fake.quotaHeaders ? { ...answer, headers: { ...answer.headers, ...fake.quotaHeaders } } : answer;
    // ETag on reads, 304 when unchanged (free in the real rate limit).
    if (req.method === 'GET' && reply && (reply.status ?? 200) === 200 && typeof reply.body === 'object') {
      const etag = `"${sha(JSON.stringify(reply.body))}"`;
      if (req.headers['if-none-match'] === etag) {
        fake.notModified = (fake.notModified ?? 0) + 1;
        return { status: 304, body: '' };
      }
      return { ...reply, headers: { ...reply.headers, etag } };
    }
    return reply;
  });

  function handle({ method, path, query, body, headers }) {
    const denied = fake.deny[`${method} ${path}`];
    if (denied) {
      return {
        status: 403,
        headers: { 'x-accepted-github-permissions': denied },
        body: { message: 'Resource not accessible by personal access token' },
      };
    }
    // Tokens: "test-token" is alice's; fake.tokens adds others (token -> login).
    const token = String(headers.authorization ?? '').replace(/^Bearer /, '');
    const who = token === 'test-token' ? login : fake.tokens[token];
    if (!who && method !== 'GET') {
      return { status: 401, body: { message: 'Bad credentials' } };
    }
    if (method !== 'GET') fake.authors.push({ method, path, login: who });

    if (method === 'GET' && path === '/user' && !who) {
      return { status: 401, body: { message: 'Bad credentials' } };
    }
    if (method === 'GET' && path === '/user') {
      return { body: { login: who }, headers: { 'github-authentication-token-expiration': '2027-02-25 10:00:00 UTC' } };
    }
    if (method === 'GET' && path === '/user/subscriptions') return { body: [] };
    if (method === 'POST' && path === '/graphql') {
      // Last push of many repositories (GitHub.reposPushedAt): rN: repository(…) { pushedAt }
      if (/\{ pushedAt \}/.test(body.query)) {
        fake.pushedQueries = [...(fake.pushedQueries ?? []), body.variables];
        if (fake.graphqlDown) return { status: 502, body: { message: 'Bad Gateway' } };
        const data = {};
        for (let n = 0; body.variables[`o${n}`] !== undefined; n += 1) {
          const repo = repoOf(`${body.variables[`o${n}`]}/${body.variables[`n${n}`]}`);
          data[`r${n}`] = repo && !repo.deleted ? { pushedAt: repo.pushedAt ?? '2026-01-01T00:00:00Z' } : null;
        }
        return { body: { data } };
      }
      // Branches of many repositories (GitHub.readBranches): rN: repository(…) { refs(refPrefix: "refs/heads/" …) … }
      if (/\brefs\(refPrefix: "refs\/heads\/"/.test(body.query)) {
        fake.branchQueries = [...(fake.branchQueries ?? []), body.variables];
        if (fake.graphqlDown) return { status: 502, body: { message: 'Bad Gateway' } };
        const data = {};
        const errors = [];
        for (let n = 0; body.variables[`o${n}`] !== undefined; n += 1) {
          const repo = repoOf(`${body.variables[`o${n}`]}/${body.variables[`n${n}`]}`);
          if (!repo || repo.deleted) {
            data[`r${n}`] = null;
            errors.push({ type: 'NOT_FOUND', path: [`r${n}`], message: 'Could not resolve to a Repository' });
            continue;
          }
          const baseName = body.variables[`d${n}`];
          // Commits reachable from the default branch (parents followed).
          const reachable = new Set();
          for (let s = repo.refs[baseName], todo = [s]; todo.length; ) {
            s = todo.pop();
            if (!s || reachable.has(s)) continue;
            reachable.add(s);
            todo.push(...(commits.get(s)?.parents ?? []));
          }
          const ahead = (name) => {
            if (repo.branchInfo[name]) return repo.branchInfo[name].commits.length;
            let count = 0;
            for (let s = repo.refs[name], todo = [s], seen = new Set(); todo.length; ) {
              s = todo.pop();
              if (!s || seen.has(s) || reachable.has(s)) continue;
              seen.add(s);
              count += 1;
              todo.push(...(commits.get(s)?.parents ?? []));
            }
            return count;
          };
          const names = Object.keys(repo.refs).sort();
          data[`r${n}`] = {
            refs: {
              totalCount: names.length,
              nodes: names.map((name) => {
                const pr = repo.pulls.filter((p) => p.head.ref === name).at(-1);
                return {
                  name,
                  target: { oid: repo.refs[name], committedDate: fake.branchDates?.[`${repo.full_name}:${name}`] ?? now() },
                  compare: { behindBy: name === baseName ? 0 : ahead(name) },
                  associatedPullRequests: {
                    nodes: pr ? [{ number: pr.number, url: pr.html_url, state: pr.state === 'open' ? 'OPEN' : pr.merged_at ? 'MERGED' : 'CLOSED', headRefOid: pr.state === 'open' ? repo.refs[name] : pr.head.sha }] : [],
                  },
                };
              }),
            },
          };
        }
        return { body: { data, ...(errors.length ? { errors } : {}) } };
      }
      // Files of many repositories (GitHub.readFiles): rN: repository(owner: $oN, name: $nN) { object(expression: $eN) … }
      if (/\brepository\(owner: \$o0\b/.test(body.query)) {
        fake.fileQueries = [...(fake.fileQueries ?? []), body.variables];
        if (fake.graphqlDown) return { status: 502, body: { message: 'Bad Gateway' } };
        const data = {};
        const errors = [];
        for (let n = 0; body.variables[`o${n}`] !== undefined; n += 1) {
          const repo = repoOf(`${body.variables[`o${n}`]}/${body.variables[`n${n}`]}`);
          const [ref, ...file] = String(body.variables[`e${n}`]).split(':');
          if (!repo || repo.deleted) {
            data[`r${n}`] = null;
            errors.push({ type: 'NOT_FOUND', path: [`r${n}`], message: 'Could not resolve to a Repository' });
            continue;
          }
          const text = filesOf(repo, ref === 'HEAD' ? repo.default_branch : ref)?.[file.join(':')];
          data[`r${n}`] = { object: text === undefined ? null : { text, isTruncated: false } };
        }
        return { body: { data, ...(errors.length ? { errors } : {}) } };
      }
      const id = body.variables?.id;
      if (!/updateSubscription/.test(body.query) || !id) return { body: { errors: [{ message: 'unsupported' }] } };
      if (fake.graphqlFails?.has(id)) return { body: { errors: [{ message: `Could not resolve to a node with the global id of '${id}'` }] } };
      fake.threadSubscriptions = [...(fake.threadSubscriptions ?? []), id];
      return { body: { data: { updateSubscription: { subscribable: { viewerSubscription: 'SUBSCRIBED' } } } } };
    }
    const logPath = /^\/_logs\/([^/]+\/[^/]+)\/(\d+)$/.exec(path);
    if (logPath && method === 'GET') {
      const job = repoOf(logPath[1])?.runs.flatMap((r) => r.jobs).find((j) => j.id === Number(logPath[2]));
      return { body: job?.log ?? '' };
    }
    const page = (all) => {
      const perPage = Number(query.get('per_page') ?? 30);
      const n = Number(query.get('page') ?? 1);
      return all.slice((n - 1) * perPage, n * perPage);
    };
    // Issue search: « is:open … user:OWNER » (or org:OWNER), open issues and pull requests of every repository of the owner.
    if (method === 'GET' && path === '/search/issues') {
      const q = query.get('q') ?? '';
      fake.searches.push(q);
      // Like GitHub since 2025: one kind per query.
      if (!/\bis:(issue|pr|pull-request)\b/.test(q)) {
        return { status: 422, body: { message: 'Validation Failed', errors: [{ message: "Query must include 'is:issue' or 'is:pull-request'" }] } };
      }
      const owner = /(?:user|org):(\S+)/.exec(q)?.[1]?.toLowerCase();
      const onlyPulls = /\bis:(pr|pull-request)\b/.test(q);
      const onlyIssues = /\bis:issue\b/.test(q);
      const author = /\bauthor:(\S+)/.exec(q)?.[1];
      const byAuthor = (user) => !author || user?.login === author.replace(/^app\/(.+)$/, '$1[bot]');
      const anyState = !/\bis:open\b/.test(q);
      const since = /\bcreated:>=(\S+)/.exec(q)?.[1];
      const recent = (at) => !since || String(at ?? now()) >= since;
      const items = [];
      for (const repo of repos.values()) {
        if (owner && repo.owner.login.toLowerCase() !== owner) continue;
        const repository_url = `https://api.github.com/repos/${repo.full_name}`;
        for (const i of onlyPulls ? [] : repo.issues) {
          if ((!anyState && (i.state ?? 'open') !== 'open') || !byAuthor(i.user ?? { login }) || !recent(i.created_at)) continue;
          items.push({ number: i.number, title: i.title, state: 'open', comments: i.comments ?? 0, labels: i.labels ?? [], user: i.user ?? { login, type: 'User' },
            author_association: i.author_association ?? 'OWNER', created_at: i.created_at ?? now(), updated_at: i.updated_at ?? now(), html_url: i.html_url, repository_url });
        }
        for (const p of onlyIssues ? [] : repo.pulls) {
          if ((!anyState && p.state !== 'open') || !byAuthor(p.user) || !recent(p.created_at)) continue;
          items.push({ number: p.number, title: p.title, state: 'open', draft: p.draft, comments: 0, labels: [], user: p.user, author_association: 'NONE',
            created_at: p.created_at, updated_at: p.created_at, html_url: p.html_url ?? `${repo.html_url}/pull/${p.number}`, pull_request: { html_url: p.html_url }, repository_url });
        }
      }
      return { body: { total_count: items.length, incomplete_results: false, items: page(items) } };
    }
    if (method === 'GET' && path === '/user/repos' && /collaborator/.test(query.get('affiliation') ?? '')) {
      const all = [...fake.shared.entries()].map(([full, permissions]) => ({ ...repoOf(full), permissions })).filter((r) => r.full_name);
      return { body: page(all) };
    }
    if (method === 'GET' && path === '/user/repository_invitations') {
      return {
        body: page(
          fake.invitations.map((inv) => ({
            id: inv.id,
            repository: repoOf(inv.full),
            inviter: { login: inv.inviter },
            permissions: inv.permissions,
            created_at: now(),
            expired: false,
            html_url: `${repoOf(inv.full).html_url}/invitations`,
          })),
        ),
      };
    }
    let inv = /^\/user\/repository_invitations\/(\d+)$/.exec(path);
    if (inv && method === 'PATCH') {
      const found = fake.invitations.find((i) => i.id === Number(inv[1]));
      const failure = fake.inviteFailures.shift();
      if (failure) {
        if (failure.accept && found) {
          fake.invitations = fake.invitations.filter((i) => i !== found);
          fake.shared.set(found.full.toLowerCase(), { push: true, admin: false });
        }
        return { status: failure.status, headers: failure.headers, body: { message: failure.message ?? 'Server Error' } };
      }
      if (!found) return { status: 404, body: { message: 'Not Found' } };
      fake.invitations = fake.invitations.filter((i) => i !== found);
      fake.shared.set(found.full.toLowerCase(), { push: true, admin: false });
      return { status: 204, body: '' };
    }
    let list = /^\/(users|orgs)\/([^/]+)\/repos$/.exec(path);
    if (list && method === 'GET') {
      const owner = list[2].toLowerCase();
      return { body: page([...repos.values()].filter((r) => r.owner.login.toLowerCase() === owner)) };
    }
    let m = /^\/users\/([^/]+)$/.exec(path);
    if (m && method === 'GET') return { body: { login: m[1], type: m[1] === login ? 'User' : ownerType } };

    if ((m = /^\/(user|orgs\/[^/]+)\/repos$/.exec(path)) && method === 'POST') {
      const owner = m[1] === 'user' ? login : m[1].split('/')[1];
      const full = `${owner}/${body.name}`;
      if (repos.has(full.toLowerCase())) return { status: 422, body: { message: 'name already exists' } };
      const repo = addRepo(full, body.auto_init ? { 'README.md': `# ${body.name}\n` } : {});
      repo.createdDelay = fake.branchDelay;
      return { status: 201, body: repo };
    }

    m = /^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/.exec(path);
    if (!m) return undefined;
    const full = `${m[1]}/${m[2]}`;
    const rest = m[3] ?? '';
    const repo = repos.get(full.toLowerCase());

    if (rest === '/generate' && method === 'POST') {
      if (!repo?.is_template) return { status: 422, body: { message: 'not a template' } };
      const target = `${body.owner}/${body.name}`;
      if (repos.has(target.toLowerCase())) return { status: 422, body: { message: 'name already exists' } };
      const created = addRepo(target, { ...filesOf(repo) }, { branch: repo.default_branch });
      created.createdDelay = fake.branchDelay;
      created.description = body.description;
      return { status: 201, body: created };
    }
    if (!repo) return { status: 404, body: { message: 'Not Found' } };

    if (rest === '' && method === 'GET') return { body: repo };
    if (rest === '' && method === 'PATCH') {
      Object.assign(repo.settings, body);
      return { body: repo };
    }

    if ((m = /^\/contents\/(.+)$/.exec(rest)) && method === 'PUT') {
      const path = decodeURIComponent(m[1]);
      const branch = body.branch ?? repo.default_branch;
      const current = filesOf(repo, branch)?.[path];
      if (current !== undefined && body.sha !== sha(current)) return { status: 409, body: { message: 'sha does not match' } };
      fake.commitTo(full, branch, { [path]: Buffer.from(body.content, 'base64').toString('utf8') }, body.message);
      return { body: { content: { path } } };
    }
    if ((m = /^\/contents\/(.+)$/.exec(rest)) && method === 'GET') {
      const files = filesOf(repo, query.get('ref') ?? repo.default_branch);
      const wanted = decodeURIComponent(m[1]);
      const file = files?.[wanted];
      if (file === undefined) {
        // A directory: its direct children.
        const children = Object.keys(files ?? {})
          .filter((p) => p.startsWith(`${wanted}/`))
          .map((p) => p.slice(wanted.length + 1).split('/')[0]);
        if (!children.length) return { status: 404, body: { message: 'Not Found' } };
        return {
          body: [...new Set(children)].map((name) => ({
            name,
            path: `${wanted}/${name}`,
            type: `${wanted}/${name}` in files ? 'file' : 'dir',
          })),
        };
      }
      return { body: { encoding: 'base64', content: Buffer.from(file).toString('base64'), sha: sha(file) } };
    }

    // --- Git Data
    if ((m = /^\/git\/ref\/heads\/(.+)$/.exec(rest)) && method === 'GET') {
      if (repo.createdDelay > 0) {
        repo.createdDelay -= 1;
        return { status: 404, body: { message: 'Not Found' } };
      }
      const head = repo.refs[decodeURIComponent(m[1])];
      return head ? { body: { object: { sha: head } } } : { status: 404, body: { message: 'Not Found' } };
    }
    if ((m = /^\/git\/commits\/([0-9a-f]+)$/.exec(rest)) && method === 'GET') {
      const commit = commits.get(m[1]);
      return commit ? { body: { sha: m[1], tree: { sha: commit.tree } } } : { status: 404, body: {} };
    }
    if ((m = /^\/git\/trees\/(.+)$/.exec(rest)) && method === 'GET') {
      const files = filesOf(repo, m[1]);
      return {
        body: {
          truncated: false,
          tree: Object.entries(files).map(([p, content]) => {
            const s = sha(content);
            blobs.set(s, Buffer.from(content).toString('base64'));
            return { path: p, mode: '100644', type: 'blob', sha: s };
          }),
        },
      };
    }
    if ((m = /^\/git\/blobs\/([0-9a-f]+)$/.exec(rest)) && method === 'GET') {
      return { body: { content: blobs.get(m[1]), encoding: 'base64' } };
    }
    if (rest === '/git/refs' && method === 'POST') {
      if (!/^refs\/.+\/.+/.test(body.ref ?? '')) return { status: 422, body: { message: 'Reference name is invalid' } };
      repo.refs[body.ref.replace(/^refs\/heads\//, '')] = body.sha;
      repo.pushedAt = new Date().toISOString();
      return { status: 201, body: { ref: body.ref } };
    }
    if (/^\/actions\/runs\/\d+\/rerun$/.test(rest) && method === 'POST') {
      return { status: 404, body: { message: 'Not Found' } };
    }
    if (rest === '/git/blobs' && method === 'POST') {
      const s = sha(body.content);
      blobs.set(s, body.content);
      return { status: 201, body: { sha: s } };
    }
    if (rest === '/git/trees' && method === 'POST') {
      const base = body.base_tree ? trees.get(body.base_tree) : {};
      const files = { ...base };
      for (const entry of body.tree) {
        files[entry.path] =
          entry.content ?? Buffer.from(blobs.get(entry.sha) ?? '', 'base64').toString('utf8');
      }
      const s = sha(JSON.stringify(files));
      trees.set(s, files);
      return { status: 201, body: { sha: s } };
    }
    if (rest === '/git/commits' && method === 'POST') {
      const s = sha(`${body.tree}:${body.message}:${Math.random()}`);
      commits.set(s, { tree: body.tree, parents: body.parents, message: body.message });
      return { status: 201, body: { sha: s } };
    }
    if ((m = /^\/git\/refs\/heads\/(.+)$/.exec(rest)) && method === 'DELETE') {
      const name = decodeURIComponent(m[1]);
      if (!(name in repo.refs)) return { status: 422, body: { message: 'Reference does not exist' } };
      delete repo.refs[name];
      repo.pushedAt = new Date().toISOString();
      delete repo.branchInfo[name];
      return { status: 204, body: '' };
    }
    if ((m = /^\/git\/refs\/heads\/(.+)$/.exec(rest)) && method === 'PATCH') {
      repo.refs[decodeURIComponent(m[1])] = body.sha;
      repo.pushedAt = new Date().toISOString();
      return { body: { object: { sha: body.sha } } };
    }

    // --- settings
    if (['/vulnerability-alerts', '/automated-security-fixes', '/private-vulnerability-reporting'].includes(rest) && method === 'PUT') {
      repo.security[rest.slice(1)] = true;
      return { status: 204, body: '' };
    }
    // Reads of the settings (reference repository). `repo.readable` = what the token may see.
    if (rest === '/vulnerability-alerts' && method === 'GET') {
      if (!repo.readable) return { status: 403, body: { message: 'Must have admin rights to Repository.' } };
      return repo.security['vulnerability-alerts'] ? { status: 204, body: '' } : { status: 404, body: { message: 'Not Found' } };
    }
    if (['/automated-security-fixes', '/private-vulnerability-reporting'].includes(rest) && method === 'GET') {
      if (!repo.readable) return { status: 403, body: { message: 'Must have admin rights to Repository.' } };
      return { body: { enabled: Boolean(repo.security[rest.slice(1)]) } };
    }
    if (rest === '/actions/permissions/workflow' && method === 'GET') {
      // `readable`: another account's repository (the reference); ours are always readable.
      if (!repo.readable && !repo.workflowPermissions) return { status: 403, body: { message: 'Resource not accessible by personal access token' } };
      return { body: repo.workflowPermissions ?? { default_workflow_permissions: 'read', can_approve_pull_request_reviews: false } };
    }
    if (rest === '/labels' && method === 'GET') return { body: [...repo.labels.values()] };
    if (rest === '/actions/permissions/workflow' && method === 'PUT') {
      repo.workflowPermissions = body;
      return { status: 204, body: '' };
    }
    if (rest === '/topics' && method === 'GET') return { body: { names: repo.topics } };
    if (rest === '/topics' && method === 'PUT') {
      if (body.names.some((n) => !/^[a-z0-9][a-z0-9-]{0,49}$/.test(n))) {
        return { status: 422, body: { message: 'Invalid topic names' } };
      }
      repo.topics = body.names;
      return { body: { names: repo.topics } };
    }
    if (rest === '/subscription' && method === 'PUT') {
      repo.subscribed = body.subscribed;
      repo.ignored = body.ignored;
      return { body: { subscribed: body.subscribed, ignored: body.ignored } };
    }
    if (rest === '/subscription' && method === 'DELETE') {
      repo.subscribed = false;
      repo.ignored = false;
      return { status: 204, body: '' };
    }
    if ((m = /^\/collaborators\/([^/]+)$/.exec(rest)) && method === 'PUT') {
      const who = decodeURIComponent(m[1]);
      if (who === 'ghost-account') return { status: 404, body: { message: 'Not Found' } };
      repo.collaborators ??= {};
      if (repo.collaborators[who]) return { status: 204, body: '' };
      repo.collaborators[who] = body.permission;
      return { status: 201, body: { id: ++ids, invitee: { login: who }, permissions: body.permission } };
    }
    if (rest === '/labels' && method === 'POST') {
      if (repo.labels.has(body.name)) {
        return { status: 422, body: { message: 'Validation Failed', errors: [{ code: 'already_exists' }] } };
      }
      repo.labels.set(body.name, body);
      return { status: 201, body };
    }
    if ((m = /^\/labels\/(.+)$/.exec(rest)) && method === 'PATCH') {
      const name = decodeURIComponent(m[1]);
      repo.labels.set(name, { name, ...body });
      return { body: repo.labels.get(name) };
    }

    // --- secrets
    if (rest === '/actions/secrets/public-key' && method === 'GET') {
      return { body: { key_id: 'key-1', key: sodium.to_base64(keyPair.publicKey, sodium.base64_variants.ORIGINAL) } };
    }
    if ((m = /^\/actions\/secrets\/([A-Z_]+)$/.exec(rest)) && method === 'PUT') {
      repo.secrets[m[1]] = body;
      return { status: 201, body: '' };
    }

    // --- live development
    if ((m = /^\/issues\/(\d+)\/comments$/.exec(rest))) {
      if (method === 'GET') {
        // Oldest first, by pages, like GitHub.
        const perPage = Number(query.get('per_page') ?? 30);
        const page = Number(query.get('page') ?? 1);
        return { body: repo.comments.slice((page - 1) * perPage, page * perPage) };
      }
      if (method === 'POST') {
        const c = fake.comment(full, body.body, { bot: false });
        c.on = Number(m[1]); // the issue or pull request commented
        return { status: 201, body: c };
      }
    }
    if ((m = /^\/actions\/workflows\/([\w.-]+)\/runs$/.exec(rest)) && method === 'GET') {
      const runs = repo.runs.filter((r) => r.path === `.github/workflows/${m[1]}`);
      return { body: { total_count: runs.length, workflow_runs: runs.map(({ jobs, ...r }) => r) } };
    }
    if ((m = /^\/actions\/workflows\/([\w.-]+)\/dispatches$/.exec(rest)) && method === 'POST') {
      if (!['ci.yml', 'store-check.yml', 'release.yml'].includes(m[1])) return { status: 404, body: { message: 'Not Found' } };
      repo.dispatches.push({ workflow: m[1], ...body });
      fake.onDispatch(full, m[1], body);
      return { status: 204, body: '' };
    }
    if (rest === '/actions/runs' && method === 'GET') {
      const runs = repo.runs.filter((r) => !query.get('head_sha') || r.head_sha === query.get('head_sha'));
      return { body: { workflow_runs: runs.map(({ jobs, ...r }) => r) } };
    }
    if ((m = /^\/actions\/runs\/(\d+)$/.exec(rest)) && method === 'GET') {
      const run = repo.runs.find((r) => r.id === Number(m[1]));
      if (!run) return { status: 404, body: {} };
      const { jobs, ...view } = run;
      return { body: view };
    }
    if ((m = /^\/actions\/runs\/(\d+)\/rerun-failed-jobs$/.exec(rest)) && method === 'POST') {
      const run = repo.runs.find((r) => r.id === Number(m[1]));
      run.conclusion = 'success';
      for (const job of run.jobs) {
        job.conclusion = 'success';
        for (const st of job.steps) st.conclusion = 'success';
      }
      fake.reruns = (fake.reruns ?? 0) + 1;
      return { status: 201, body: '' };
    }
    if (rest === '/commits' && method === 'GET') {
      const head = repo.refs[query.get('sha') ?? repo.default_branch];
      return { body: head ? [{ sha: head, commit: { message: commits.get(head)?.message ?? 'Initial commit' } }] : [] };
    }
    if ((m = /^\/actions\/runs\/(\d+)\/jobs$/.exec(rest)) && method === 'GET') {
      const run = repo.runs.find((r) => r.id === Number(m[1]));
      return run ? { body: { jobs: run.jobs.map(({ log, ...j }) => j) } } : { status: 404, body: {} };
    }
    if ((m = /^\/actions\/jobs\/(\d+)\/logs$/.exec(rest)) && method === 'GET') {
      // Like GitHub: a redirect to the log file.
      return { status: 302, headers: { location: `/_logs/${full}/${m[1]}` }, body: '' };
    }
    if (rest === '/pulls' && method === 'GET') {
      const state = query.get('state') ?? 'open';
      const head = query.get('head'); // « owner:branch »
      return { body: [...repo.pulls].reverse().filter((p) => (state === 'all' || p.state === state) && (!head || head.split(':').slice(1).join(':') === p.head.ref)) };
    }
    if (rest === '/pulls' && method === 'POST') {
      if (repo.pulls.some((p) => p.head.ref === body.head && p.state === 'open')) {
        return { status: 422, body: { message: 'A pull request already exists' } };
      }
      const number = repo.issues.length + repo.pulls.length + 1;
      const pr = {
        number,
        title: body.title,
        body: body.body,
        state: 'open',
        draft: false,
        merged_at: null,
        created_at: now(),
        head: { ref: body.head, sha: repo.refs[body.head], repo: { full_name: repo.full_name } },
        user: { login: who },
        base: { ref: body.base },
        html_url: `${repo.html_url}/pull/${number}`,
      };
      repo.pulls.push(pr);
      return { status: 201, body: pr };
    }
    // One commit, by tag (v1.1.0).
    if ((m = /^\/commits\/([^/]+)$/.exec(rest)) && method === 'GET' && repo.tags?.[decodeURIComponent(m[1])]) {
      const tagged = repo.tags[decodeURIComponent(m[1])];
      return { body: { sha: tagged, commit: { message: commits.get(tagged)?.message ?? '' } } };
    }
    if ((m = /^\/commits\/([^/]+)\/check-runs$/.exec(rest)) && method === 'GET') {
      return { body: { check_runs: repo.checkRuns?.[m[1]] ?? [] } };
    }
    if ((m = /^\/pulls\/(\d+)$/.exec(rest)) && method === 'GET') {
      const pr = repo.pulls.find((p) => p.number === Number(m[1]));
      if (!pr) return { status: 404, body: { message: 'Not Found' } };
      // `mergeable: null` on a pull request: not computed yet.
      const mergeable = pr.mergeable === undefined ? !pr.conflict : pr.mergeable;
      return { body: { ...pr, mergeable, mergeable_state: mergeable === null ? 'unknown' : mergeable ? 'clean' : 'dirty' } };
    }
    if ((m = /^\/pulls\/(\d+)\/merge$/.exec(rest)) && method === 'PUT') {
      const pr = repo.pulls.find((p) => p.number === Number(m[1]));
      if (!pr || pr.state !== 'open') return { status: 405, body: { message: 'Pull Request is not mergeable' } };
      if (body.sha && body.sha !== pr.head.sha) return { status: 409, body: { message: 'Head branch was modified. Review and try the merge again.' } };
      if (pr.conflict) {
        pr.mergeable = false; // computed again
        return { status: 405, body: { message: 'Pull Request is not mergeable' } };
      }
      pr.state = 'closed';
      pr.merged_at = now();
      fake.commitTo(full, pr.base?.ref ?? repo.default_branch, pr.files ?? { [`merged-${pr.number}.txt`]: 'x\n' }, body.commit_title ?? pr.title);
      return { body: { merged: true, sha: repo.refs[repo.default_branch] } };
    }
    if (rest === '/branches' && method === 'GET') return { body: Object.keys(repo.refs).map((name) => ({ name })) };
    if ((m = /^\/compare\/([^.]+)\.\.\.(.+)$/.exec(rest)) && method === 'GET') {
      const name = decodeURIComponent(m[2]);
      const info = repo.branchInfo[name] ?? (repo.refs[name] ? { commits: [], files: [] } : null); // just created: nothing more
      if (!info) return { status: 404, body: { message: 'Not Found' } };
      return {
        body: {
          ahead_by: info.commits.length,
          commits: info.commits.map((c) => ({
            sha: c.sha,
            html_url: `${repo.html_url}/commit/${c.sha}`,
            commit: { message: c.message, author: { name: 'Claude', date: c.date } },
          })),
          files: info.files,
        },
      };
    }

    // --- issues
    if (rest === '/issues' && method === 'POST') {
      if (!body.title) return { status: 422, body: { message: 'Validation Failed' } };
      issueCounter += 1;
      const issue = { number: issueCounter, html_url: `${repo.html_url}/issues/${issueCounter}`, ...body };
      repo.issues.push(issue);
      return { status: 201, body: issue };
    }
    if (rest === '/issues' && method === 'GET') {
      // Issues and pull requests, newest first (the REST "issues" list includes PRs).
      const all = [
        ...repo.issues.map((i) => ({ ...i, node_id: i.node_id ?? `I_${full}_${i.number}` })),
        ...repo.pulls.map((p) => ({ number: p.number, title: p.title, node_id: `PR_${full}_${p.number}`, pull_request: {} })),
      ];
      return { body: all.sort((a, b) => b.number - a.number) };
    }
    if (rest === '/releases/latest' && method === 'GET') {
      return repo.latestRelease ? { body: repo.latestRelease } : { status: 404, body: { message: 'Not Found' } };
    }
    if ((m = /^\/issues\/(\d+)$/.exec(rest)) && method === 'GET') {
      const issue = repo.issues.find((i) => i.number === Number(m[1]));
      return issue ? { body: issue } : { status: 404, body: { message: 'Not Found' } };
    }
    return undefined;
  }

  return Object.assign(fake, server);
}

/** Opens a secret sealed by the app with the fake repository key. */
export function openSecret(fake, encrypted) {
  return sodium.to_string(
    sodium.crypto_box_seal_open(
      sodium.from_base64(encrypted, sodium.base64_variants.ORIGINAL),
      fake.keyPair.publicKey,
      fake.keyPair.privateKey,
    ),
  );
}
