// Teal Companion: click the toolbar button (or Alt+Shift+T) on a job page.
// It reads the job, opens Teal's job tracker in a new tab and fills the
// Add Job form. It never clicks Save: you review and save it yourself.

const TEAL_URL = 'https://app.tealhq.com/job-tracker';

chrome.action.onClicked.addListener(async (tab) => {
  try {
    badge('…', '#888');
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractJob,
    });
    if (!result) throw new Error('Could not read this page.');
    const job = await enrichFromEmbed(mergePhenom(result, await readPhenom(tab.id)));

    const teal = await chrome.tabs.create({ url: TEAL_URL, index: tab.index + 1 });
    await waitForLoad(teal.id);
    const [{ result: msg }] = await chrome.scripting.executeScript({
      target: { tabId: teal.id },
      func: fillTeal,
      args: [job],
    });
    badge(msg === 'ok' ? '✓' : '!', msg === 'ok' ? '#1a7f5a' : '#c0392b');
  } catch (e) {
    console.error(e);
    badge('!', '#c0392b');
    chrome.action.setTitle({ title: 'Teal Companion: ' + (e.message || e) });
  }
  setTimeout(() => badge(''), 4000);
});

function badge(text, color) {
  chrome.action.setBadgeText({ text });
  if (color) chrome.action.setBadgeBackgroundColor({ color });
}

function waitForLoad(tabId) {
  return new Promise((resolve) => {
    const done = (id, info) => {
      if (id === tabId && info.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(done);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(done);
  });
}

// Phenom career sites (e.g. jobs.bell.ca, careers.thalesgroup.com) keep the job
// in the page's own data (phApp.ddo), which only the page's main world can see.
async function readPhenom(tabId) {
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: () => {
        const j = window.phApp?.ddo?.jobDetail?.data?.job;
        if (!j || !j.title) return null;
        const locs = [].concat(j.multi_location || []).map((l) => l?.cityStateCountry || l?.location).filter(Boolean);
        return {
          title: j.title || '',
          company: j.companyName || j.brand || '',
          location: (locs.length ? [...new Set(locs)].join(' / ') : j.cityStateCountry || j.location || '') +
            (/remote/i.test(j.workplaceType || j.remote || '') ? ' (Remote)' : ''),
          html: j.description || '',
        };
      },
    });
    return result || null;
  } catch (e) {
    return null;
  }
}

function mergePhenom(job, ph) {
  if (!ph) return job;
  return {
    ...job,
    title: ph.title || job.title,
    company: ph.company || job.company,
    location: ph.location || job.location,
    html: job.selected ? job.html : ph.html || job.html,
    ats: 'Phenom',
  };
}

// Greenhouse and Ashby forms embedded in a company site live in a frame the
// page can't read, so fetch the job from their public job-board APIs instead.
// Gem job boards are read the same way.
async function enrichFromEmbed(job) {
  const e = job.embed;
  if (!e) return job;
  try {
    if (e.type === 'greenhouse') {
      const r = await fetch(`https://boards-api.greenhouse.io/v1/boards/${e.board}/jobs/${e.id}`);
      if (r.ok) {
        const d = await r.json();
        return {
          ...job,
          title: d.title || job.title,
          location: d.location?.name || job.location,
          html: d.content || job.html,
          htmlEscaped: !!d.content,
          url: e.url,
        };
      }
    }
    if (e.type === 'gem') {
      const r = await fetch(`https://api.gem.com/job_board/v0/${e.board}/job_posts/${e.id}`);
      if (r.ok) {
        const d = await r.json();
        const offices = (d.offices || []).map((o) => o.name).filter(Boolean);
        const loc = offices.join('; ') || d.location?.name || '';
        return {
          ...job,
          title: d.title || job.title,
          location: loc ? (d.location_type === 'remote' ? `${loc} (Remote)` : loc) : (d.location_type === 'remote' ? 'Remote' : job.location),
          html: d.content || job.html,
          url: d.absolute_url || e.url,
        };
      }
    }
    if (e.type === 'ashby') {
      const r = await fetch(`https://api.ashbyhq.com/posting-api/job-board/${e.board}`);
      if (r.ok) {
        const d = await r.json();
        const j = (d.jobs || []).find((x) => x.id === e.id || (x.jobUrl || '').includes(e.id));
        if (j) {
          return {
            ...job,
            title: j.title || job.title,
            location: j.isRemote && !j.location ? 'Remote' : j.location || job.location,
            html: j.descriptionHtml || job.html,
            url: j.jobUrl || e.url,
          };
        }
      }
    }
  } catch (err) {
    console.warn('Embed lookup failed', err);
  }
  return { ...job, url: e.url };
}

