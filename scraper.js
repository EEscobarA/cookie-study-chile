/**
 * Cookie Banner Study - Chile
 * Adapted from: Nouwens et al. "A Cross-Country Analysis of GDPR Cookie Banners" CHI'25
 *
 * For each company URL, detects:
 *   - Presence of a cookie/consent banner
 *   - Which CMP is used (via TCF API + CSS selectors)
 *   - Accept / Reject / Settings / Save buttons
 *   - Visual prominence of accept vs reject
 *   - Purpose controls (checkboxes/toggles)
 *   - Pre-checked status of those controls
 *
 * Outputs: results/results.csv
 */

const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const fs = require('fs');
const path = require('path');
const { BANNER_WORDS, ACCEPT_WORDS, REJECT_WORDS, SETTINGS_WORDS, SAVE_WORDS, normalizeText, matchesCorpus } = require('./corpus.js');

puppeteer.use(StealthPlugin());

const companies = JSON.parse(fs.readFileSync(path.join(__dirname, 'companies.json'), 'utf8'));

// ─── Config ───────────────────────────────────────────────────────────────────
const CONCURRENCY     = 2;    // parallel tabs (gentle on your Mac)
const TIMEOUT_MS      = 60000; // 60s per site
const WAIT_AFTER_LOAD = 8000;  // ms to wait after DOMContentLoaded
const OUTPUT_FILE     = path.join(__dirname, 'results', 'results.csv');

// ─── Known CMP CSS selector fingerprints ──────────────────────────────────────
// Extend this list as you find more Chilean/Latin American CMPs
const CMP_SELECTORS = [
  { pattern: /cookieyes/i,       name: 'CookieYes' },
  { pattern: /cookiebot/i,       name: 'Cookiebot' },
  { pattern: /onetrust/i,        name: 'OneTrust' },
  { pattern: /usercentrics/i,    name: 'Usercentrics' },
  { pattern: /didomi/i,          name: 'Didomi' },
  { pattern: /quantcast/i,       name: 'Quantcast' },
  { pattern: /cookie-law-info/i, name: 'Cookie Law Info (WP)' },
  { pattern: /iubenda/i,         name: 'iubenda' },
  { pattern: /cookiefirst/i,     name: 'CookieFirst' },
  { pattern: /cookie-notice/i,   name: 'Cookie Notice (WP)' },
  { pattern: /borlabs-cookie/i,  name: 'Borlabs Cookie' },
  { pattern: /complianz/i,       name: 'Complianz' },
  { pattern: /cookieconsent/i,   name: 'Cookie Consent (generic)' },
  { pattern: /gdpr-cookie/i,     name: 'GDPR Cookie (generic)' },
  { pattern: /trustarc/i,        name: 'TrustArc' },
  { pattern: /evidon/i,          name: 'Evidon' },
  { pattern: /sourcepoint/i,     name: 'Sourcepoint' },
  { pattern: /inmobi/i,          name: 'InMobi' },
  { pattern: /crownpeak/i,       name: 'Crownpeak' },
  { pattern: /osano/i,           name: 'Osano' },
  { pattern: /ketch/i,           name: 'Ketch' },
  { pattern: /cookieinformation/i, name: 'CookieInformation' },
  { pattern: /axeptio/i,         name: 'Axeptio' },
  { pattern: /consentmanager/i,  name: 'Consentmanager.net' },
  { pattern: /privacytools/i,    name: 'PrivacyTools' },
  { pattern: /cookieassistant/i, name: 'Cookie Assistant' },
];