// ---------------------------------------------------------------------------
// Runs inside the job page. Must be self-contained (no outside references).
function extractJob() {
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const meta = (k) =>
    document.querySelector(`meta[property="${k}"],meta[name="${k}"]`)?.content?.trim() || '';
  const out = { title: '', company: '', location: '', html: '', url: '', ats: '' };

  // 1. Which ATS is this, and is the real job in an embedded frame?
  const html = document.documentElement.innerHTML;
  const frames = [...document.querySelectorAll('iframe')].map((f) => f.src);
  const gh = frames.find((s) => /greenhouse\.io/.test(s));
  const ash = frames.find((s) => /ashbyhq\.com/.test(s));
  if (gh) {
    const u = new URL(gh), p = u.searchParams;
    const board = p.get('for'), id = p.get('token');
    if (board && id) out.embed = { type: 'greenhouse', board, id,
      url: `${u.origin}${u.pathname}?for=${board}&token=${id}` };
    out.ats = 'Greenhouse';
  } else if (ash) {
    const u = new URL(ash);
    const [board, id] = u.pathname.split('/').filter(Boolean);
    if (board && id) out.embed = { type: 'ashby', board, id, url: `${u.origin}/${board}/${id}` };
    out.ats = 'Ashby';
  }
  const host = location.hostname;
  if (!out.ats) {
    out.ats =
      /greenhouse\.io/.test(host) ? 'Greenhouse' :
      /ashbyhq\.com/.test(host) ? 'Ashby' :
      /myworkday(jobs|site)\.com/.test(host) ? 'Workday' :
      /lever\.co/.test(host) ? 'Lever' :
      /clearcompany\.com/.test(host) ? 'ClearCompany' :
      /rmkcdn|successfactors|jobs2web/i.test(html) ? 'SuccessFactors' :
      /icims\.com/.test(host) ? 'iCIMS' :
      /smartrecruiters\.com/.test(host) ? 'SmartRecruiters' :
      /taleo\.net/.test(host) ? 'Taleo' :
      /(^|\.)gem\.com$/.test(host) ? 'Gem' :
      /(^|\.)ultipro\.(com|ca)$|(^|\.)ukg\.net$/.test(host) ? 'UKG Pro' :
      /phenompeople|cdn\.phenom/i.test(html) ? 'Phenom' : '';
  }

  // Quarksup job boards (candidate.quarksup.net/<company>/.../postings/<id>): an Angular
  // app with no structured data and a generic "Candidate" page title, so read its own markup.
  if (/(^|\.)quarksup\.net$/.test(host)) {
    const head = document.querySelector('.job-listing-content-title.visible') || document.querySelector('.job-listing-content-title');
    if (head) {
      out.title = clean(head.querySelector('.job-title')?.innerText) || out.title;
      out.company = clean(head.querySelector('.name')?.innerText) || out.company;
      const tags = [...head.querySelectorAll('.qup-tag-label')].map((e) => clean(e.innerText)).filter(Boolean);
      const loc = tags.filter((t) => !/contract|contrat|permanent|temporary|intern|stage|alternance|apprenti|freelance|full[- ]?time|part[- ]?time|\bCDI\b|\bCDD\b|remuneration|salary/i.test(t));
      if (loc.length) out.location = loc.join(' / ');
    }
    // "About" (the company) and "Description" (the role) sections: keep the description.
    const label = [...document.querySelectorAll('body *')].find((e) => e.children.length === 0 && /^(description|description du poste|job description)$/i.test(e.textContent.trim()) && e.offsetParent);
    const sec = label?.parentElement?.parentElement;
    if (sec) { const c = sec.cloneNode(true); c.firstElementChild?.remove(); if (clean(c.innerText).length > 80) out.html = c.innerHTML; }
    out.ats = 'Quarksup';
  }

  // Gem job boards (jobs.gem.com/<company>/<post id>): the host is Gem's, not the
  // employer's, so take the company from the board name in the address, using the
  // spelling the page itself uses (e.g. "jetzero" -> "JetZero"). The rest comes
  // from Gem's public job-board API.
  if (/(^|\.)gem\.com$/.test(host)) {
    const [board, id] = location.pathname.split('/').filter(Boolean);
    if (board) {
      const words = board.split(/[-_]+/);
      const re = new RegExp(`\\b${words.map((w) => w.replace(/[^a-z0-9]/gi, '')).join('[\\s-]?')}\\b`, 'gi');
      const seen = {};
      for (const m of document.body.innerText.matchAll(re)) seen[m[0]] = (seen[m[0]] || 0) + 1;
      const best = Object.entries(seen).sort((a, b) => b[1] - a[1])[0];
      out.company = best ? best[0] : words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
      if (id) out.embed = { type: 'gem', board, id, url: location.href };
    }
  }

  // Taleo career sections have no structured data, and their first heading is
  // "Main menu", so read Taleo's own fields instead.
  const taleoTitle = document.querySelector('[id$="reqTitleLinkAction.row1"]');
  if (taleoTitle) {
    const num = clean(document.querySelector('[id$="reqContestNumberValue.row1"]')?.innerText);
    out.title = clean(taleoTitle.innerText) + (num ? ` - (${num})` : '');

    // Company: Taleo shows none, so take the name from the site's logo, link or
    // subdomain (e.g. "Humber"), then prefer the fuller form the page uses most,
    // like "Humber Polytechnic" (ignoring street names such as "Humber College Blvd.").
    const text = document.body.innerText;
    const sub = host.split('.')[0];
    const hint = [...document.querySelectorAll('header img[alt], img[alt*="logo" i], a[title*="home" i], a img[alt]')]
      .map((e) => clean(e.alt || e.title).replace(/\s*(logo|homepage|home page|home)\s*$/i, ''))
      .find((s) => s && s.length < 60);
    const word = (hint || '').split(' ')[0];
    const name = new RegExp(`^${sub}$`, 'i').test(word) ? word : sub;
    // Match the name in any case ("HUMBER" in a menu, "Humber" in the text)
    const namePat = name.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')
      .replace(/[a-z]/gi, (c) => `[${c.toUpperCase()}${c.toLowerCase()}]`);
    const counts = {};
    const re = new RegExp(`\\b${namePat}\\s+(Polytechnic|College|University|Institute|Hospital|Health(?:\\s+Sciences)?|Group|Inc\\.?|Corporation|Ltd\\.?|Bank|School|Board|Council|Foundation|Network)\\b(?!\\s+(Blvd|Boulevard|Road|Rd|Street|St|Avenue|Ave|Drive|Dr|Way|Campus)\\b)`, 'g');
    const nice = word && new RegExp(`^${sub}$`, 'i').test(word) && word !== word.toUpperCase()
      ? word : name.charAt(0).toUpperCase() + name.slice(1).toLowerCase();
    for (const m of text.matchAll(re)) {
      const k = clean(nice + ' ' + m[1]);
      counts[k] = (counts[k] || 0) + 1;
    }
    const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    out.company = best ? best[0] : (hint || nice);

    // Location: the "Location" / "Work Locations" row, city part only
    const lab = [...document.querySelectorAll('.contentlinepanel span, .contentlinepanel div')]
      .find((e) => /^(primary |work |job )?locations?:?$/i.test(clean(e.textContent)));
    if (lab) {
      const lines = lab.closest('.contentlinepanel').innerText.replace(lab.innerText, '')
        .replace(/^\s*:/, '').split('\n').map(clean).filter(Boolean);
      let loc = lines.length > 1 ? lines.slice(1).join(', ') : (lines[0] || '');
      const pc = loc.match(/\b([A-Z])\d[A-Z] ?\d[A-Z]\d\b/);
      if (pc) {
        const prov = { A: 'NL', B: 'NS', C: 'PE', E: 'NB', G: 'QC', H: 'QC', J: 'QC', K: 'ON', L: 'ON', M: 'ON', N: 'ON', P: 'ON',
          R: 'MB', S: 'SK', T: 'AB', V: 'BC', X: 'NT', Y: 'YT' }[pc[1]];
        loc = clean(loc.replace(pc[0], '')).replace(/,$/, '') + (prov ? `, ${prov}, Canada` : '');
      }
      out.location = loc;
    }

    // Description: Taleo's text blocks (description, then qualifications)
    const blocks = [...document.querySelectorAll('.contentlinepanel span.text')]
      .filter((e) => (e.innerText || '').trim().length > 200);
    if (blocks.length) out.html = blocks.map((e) => e.innerHTML).join('<br><br>');
  }

  // 2. Structured data: JSON-LD JobPosting (Workday, Lever, Greenhouse, many others)
  const fromLoc = (l) => {
    const a = l?.address || l || {};
    return [a.addressLocality, a.addressRegion, a.addressCountry?.name || a.addressCountry]
      .filter((x) => typeof x === 'string' && x).join(', ');
  };
  const findPosting = (o) => {
    if (!o || typeof o !== 'object') return null;
    if (Array.isArray(o)) { for (const x of o) { const r = findPosting(x); if (r) return r; } return null; }
    const t = o['@type'];
    if (t === 'JobPosting' || (Array.isArray(t) && t.includes('JobPosting'))) return o;
    return findPosting(o['@graph']);
  };
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    let jp;
    try { jp = findPosting(JSON.parse(s.textContent)); } catch (e) { continue; }
    if (!jp) continue;
    out.title ||= clean(jp.title);
    out.company ||= clean(jp.hiringOrganization?.name || (typeof jp.hiringOrganization === 'string' ? jp.hiringOrganization : ''));
    const locs = [].concat(jp.jobLocation || []).map(fromLoc).filter(Boolean);
    out.location ||= locs.join(' / ') || (jp.jobLocationType === 'TELECOMMUTE' ? 'Remote' : '');
    if (jp.jobLocationType === 'TELECOMMUTE' && out.location && !/remote/i.test(out.location)) out.location += ' (Remote)';
    out.html ||= jp.description || '';
    out.url ||= jp.url || '';
    break;
  }

  // 3. Microdata (itemprop): SuccessFactors and other older career sites
  const ip = (k) => {
    const e = document.querySelector(`[itemprop="${k}"]`);
    return e ? clean(e.getAttribute('content') || e.innerText) : '';
  };
  out.title ||= ip('title');
  out.company ||= ip('hiringOrganization');
  out.location ||= [ip('addressLocality'), ip('addressRegion'), ip('addressCountry')].filter(Boolean).join(', ');
  if (!out.html) out.html = document.querySelector('[itemprop="description"]')?.innerHTML || '';

  // 4. Generic fallbacks
  const ogTitle = meta('og:title') || document.title;
  const parts = ogTitle.split(/\s+(?:at|@)\s+|\s+[|\u2013\u2014-]\s+/);
  out.title ||= clean(document.querySelector('h1')?.innerText) || clean(parts[0]);
  out.company ||= meta('og:site_name') || (parts.length > 1 ? clean(parts[1]) : '') ||
    host.replace(/^(www|jobs|careers?|apply|boards?|corporatecareers)\./, '').split('.')[0];
  // Careers-site names often carry a suffix ("AnswerNet Opportunities", "Acme Careers"); keep just the company.
  const bare = clean(out.company.replace(/\s+(?:careers?|career\s+(?:site|portal|center|centre)|jobs?|job\s+(?:board|openings|opportunities)|opportunities|openings|recruiting|employment|hiring)\s*$/i, ''));
  if (bare) out.company = bare;

  if (!out.location) {
    // A label like "Location" / "Job Location" followed by its value
    for (const el of document.querySelectorAll('dt,th,label,strong,b,span,div,p,h3,h4')) {
      if (el.children.length > 1) continue;
      if (!/^(job\s+)?locations?:?$/i.test(clean(el.innerText))) continue;
      const val = clean(el.nextElementSibling?.innerText || (el.parentElement?.innerText || '').replace(el.innerText || '', ''));
      if (val && val.length < 120) { out.location = val; break; }
    }
  }

  // Description: text you've highlighted wins, then the largest description-like block
  const sel = window.getSelection();
  if (sel && sel.toString().trim().length > 100) {
    const div = document.createElement('div');
    for (let i = 0; i < sel.rangeCount; i++) div.appendChild(sel.getRangeAt(i).cloneContents());
    out.html = div.innerHTML;
    out.selected = true;
  }
  if (!out.html) {
    const cands = [...document.querySelectorAll(
      '[class*="description" i],[id*="description" i],[class*="job-details" i],[class*="jobdetail" i],article,main'
    )].filter((e) => (e.innerText || '').trim().length > 300);
    cands.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length); // smallest block that still holds the text
    out.html = cands[0]?.innerHTML || '';
  }
  if (!out.html) out.html = clean(meta('og:description') || meta('description'));

  // URL: canonical link, minus tracking and /apply
  if (!out.url) {
    const canon = document.querySelector('link[rel="canonical"]')?.href;
    const u = new URL(canon && new URL(canon).pathname.length > 1 ? canon : location.href);
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|feedId$|source$|gh_src$|ref$)/i.test(k)) u.searchParams.delete(k);
    u.hash = '';
    u.pathname = u.pathname.replace(/\/apply(\/.*)?$/, '');
    out.url = u.toString();
  }
  return out;
}

// ---------------------------------------------------------------------------
// Runs inside Teal's job tracker. Must be self-contained. Never saves.
async function fillTeal(job) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (fn, ms = 20000) => {
    for (let t = 0; t < ms; t += 250) { const v = fn(); if (v) return v; await sleep(250); }
    return null;
  };
  const toast = (text, bad) => {
    const d = document.createElement('div');
    d.textContent = text;
    Object.assign(d.style, { position: 'fixed', top: '16px', left: '50%', transform: 'translateX(-50%)',
      zIndex: 2147483647, background: bad ? '#c0392b' : '#0f5c4a', color: '#fff', padding: '10px 16px',
      borderRadius: '8px', font: '14px system-ui, sans-serif', boxShadow: '0 4px 16px rgba(0,0,0,.25)' });
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 7000);
  };

  let form = document.querySelector('[role="dialog"] input[name="role"]');
  if (!form) {
    const btn = await waitFor(() =>
      [...document.querySelectorAll('button')].find((b) => /^\s*\+?\s*add job\s*$/i.test(b.innerText)));
    if (!btn) { toast('Teal Companion: couldn\'t find Add Job. Are you signed in to Teal?', true); return 'no-button'; }
    btn.click();
    form = await waitFor(() => document.querySelector('[role="dialog"] input[name="role"]'), 8000);
    if (!form) { toast('Teal Companion: the Add Job form didn\'t open.', true); return 'no-form'; }
  }
  const dlg = form.closest('[role="dialog"]');

  const setVal = (name, v) => {
    const el = dlg.querySelector(`input[name="${name}"]`);
    if (!el || !v) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  setVal('role', job.title);
  setVal('url', job.url);
  setVal('company_name', job.company);
  setVal('location', job.location);

  // Clean the description down to simple formatting before pasting it in.
  let raw = job.html || '';
  // Some sources store the description HTML-escaped ("&lt;div&gt;" instead of "<div>"): Greenhouse's API, and many
  // schema.org JobPosting blocks (e.g. applytojobs.ca). Decode it, up to twice for double-escaped text, so the tags
  // become formatting instead of showing up as literal text in Teal.
  const escaped = (s) => /&lt;\/?(p|div|br|ul|ol|li|strong|b|em|span|h[1-6])\b/i.test(s) && !/<\/?(p|div|br|ul|ol|li|strong|span)\b/i.test(s);
  for (let i = 0; i < 2 && (job.htmlEscaped && i === 0 || escaped(raw)); i++) {
    const ta = document.createElement('textarea'); ta.innerHTML = raw; raw = ta.value;
  }
  const doc = new DOMParser().parseFromString(raw, 'text/html');
  const KEEP = new Set(['P', 'BR', 'UL', 'OL', 'LI', 'STRONG', 'B', 'EM', 'I', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
  const walk = (node) => {
    for (const c of [...node.childNodes]) {
      if (c.nodeType === 8) { c.remove(); continue; }
      if (c.nodeType !== 1) continue;
      if (/^(SCRIPT|STYLE|NOSCRIPT|IFRAME|SVG|BUTTON|FORM|IMG|VIDEO|OBJECT)$/.test(c.tagName)) { c.remove(); continue; }
      walk(c);
      if (KEEP.has(c.tagName)) { for (const a of [...c.attributes]) c.removeAttribute(a.name); }
      else if (c.tagName === 'DIV') {
        const p = doc.createElement('p'); p.append(...c.childNodes); c.replaceWith(p);
      } else c.replaceWith(...c.childNodes);
    }
  };
  walk(doc.body);
  const cleanHtml = doc.body.innerHTML.trim();
  const text = doc.body.innerText || doc.body.textContent || '';

  const ed = dlg.querySelector('.ProseMirror,[contenteditable="true"]');
  if (ed && cleanHtml) {
    ed.focus();
    const dt = new DataTransfer();
    dt.setData('text/html', cleanHtml);
    dt.setData('text/plain', text);
    ed.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    await sleep(300);
    if (ed.innerText.trim().length < 20) document.execCommand('insertText', false, text);
  }

  dlg.querySelector('input[name="role"]').focus();
  toast(`Teal Companion: filled from ${job.ats || 'this page'}. Check the fields, then click Save Job.`);
  return 'ok';
}