// ─── CSV helpers ──────────────────────────────────────────────────────────────
function csvEscape(val) {
  if (val === null || val === undefined) return '';
  const s = String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

const CSV_HEADERS = [
  'rank', 'company', 'url',
  'status',               // ok | unreachable | blocked | timeout | error
  'has_banner',           // true | false
  'banner_detection_note',
  'cmp_detected',         // true | false
  'cmp_name',
  'cmp_tcf_id',
  'has_accept',           // true | false
  'accept_text',
  'accept_prominence',    // numeric score
  'has_reject',           // true | false
  'reject_text',
  'reject_prominence',
  'visual_equal',         // true | false | n/a
  'has_settings',
  'settings_text',
  'has_save',
  'save_text',
  'has_purpose_controls', // checkboxes/toggles
  'purpose_controls_count',
  'pre_checked_count',
  'scraped_url',          // final URL after redirects
  'timestamp',
  'notes',
];

function writeCSVRow(row) {
  const line = CSV_HEADERS.map(h => csvEscape(row[h])).join(',');
  fs.appendFileSync(OUTPUT_FILE, line + '\n', 'utf8');
}

// ─── Visual prominence scoring ────────────────────────────────────────────────
// Returns a numeric score. Higher = more visually prominent.
// Based on the paper's methodology: saturation × 1.5, contrast × 1, border × 0.5, text decoration × 0.2
async function getProminenceScore(page, element) {
  if (!element) return 0;
  try {
    return await page.evaluate((el) => {
      const style = window.getComputedStyle(el);
      const parentStyle = el.parentElement ? window.getComputedStyle(el.parentElement) : null;

      function hexToRgb(color) {
        // handles rgb(), rgba(), hex
        const m = color.match(/\d+(\.\d+)?/g);
        if (!m) return [128, 128, 128];
        return [parseFloat(m[0]), parseFloat(m[1]), parseFloat(m[2])];
      }

      function luminance(r, g, b) {
        const toLinear = c => {
          c /= 255;
          return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
      }

      function contrast(color1, color2) {
        const [r1, g1, b1] = hexToRgb(color1);
        const [r2, g2, b2] = hexToRgb(color2);
        const L1 = luminance(r1, g1, b1);
        const L2 = luminance(r2, g2, b2);
        const lighter = Math.max(L1, L2);
        const darker  = Math.min(L1, L2);
        return (lighter + 0.05) / (darker + 0.05);
      }

      function saturation(color) {
        const [r, g, b] = hexToRgb(color);
        const max = Math.max(r, g, b) / 255;
        const min = Math.min(r, g, b) / 255;
        const l = (max + min) / 2;
        if (max === min) return 0;
        const d = max - min;
        return d / (1 - Math.abs(2 * l - 1));
      }

      const bgColor = style.backgroundColor || 'rgb(255,255,255)';
      const textColor = style.color || 'rgb(0,0,0)';
      const borderColor = style.borderColor || bgColor;
      const parentBg = parentStyle ? (parentStyle.backgroundColor || 'rgb(255,255,255)') : 'rgb(255,255,255)';
      const textDecoration = style.textDecoration || '';
      const borderWidth = parseFloat(style.borderWidth) || 0;

      let score = 0;
      // Saturation of background color (factor 1.5)
      score += saturation(bgColor) * 1.5;
      // Contrast between element and parent background (factor 1)
      try { score += Math.min(contrast(bgColor, parentBg) / 21, 1); } catch(e) {}
      // Border contrast (factor 0.5)
      if (borderWidth > 0) {
        try { score += (Math.min(contrast(borderColor, bgColor) / 21, 1)) * 0.5; } catch(e) {}
      }
      // Text contrast (factor 0.5)
      try { score += (Math.min(contrast(textColor, bgColor) / 21, 1)) * 0.5; } catch(e) {}
      // Text decoration (factor 0.2)
      if (textDecoration.includes('underline')) score += 0.2;

      return Math.round(score * 1000) / 1000;
    }, element);
  } catch (e) {
    return 0;
  }
}

// ─── Banner detection ─────────────────────────────────────────────────────────
// Returns the best candidate banner element (or null)
async function detectBanner(page) {
  return await page.evaluate((bannerWords) => {
    function normalizeText(text) {
      if (!text) return '';
      return text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim();
    }
    function matchesAny(text, words) {
      const norm = normalizeText(text);
      for (const w of words) {
        if (norm.includes(normalizeText(w))) return true;
      }
      return false;
    }
    // Tags that are never cookie banners
    const EXCLUDED_TAGS = new Set(['HEADER', 'NAV', 'FOOTER', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'META', 'LINK']);

    function getFixedHighZ(root) {
      const candidates = [];
      const all = root.querySelectorAll('*');
      for (const el of all) {
        if (EXCLUDED_TAGS.has(el.tagName)) continue;
        // Skip if any ancestor is a nav or header
        let ancestor = el.parentElement;
        let skipEl = false;
        while (ancestor) {
          if (EXCLUDED_TAGS.has(ancestor.tagName)) { skipEl = true; break; }
          ancestor = ancestor.parentElement;
        }
        if (skipEl) continue;
        const style = window.getComputedStyle(el);
        const zIndex = parseInt(style.zIndex, 10);
        const position = style.position;
        if ((position === 'fixed' || position === 'sticky') && zIndex >= 10) {
          const rect = el.getBoundingClientRect();
          if (rect.width > 100 && rect.height > 50) {
            candidates.push({ el, zIndex, area: rect.width * rect.height });
          }
        }
      }
      return candidates;
    }

    let candidates = getFixedHighZ(document);

    // Also check shadow DOM (simplified - open only)
    for (const el of document.querySelectorAll('*')) {
      if (el.shadowRoot) {
        candidates = candidates.concat(getFixedHighZ(el.shadowRoot));
      }
    }

    // Filter by banner word presence
    const matches = candidates.filter(({ el }) => {
      const text = el.textContent || '';
      const attrs = Array.from(el.attributes || []).map(a => a.value).join(' ');
      return matchesAny(text, bannerWords) || matchesAny(attrs, bannerWords);
    });

    if (matches.length === 0) return null;

    // Pick the one with the most text (most likely to be the banner)
    matches.sort((a, b) => (b.el.textContent.length - a.el.textContent.length));

    // Return serializable info about the top candidate
    const best = matches[0].el;
    return {
      tagName: best.tagName,
      id: best.id,
      className: best.className ? best.className.toString().substring(0, 200) : '',
      textSnippet: best.textContent ? best.textContent.substring(0, 300) : '',
      zIndex: matches[0].zIndex,
    };
  }, BANNER_WORDS);
}

// ─── Button detection inside banner ───────────────────────────────────────────
// Returns { accept, reject, settings, save } — each { found, text, element }
async function detectButtons(page, bannerInfo) {
  if (!bannerInfo) return { accept: null, reject: null, settings: null, save: null };

  return await page.evaluate((bannerInfo, ACCEPT_WORDS, REJECT_WORDS, SETTINGS_WORDS, SAVE_WORDS) => {
    function normalizeText(text) {
      if (!text) return '';
      return text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim();
    }
    function matchesAny(text, words) {
      const norm = normalizeText(text);
      for (const w of words) {
        const nw = normalizeText(w);
        if (nw.length <= 4) {
          // Word-boundary match for very short words to avoid false substring matches
          const re = new RegExp('(^|\\s)' + nw + '(\\s|$)');
          if (re.test(norm)) return true;
        } else {
          if (norm === nw || norm.includes(nw)) return true;
        }
      }
      return false;
    }

    // Find the banner element again
    let banner = null;
    // Try by id
    if (bannerInfo.id) banner = document.getElementById(bannerInfo.id);
    // Try by class fragment
    if (!banner && bannerInfo.className) {
      const firstClass = bannerInfo.className.split(' ')[0];
      if (firstClass) banner = document.querySelector('.' + CSS.escape(firstClass));
    }
    // Fallback: find fixed+high-z element with matching text snippet
    if (!banner) {
      for (const el of document.querySelectorAll('*')) {
        const style = window.getComputedStyle(el);
        if ((style.position === 'fixed' || style.position === 'sticky') &&
            parseInt(style.zIndex, 10) >= 10 &&
            el.textContent && el.textContent.includes(bannerInfo.textSnippet.substring(0, 50))) {
          banner = el;
          break;
        }
      }
    }
    if (!banner) return { accept: null, reject: null, settings: null, save: null };

    // Find all interactive elements inside banner (< 256 chars label)
    const INTERACTIVE_SELECTORS = 'button, a, [role="button"], input[type="button"], input[type="submit"], [onclick]';
    const elements = Array.from(banner.querySelectorAll(INTERACTIVE_SELECTORS));

    const result = { accept: null, reject: null, settings: null, save: null };

    for (const el of elements) {
      const text = (el.textContent || el.value || el.title || el.getAttribute('aria-label') || '').trim();
      if (!text || text.length > 256) continue;

      if (!result.accept && matchesAny(text, ACCEPT_WORDS)) {
        result.accept = { text: text.substring(0, 100) };
      } else if (!result.reject && matchesAny(text, REJECT_WORDS)) {
        result.reject = { text: text.substring(0, 100) };
      } else if (!result.settings && matchesAny(text, SETTINGS_WORDS)) {
        result.settings = { text: text.substring(0, 100) };
      } else if (!result.save && matchesAny(text, SAVE_WORDS)) {
        result.save = { text: text.substring(0, 100) };
      }
    }
    return result;
  }, bannerInfo, ACCEPT_WORDS, REJECT_WORDS, SETTINGS_WORDS, SAVE_WORDS);
}

// ─── Get element handle for prominence scoring ────────────────────────────────
async function getButtonHandle(page, bannerInfo, buttonText) {
  if (!buttonText) return null;
  try {
    return await page.evaluateHandle((bannerInfo, buttonText) => {
      let banner = null;
      if (bannerInfo.id) banner = document.getElementById(bannerInfo.id);
      if (!banner && bannerInfo.className) {
        const firstClass = bannerInfo.className.split(' ')[0];
        if (firstClass) banner = document.querySelector('.' + CSS.escape(firstClass));
      }
      if (!banner) {
        for (const el of document.querySelectorAll('*')) {
          const style = window.getComputedStyle(el);
          if ((style.position === 'fixed' || style.position === 'sticky') &&
              parseInt(style.zIndex, 10) >= 10 &&
              el.textContent && el.textContent.includes(bannerInfo.textSnippet.substring(0, 50))) {
            banner = el;
            break;
          }
        }
      }
      if (!banner) return null;
      const INTERACTIVE = 'button, a, [role="button"], input[type="button"], input[type="submit"], [onclick]';
      for (const el of banner.querySelectorAll(INTERACTIVE)) {
        const text = (el.textContent || el.value || el.title || el.getAttribute('aria-label') || '').trim();
        if (text.includes(buttonText.substring(0, 50))) return el;
      }
      return null;
    }, bannerInfo, buttonText);
  } catch (e) {
    return null;
  }
}

// ─── CMP detection ────────────────────────────────────────────────────────────
async function detectCMP(page, bannerInfo) {
  const result = { detected: false, name: '', tcfId: '' };

  // 1. TCF API (IAB standard)
  try {
    const tcfData = await page.evaluate(() => {
      return new Promise((resolve) => {
        if (typeof window.__tcfapi === 'function') {
          window.__tcfapi('ping', 2, (data) => resolve(data));
          setTimeout(() => resolve(null), 1000);
        } else if (typeof window.__cmp === 'function') {
          resolve({ cmpId: 'legacy __cmp', cmpName: 'Unknown CMP (legacy)' });
        } else {
          resolve(null);
        }
      });
    });
    if (tcfData && tcfData.cmpId) {
      result.detected = true;
      result.tcfId    = String(tcfData.cmpId);
      result.name     = tcfData.cmpName || `TCF CMP ID ${tcfData.cmpId}`;
    }
  } catch (e) {}

  // 2. CSS selector fingerprint (works for non-TCF CMPs too)
  if (!result.detected && bannerInfo) {
    const classAndId = (bannerInfo.className || '') + ' ' + (bannerInfo.id || '');
    for (const { pattern, name } of CMP_SELECTORS) {
      if (pattern.test(classAndId) || pattern.test(bannerInfo.textSnippet || '')) {
        result.detected = true;
        result.name     = name;
        break;
      }
    }
  }

  // 3. Check page HTML for CMP script tags / known patterns
  if (!result.detected) {
    try {
      const matched = await page.evaluate((selectors) => {
        const html = document.documentElement.innerHTML;
        for (const { pattern, name } of selectors) {
          if (pattern.test(html)) return name;
        }
        return null;
      }, CMP_SELECTORS.map(s => ({ pattern: s.pattern.source, flags: s.pattern.flags, name: s.name })));
      if (matched) {
        result.detected = true;
        result.name     = matched;
      }
    } catch (e) {}
  }

  return result;
}

// ─── Purpose controls detection ───────────────────────────────────────────────
async function detectPurposeControls(page, bannerInfo) {
  if (!bannerInfo) return { count: 0, preChecked: 0 };
  return await page.evaluate((bannerInfo) => {
    let banner = null;
    if (bannerInfo.id) banner = document.getElementById(bannerInfo.id);
    if (!banner && bannerInfo.className) {
      const firstClass = bannerInfo.className.split(' ')[0];
      if (firstClass) banner = document.querySelector('.' + CSS.escape(firstClass));
    }
    if (!banner) return { count: 0, preChecked: 0 };

    const controls = banner.querySelectorAll('input[type="checkbox"], [role="checkbox"], input[type="radio"], [role="switch"]');
    let count = 0;
    let preChecked = 0;
    for (const ctrl of controls) {
      const disabled = ctrl.disabled || ctrl.getAttribute('aria-disabled') === 'true';
      if (!disabled) {
        count++;
        if (ctrl.checked || ctrl.getAttribute('aria-checked') === 'true') preChecked++;
      }
    }
    return { count, preChecked };
  }, bannerInfo);
}

// ─── Scrape a single company ───────────────────────────────────────────────────
async function scrapeCompany(browser, company) {
  const row = {
    rank: company.rank,
    company: company.name,
    url: company.url,
    status: 'ok',
    has_banner: false,
    banner_detection_note: '',
    cmp_detected: false,
    cmp_name: '',
    cmp_tcf_id: '',
    has_accept: false,
    accept_text: '',
    accept_prominence: '',
    has_reject: false,
    reject_text: '',
    reject_prominence: '',
    visual_equal: 'n/a',
    has_settings: false,
    settings_text: '',
    has_save: false,
    save_text: '',
    has_purpose_controls: false,
    purpose_controls_count: 0,
    pre_checked_count: 0,
    scraped_url: '',
    timestamp: new Date().toISOString(),
    notes: '',
  };

  let page;
  try {
    page = await browser.newPage();

    // Set Chilean locale and Spanish language
    await page.setExtraHTTPHeaders({ 'Accept-Language': 'es-CL,es;q=0.9' });
    await page.setViewport({ width: 1280, height: 800 });

    // Navigate
    let response;
    try {
      response = await page.goto(company.url, {
        waitUntil: 'domcontentloaded',
        timeout: TIMEOUT_MS,
      });
    } catch (e) {
      if (e.message.includes('net::ERR')) {
        row.status = 'unreachable';
        row.notes  = e.message.substring(0, 100);
        return row;
      }
      if (e.message.includes('timeout')) {
        row.status = 'timeout';
        return row;
      }
      row.status = 'error';
      row.notes  = e.message.substring(0, 100);
      return row;
    }

    if (response && (response.status() === 403 || response.status() === 503)) {
      row.status = 'blocked';
      row.notes  = `HTTP ${response.status()}`;
      return row;
    }

    row.scraped_url = page.url();

    // Wait for banner to appear (simulate user presence)
    await page.mouse.move(640, 400);
    await new Promise(r => setTimeout(r, WAIT_AFTER_LOAD));

    // Open closed shadow DOM (best effort)
    await page.evaluate(() => {
      const orig = Element.prototype.attachShadow;
      Element.prototype.attachShadow = function(init) {
        return orig.call(this, { ...init, mode: 'open' });
      };
    }).catch(() => {});

    // Check for CAPTCHA / challenge
    const title = await page.title().catch(() => '');
    const bodyText = await page.evaluate(() => document.body ? document.body.innerText.substring(0, 500) : '').catch(() => '');
    if (/captcha|are you human|challenge|access denied|403 forbidden/i.test(title + bodyText)) {
      row.status = 'blocked';
      row.notes  = 'CAPTCHA or challenge detected';
      return row;
    }

    // ── Detect banner ──
    const bannerInfo = await detectBanner(page);
    row.has_banner            = bannerInfo !== null;
    row.banner_detection_note = bannerInfo ? `z-index:${bannerInfo.zIndex} tag:${bannerInfo.tagName}` : 'none';

    if (bannerInfo) {
      // ── Detect CMP ──
      const cmp = await detectCMP(page, bannerInfo);
      row.cmp_detected = cmp.detected;
      row.cmp_name     = cmp.name;
      row.cmp_tcf_id   = cmp.tcfId;

      // ── Detect buttons ──
      const buttons = await detectButtons(page, bannerInfo);

      row.has_accept   = buttons.accept  !== null;
      row.accept_text  = buttons.accept  ? buttons.accept.text  : '';
      row.has_reject   = buttons.reject  !== null;
      row.reject_text  = buttons.reject  ? buttons.reject.text  : '';
      row.has_settings = buttons.settings !== null;
      row.settings_text = buttons.settings ? buttons.settings.text : '';
      row.has_save     = buttons.save    !== null;
      row.save_text    = buttons.save    ? buttons.save.text    : '';

      // ── Visual prominence ──
      if (buttons.accept && buttons.reject) {
        const acceptHandle  = await getButtonHandle(page, bannerInfo, buttons.accept.text);
        const rejectHandle  = await getButtonHandle(page, bannerInfo, buttons.reject.text);
        const acceptScore   = await getProminenceScore(page, acceptHandle);
        const rejectScore   = await getProminenceScore(page, rejectHandle);
        row.accept_prominence = acceptScore;
        row.reject_prominence = rejectScore;
        // Paper uses threshold of 0.5 to consider "equally prominent"
        row.visual_equal = Math.abs(acceptScore - rejectScore) < 0.5 ? true : false;
        if (acceptHandle) acceptHandle.dispose().catch(() => {});
        if (rejectHandle) rejectHandle.dispose().catch(() => {});
      }

      // ── Purpose controls ──
      const purposes = await detectPurposeControls(page, bannerInfo);
      row.has_purpose_controls  = purposes.count > 0;
      row.purpose_controls_count = purposes.count;
      row.pre_checked_count      = purposes.preChecked;
    }

  } catch (e) {
    row.status = 'error';
    row.notes  = e.message ? e.message.substring(0, 150) : String(e);
  } finally {
    if (page) await page.close().catch(() => {});
  }

  return row;
}

// ─── Main runner ───────────────────────────────────────────────────────────────
async function main() {
  const testMode = process.argv.includes('--test');
  const testArg  = process.argv.find(a => a.startsWith('--test='));
  const testN    = testArg ? parseInt(testArg.split('=')[1], 10) : 3;
  const targets  = testMode ? companies.slice(0, testN) : companies;

  // Write CSV header
  if (!fs.existsSync(path.join(__dirname, 'results'))) {
    fs.mkdirSync(path.join(__dirname, 'results'));
  }
  fs.writeFileSync(OUTPUT_FILE, CSV_HEADERS.join(',') + '\n', 'utf8');

  console.log(`\n🔍 Cookie Banner Study — Chile`);
  console.log(`   Targets: ${targets.length} companies`);
  console.log(`   Output:  ${OUTPUT_FILE}`);
  console.log(`   Mode:    ${testMode ? 'TEST (first 3)' : 'FULL'}\n`);

  const browser = await puppeteer.launch({
    headless: true,
    protocolTimeout: 120000,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-blink-features=AutomationControlled',
      '--lang=es-CL',
      '--disable-dev-shm-usage',
    ],
  });

  // Process in batches of CONCURRENCY
  let done = 0;
  for (let i = 0; i < targets.length; i += CONCURRENCY) {
    const batch = targets.slice(i, i + CONCURRENCY);
    const rows  = await Promise.all(batch.map(c => scrapeCompany(browser, c)));
    for (const row of rows) {
      writeCSVRow(row);
      const banner  = row.has_banner ? '✓ banner' : '✗ no banner';
      const cmp     = row.cmp_detected ? ` [${row.cmp_name}]` : '';
      const accept  = row.has_accept  ? ' accept' : '';
      const reject  = row.has_reject  ? ' reject' : '';
      const status  = row.status !== 'ok' ? ` ⚠ ${row.status}` : '';
      done++;
      console.log(`[${String(done).padStart(3, '0')}/${targets.length}] ${row.company.padEnd(35)} ${banner}${cmp}${accept}${reject}${status}`);
    }
  }

  await browser.close();

  console.log(`\n✅ Done! Results saved to: ${OUTPUT_FILE}`);

  // Print quick summary
  const lines = fs.readFileSync(OUTPUT_FILE, 'utf8').trim().split('\n');
  const dataLines = lines.slice(1).filter(Boolean);
  const parsed = dataLines.map(l => {
    const cols = l.split(',');
    return {
      status:      cols[3],
      has_banner:  cols[4],
      cmp:         cols[6],
      has_accept:  cols[9],
      has_reject:  cols[12],
      visual_equal: cols[15],
    };
  });
  const ok         = parsed.filter(r => r.status === 'ok').length;
  const withBanner = parsed.filter(r => r.has_banner === 'true').length;
  const withCMP    = parsed.filter(r => r.cmp === 'true').length;
  const withAccept = parsed.filter(r => r.has_accept === 'true').length;
  const withReject = parsed.filter(r => r.has_reject === 'true').length;
  const equalProminence = parsed.filter(r => r.visual_equal === 'true').length;

  console.log('\n──────────────────────────────');
  console.log(`  Sites reached:      ${ok}/${targets.length}`);
  console.log(`  Has banner:         ${withBanner} (${Math.round(withBanner/ok*100)}%)`);
  console.log(`  Uses a CMP:         ${withCMP} (${Math.round(withCMP/withBanner*100)}% of banners)`);
  console.log(`  Has accept button:  ${withAccept}`);
  console.log(`  Has reject button:  ${withReject}`);
  console.log(`  Visually equal:     ${equalProminence}`);
  console.log('──────────────────────────────\n');
}

main().catch(console.error);
