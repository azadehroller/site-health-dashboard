#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const {
  ORIGIN,
  normPath,
  isBlogPath,
  displayOf,
  sydneyDate,
  longDate,
  stripTags,
  visibleText,
  fetchText,
  mapPool,
  sitemapLocs,
  loadWindowFile,
  saveWindowFile
} = require("./lib");

const ROOT = path.join(__dirname, "..");
const DATA_FILE = path.join(ROOT, "brand-numbers.data.js");
const REPORT_FILE = path.join(ROOT, "brand-numbers-audit-report.json");
const dryRun = process.argv.includes("--dry-run");

const VENUES = "3,800+";
const ON_BRAND = /(?<![\d$,.])3[\s,.]?800\+?(?![\d,])/;
const RETIRED_COUNTS = ["3,500", "3,000", "2,600", "2,500", "2,300", "2,200", "2,000", "1,400", "1,000"];
const RETIRED = new RegExp(`(?<![\\d$,.])(${RETIRED_COUNTS.map((n) => n.replace(",", "[\\s,.]?")).join("|")})\\+?(?![\\d,]|s\\b|\\s+(?:parents|guests))`, "gi");

// From the venue count audit of 22 December 2026.
// Dated history keeps the number it was published with.
const DATED_HISTORY = [
  "/blog/roller-acquires-booknow-software",
  "/blog/roller-features-on-the-2025-capterra-shortlist",
  "/blog/scaling-success-slick-city-webinar",
  "/blog/a-special-announcement-celebrating-2000-customers",
  "/blog/2023-funding-round",
  "/2025-roll-up-year-in-review",
  "/2024-rollup",
  "/2023-rollup"
];
const LAUNCHES = "Counts launched venues, not customers. The services team needs to confirm the figure.";
const BENCHMARK = "Benchmark figure is a research sample. Check HubSpot revision history and restore the original number.";
const OVERWRITTEN = "Dated post that now shows today's count. Check HubSpot revision history and restore the original number.";
const NEEDS_CALL = {
  "/blog/roller-acquires-booknow-software": OVERWRITTEN,
  "/blog/roller-features-on-the-2025-capterra-shortlist": OVERWRITTEN,
  "/blog/2023-funding-round": OVERWRITTEN,
  "/blog/2025-funding-round": "Dated October 2025 announcement; the investor release says 3,000+. Check HubSpot revision history.",
  "/blog/party-insights-2026-benchmark-report": BENCHMARK,
  "/blog/membership-insights-2026-benchmark-report": BENCHMARK,
  "/blog/5-key-online-checkout-insights-2026-benchmark-report": BENCHMARK,
  "/blog/payment-insights-2026-benchmark-report": BENCHMARK,
  "/professional-services": LAUNCHES,
  "/professional-services/implementation": LAUNCHES
};
// Accepted as on brand by the site owner on 23 December 2026. Kept on record, not counted against the brand.
const ACCEPTED = ["/pricing-legacy", ...Object.keys(NEEDS_CALL)];
const ACCEPTED_REASON = "Accepted by the site owner, 23 December 2026";
// Published, but not in the sitemap.
const UNLISTED = ["/pricing-legacy", "/pricing-sales-legacy"];
const HUBSPOT_IDS = {
  "/solutions/enterprise": "371559079182",
  "/solutions/multi-venue": "371551818330",
  "/features/payment-processing-software": "290058732850",
  "/industries/skating-rink-software": "307511499820",
  "/industries/climbing-gyms-software": "307080331039",
  "/industries/wake-parks-management-software/ticketing-system": "282820148375",
  "/industries/trampoline-parks-software/ticketing-software": "282821842849",
  "/fr/commencer": "581792629907",
  "/pricing-legacy": "417280722600",
  "/pricing-sales-legacy": "461369927503"
};
function fixAction(path) {
  return `Change it to ${VENUES}${HUBSPOT_IDS[path] ? ` (HubSpot page ${HUBSPOT_IDS[path]})` : ""}`;
}
const VENUE_WORD = /venues?|attractions?|clients?|customers?|sites?|parcs?|worldwide|monde/i;
const MONEY = /(?<![\d])\$\s*([3-5])\s*(?:B|bn|billion)\b/gi;

function phraseAt(text, index, length) {
  let start = Math.max(0, index - 50);
  let end = Math.min(text.length, index + length + 60);
  if (start > 0 && text[start] !== " ") {
    const space = text.indexOf(" ", start);
    if (space !== -1 && space < index) start = space + 1;
  }
  if (end < text.length && text[end] !== " ") {
    const space = text.lastIndexOf(" ", end);
    if (space > index + length) end = space;
  }
  let phrase = text.slice(start, end).replace(/\s+/g, " ").trim();
  if (/^[a-zà-ÿ]/.test(phrase)) phrase = phrase.replace(/^\S+\s+/, "");
  return phrase;
}

function retiredMentions(text) {
  const out = [];
  const re = new RegExp(RETIRED.source, "gi");
  let m;
  while ((m = re.exec(text))) {
    const before = text.slice(Math.max(0, m.index - 50), m.index);
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 80);
    const around = `${before}${m[0]}${after}`.replace(/\s+/g, " ").trim();
    if (/\$\s*$/.test(before)) continue;
    if (/sq\.?\s*ft|buyers|width|lane|sku/i.test(around)) continue;
    if (!VENUE_WORD.test(around)) continue;
    out.push(phraseAt(text, m.index, m[0].length));
  }
  return out;
}

// Meta, social and schema copy is where old counts hide from a visual check.
function hiddenText(html) {
  const parts = [];
  for (const m of String(html).matchAll(/<meta\b[^>]*\bcontent=("([^"]*)"|'([^']*)')/gi)) parts.push(m[2] || m[3] || "");
  for (const m of String(html).matchAll(/<script[^>]*ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) parts.push(m[1]);
  return stripTags(parts.join(" \n "));
}

function onBrandVenueMentions(text) {
  const out = [];
  const re = new RegExp(ON_BRAND.source, "g");
  let m;
  while ((m = re.exec(text))) {
    const before = text.slice(Math.max(0, m.index - 60), m.index);
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 80);
    const around = `${before}${m[0]}${after}`.replace(/\s+/g, " ").trim();
    if (!VENUE_WORD.test(around)) continue;
    out.push(phraseAt(text, m.index, m[0].length));
  }
  return out;
}

function moneyHits(text) {
  const out = [];
  const re = new RegExp(MONEY.source, "gi");
  let m;
  while ((m = re.exec(text))) {
    const around = text.slice(Math.max(0, m.index - 70), m.index + m[0].length + 80).replace(/\s+/g, " ");
    if (/per-guest/i.test(around)) continue;
    if (/market|industry/i.test(around) && !/transactions processed|processed annually/i.test(around)) continue;
    out.push({ billions: m[1], around });
  }
  return out;
}

function pageTitle(html) {
  const m = String(html).match(/<title>([^<]*)<\/title>/i);
  return m ? stripTags(m[1]).replace(/\s*[|–-]\s*ROLLER\s*$/i, "").trim() : "";
}

function headingsText(html) {
  const parts = [];
  const re = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi;
  let m;
  while ((m = re.exec(html))) parts.push(stripTags(m[1]));
  return parts.join(" \n ");
}

function logoHeadings(html) {
  const clean = String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ");
  const out = [];
  const re = /logo-set-heading[^>]*>([\s\S]*?)<\//gi;
  let m;
  while ((m = re.exec(clean))) {
    const text = stripTags(m[1]);
    if (text) out.push(text);
  }
  return out;
}

function signalsOf(html) {
  const text = visibleText(html);
  return {
    title: pageTitle(html),
    text,
    hidden: hiddenText(html),
    headings: headingsText(html),
    logos: logoHeadings(html)
  };
}

function component(data, id) {
  const found = data.components.find((c) => c.id === id);
  if (!found) throw new Error(`Brand data is missing the ${id} component`);
  return found;
}

function worst(statuses) {
  const rank = { ok: 0, context: 1, unverified: 2, review: 3, drift: 4 };
  return statuses.reduce((best, status) => ((rank[status] || 0) > (rank[best] || 0) ? status : best), "ok");
}

function setDrift(number, phrase, reason, action) {
  number.status = "drift";
  number.reason = reason;
  number.action = action;
  if (phrase) number.value = phrase.slice(0, 180);
}

function setOk(number, reason) {
  const wasRetired = /3[\s,.]?000|2[\s,.]?600|2[\s,.]?300/.test(number.value || "");
  number.status = "ok";
  number.reason = reason;
  number.action = "";
  return wasRetired;
}

function applyLive(number, sig) {
  if (!sig || number.status === "unverified" || number.status === "context") return "left";
  if (number.status !== "ok" && number.status !== "drift") return "left";

  if (number.kind === "venue") {
    const source = sig.logoOnly ? sig.logos.join(" \n ") : `${sig.headings} \n ${sig.text}`;
    const current = onBrandVenueMentions(source);
    if (current.length) {
      setOk(number, `Matches ${VENUES}`);
      number.value = current[0].slice(0, 180);
      return "ok";
    }
    const retired = retiredMentions(source);
    if (retired.length) {
      setDrift(number, retired[0], "Shows a retired venue count", `Change it to ${VENUES}`);
      return "drift";
    }
    return "left";
  }

  if (number.kind === "revenue") {
    const hits = moneyHits(sig.text);
    const has5 = hits.some((h) => h.billions === "5");
    const retired = hits.filter((h) => h.billions !== "5" && /transactions processed|processed annually/i.test(h.around));
    if (retired.length && !has5) {
      setDrift(number, retired[0].around, "Shows a retired transactions figure", "Change it to $5B");
      return "drift";
    }
    if (has5) {
      setOk(number, "Matches $5B");
      return "ok";
    }
    return "left";
  }

  return "left";
}

function recompute(data, pagesAudited) {
  const counts = { ok: 0, context: 0, unverified: 0, review: 0, drift: 0 };
  const hrefs = new Set();
  let instances = 0;
  for (const comp of data.components) {
    for (const page of comp.pages) {
      if (!ACCEPTED.includes(normPath(page.href))) continue;
      for (const number of page.numbers || []) {
        if (number.status !== "drift" && number.status !== "review") continue;
        number.status = "context";
        number.reason = ACCEPTED_REASON;
        number.action = "";
      }
    }
  }
  for (const comp of data.components) {
    const cc = { ok: 0, context: 0, unverified: 0, review: 0, drift: 0 };
    let attention = 0;
    for (const page of comp.pages) {
      hrefs.add(normPath(page.href));
      const statuses = [];
      for (const number of page.numbers || []) {
        instances++;
        cc[number.status] = (cc[number.status] || 0) + 1;
        counts[number.status] = (counts[number.status] || 0) + 1;
        if ((data.attentionStatuses || []).includes(number.status)) attention++;
        statuses.push(number.status);
      }
      page.status = statuses.length ? worst(statuses) : page.status;
    }
    comp.statusCounts = cc;
    comp.attention = attention;
    comp.pageCount = comp.pages.length;
  }
  data.statusCounts = counts;
  data.instanceCount = instances;
  data.pagesWithNumbers = hrefs.size;
  data.pagesAudited = pagesAudited;
  data.pagesLiveChecked = pagesAudited;

  for (const truth of data.sourceOfTruth || []) {
    const kind = truth.id === "venues" ? "venue" : truth.id === "revenue" ? "revenue" : "";
    if (!kind) continue;
    const nums = [];
    for (const comp of data.components) {
      for (const page of comp.pages) {
        for (const number of page.numbers || []) {
          if (number.kind === kind && (number.status === "ok" || number.status === "drift")) nums.push(number);
        }
      }
    }
    truth.instances = nums.length;
    truth.onBrand = nums.filter((n) => n.status === "ok").length;
    truth.offBrand = nums.filter((n) => n.status === "drift").length;
    if (truth.id === "venues") {
      const retired = new Set();
      for (const number of nums.filter((n) => n.status === "drift")) {
        for (const old of RETIRED_COUNTS) {
          if (new RegExp(old.replace(",", "[\\s,.]?")).test(number.value || "")) retired.add(old);
        }
      }
      truth.retiredFound = [...retired];
      truth.value = VENUES;
      truth.canonical = `Trusted by ${VENUES} venues worldwide`;
      truth.retired = RETIRED_COUNTS;
      truth.blurb = truth.offBrand
        ? `The current figure is ${VENUES}. ${truth.offBrand} live instance${truth.offBrand === 1 ? "" : "s"} still show a retired venue count.`
        : `The current figure is ${VENUES}. Marketing pages and blog posts that cite the venue count match.`;
    } else {
      const retired = new Set();
      for (const number of nums.filter((n) => n.status === "drift")) {
        if (/\$\s*4/.test(number.value || "")) retired.add("$4B");
        if (/\$\s*3/.test(number.value || "")) retired.add("$3B");
      }
      truth.retiredFound = [...retired];
      truth.blurb = truth.offBrand
        ? `The current figure is $5B transactions processed. ${truth.offBrand} live instance${truth.offBrand === 1 ? "" : "s"} still show a retired amount.`
        : "The headline money figure is $5B transactions processed. Live brand claims match. Year-in-Review pages may still carry frozen annual numbers on purpose.";
    }
  }
}

function assertConsistent(data) {
  const sum = Object.values(data.statusCounts).reduce((a, b) => a + b, 0);
  if (sum !== data.instanceCount) {
    throw new Error(`Brand status counts add up to ${sum}, but there are ${data.instanceCount} figures`);
  }
  for (const comp of data.components) {
    const numbers = comp.pages.reduce((n, page) => n + (page.numbers || []).length, 0);
    const counted = Object.values(comp.statusCounts).reduce((a, b) => a + b, 0);
    if (numbers !== counted || comp.pageCount !== comp.pages.length) {
      throw new Error(`Component ${comp.id} counts do not match its pages`);
    }
  }
}

function trackedPaths(data) {
  const paths = new Set();
  for (const comp of data.components) {
    for (const page of comp.pages) paths.add(normPath(page.href));
  }
  return paths;
}

function blogFigures(text, path) {
  const numbers = [];
  let retired = retiredMentions(text);
  let onBrand = onBrandVenueMentions(text);
  if (NEEDS_CALL[path] && onBrand.length) {
    numbers.push({ kind: "venue", value: onBrand[0].slice(0, 180), status: "review", reason: "May have been overwritten with today's count", action: NEEDS_CALL[path] });
    onBrand = [];
  }
  if (DATED_HISTORY.includes(path) && retired.length) {
    numbers.push({ kind: "venue", value: retired[0].slice(0, 180), status: "context", reason: "Dated history", action: "" });
    retired = [];
  }
  // A post is only off brand for the old headline counts; smaller numbers are usually about something else.
  retired = retired.filter((phrase) => /3[\s,.]?500|3[\s,.]?000|1[\s,.]?000 venues/.test(phrase));
  if (retired.length) {
    numbers.push({
      kind: "venue",
      value: retired[0].slice(0, 180),
      status: "drift",
      reason: "Shows a retired venue count",
      action: "Change it to 3,500+"
    });
  }
  if (onBrand.length) {
    numbers.push({
      kind: "venue",
      value: onBrand[0].slice(0, 180),
      status: "ok",
      reason: "Matches 3,500+",
      action: ""
    });
  }
  const money = moneyHits(text);
  const current = money.filter((h) => h.billions === "5");
  const old = money.filter((h) => h.billions !== "5" && /transactions processed|processed annually/i.test(h.around));
  if (old.length) {
    numbers.push({
      kind: "revenue",
      value: old[0].around.slice(0, 180),
      status: "drift",
      reason: "Shows a retired transactions figure",
      action: "Change it to $5B"
    });
  }
  if (current.length) {
    numbers.push({
      kind: "revenue",
      value: current[0].around.slice(0, 180),
      status: "ok",
      reason: "Matches $5B",
      action: ""
    });
  }
  return numbers;
}

function isBlogPost(pathname) {
  if (!isBlogPath(pathname) || pathname === "/blog") return false;
  return !/\/blog\/(tag|author|page)\b/.test(pathname);
}

function addDriftPage(comp, url, title, phrase, kind, reason, action) {
  const href = new URL(url, ORIGIN).toString();
  comp.pages.push({
    title: title || displayOf(href),
    href,
    display: displayOf(href),
    numbers: [{ kind, value: phrase.slice(0, 180), status: "drift", reason, action }],
    status: "drift",
    added: true
  });
}

async function main() {
  const today = sydneyDate();
  const todayLong = longDate(today);
  const data = loadWindowFile(DATA_FILE, "BRAND_NUMBERS");
  const known = trackedPaths(data);

  console.log("Fetching sitemap…");
  const locs = await sitemapLocs();
  const extras = [];
  for (const comp of data.components) {
    for (const page of comp.pages) extras.push(page.href);
  }
  const byPath = new Map();
  for (const url of [...locs, ...extras, ...UNLISTED]) {
    let key;
    try { key = normPath(url); } catch { continue; }
    if (!byPath.has(key)) byPath.set(key, url.startsWith("http") ? url : ORIGIN + key);
  }
  const urls = [...byPath.values()];
  console.log(`URLs to check: ${urls.length}`);

  let done = 0;
  const fetched = await mapPool(urls, 8, async (url) => {
    const res = await fetchText(url);
    done++;
    if (done % 100 === 0) console.log(`Crawled ${done}/${urls.length}`);
    let path = "";
    let finalPath = "";
    try {
      path = normPath(url);
      finalPath = normPath(res.url || url);
    } catch { /* ignore bad urls */ }
    const redirected = Boolean(finalPath && finalPath !== path);
    const sig = res.ok && !redirected ? signalsOf(res.text) : null;
    return {
      url,
      path,
      ok: res.ok,
      redirected,
      blog: isBlogPath(path),
      title: sig ? sig.title : "",
      sig
    };
  });

  const marketingOk = fetched.filter((p) => p.ok && !p.redirected && !p.blog);
  if (marketingOk.length < 100) {
    throw new Error(`Only ${marketingOk.length} marketing pages fetched. Not updating Brand Signal.`);
  }
  const byLive = new Map(fetched.filter((p) => p.sig).map((p) => [p.path, p]));

  let flippedDrift = 0;
  let restored = 0;
  let logosRead = 0;
  for (const comp of data.components) {
    for (const page of comp.pages) {
      const live = byLive.get(normPath(page.href));
      if (!live) continue;
      if (comp.id === "ls") logosRead += live.sig.logos.length ? 1 : 0;
      for (const number of page.numbers || []) {
        const before = number.status;
        const source = comp.id === "ls" && number.kind === "venue"
          ? { ...live.sig, logoOnly: true }
          : live.sig;
        const result = applyLive(number, source);
        if (before !== "drift" && result === "drift") flippedDrift++;
        if (before === "drift" && result === "ok") restored++;
      }
    }
  }

  const hc = component(data, "hc");
  for (const page of hc.pages) {
    page.numbers = (page.numbers || []).filter((n) => !(n.kind === "venue" && (n.status === "drift" || n.reason === ACCEPTED_REASON)));
  }
  hc.pages = hc.pages.filter((p) => p.numbers.length || !p.added);
  const blog = component(data, "blog");
  const ss = component(data, "ss");
  let added = 0;
  for (const page of fetched) {
    if (!page.sig || page.redirected || page.blog) continue;
    const retired = retiredMentions(`${page.sig.headings} \n ${page.sig.text} \n ${page.sig.hidden}`);
    const covered = data.components.some((comp) => comp.pages.some((p) =>
      normPath(p.href) === page.path && (p.numbers || []).some((n) => n.kind === "venue" && n.status === "drift")));
    const exempt = DATED_HISTORY.includes(page.path) || NEEDS_CALL[page.path] || page.blog;
    if (retired.length && !covered && !exempt) {
      const row = hc.pages.find((p) => normPath(p.href) === page.path);
      if (row) {
        row.numbers.push({ kind: "venue", value: retired[0].slice(0, 180), status: "drift", reason: "Shows a retired venue count", action: fixAction(page.path) });
      } else {
        addDriftPage(hc, page.url, page.title, retired[0], "venue", "Shows a retired venue count", fixAction(page.path));
      }
      added++;
    }
    if (page.blog) continue;
    const hits = moneyHits(page.sig.text).filter((h) => h.billions !== "5" && /transactions processed|processed annually/i.test(h.around));
    const moneyCovered = data.components.some((comp) => comp.pages.some((p) => normPath(p.href) === page.path && (p.numbers || []).some((n) => n.kind === "revenue" && n.status === "drift")));
    const revenueThere = ss.pages.some((p) => normPath(p.href) === page.path);
    if (hits.length && !moneyCovered && !revenueThere && !moneyHits(page.sig.text).some((h) => h.billions === "5")) {
      addDriftPage(ss, page.url, page.title, hits[0].around, "revenue", "Shows a retired transactions figure", "Change it to $5B");
      added++;
    }
  }

  for (const path of ["/professional-services", "/professional-services/implementation"]) {
    const live = byLive.get(path);
    const row = hc.pages.find((p) => normPath(p.href) === path);
    const launched = live && retiredMentions(live.sig.text).find((phrase) => /1[\s,.]?000/.test(phrase));
    if (!row || !launched) continue;
    row.numbers = row.numbers.filter((n) => n.kind !== "venue");
    row.numbers.push({ kind: "venue", value: launched.slice(0, 180), status: "review", reason: "Measures launches, not customers", action: LAUNCHES });
  }

  const blogPosts = fetched.filter((p) => p.ok && !p.redirected && isBlogPost(p.path));
  const blogChecked = blogPosts.length;
  const kept = new Map(blog.pages.map((p) => [normPath(p.href), p]));
  blog.pages = blogPosts.flatMap((page) => {
    const numbers = blogFigures(`${page.sig.text} \n ${page.sig.hidden}`, page.path);
    if (!numbers.length) return [];
    const prev = kept.get(page.path);
    return [{
      title: page.title || (prev && prev.title) || displayOf(page.url),
      href: page.url,
      display: displayOf(page.url),
      numbers,
      status: "ok"
    }];
  }).sort((a, b) => a.title.localeCompare(b.title));
  blog.tagline = "Every blog post is checked. These are the ones that state a venue count or the transactions figure.";
  const citing = blog.pages.length;
  const blogOff = blog.pages.filter((p) => (p.numbers || []).some((n) => n.status === "drift")).length;
  blog.updateNote = `${blogChecked} blog posts were checked. ${citing} state a brand figure${blogOff ? `, and ${blogOff} are off brand` : ", and they match ${VENUES} or $5B"}. Amounts that are not the venue count or the transactions figure were left out.`;

  const ls = component(data, "ls");
  recompute(data, marketingOk.length);
  const lsDrift = ls.pages.filter((p) => (p.numbers || []).some((n) => n.status === "drift"));
  ls.updateNote = lsDrift.length
    ? `${ls.pageCount} logo headings checked. ${lsDrift.length} no longer match ${VENUES}: ${lsDrift.map((p) => p.display).join(", ")}.`
    : `One edit in the logo-set-global default changes the heading on the English pages. All ${ls.statusCounts.ok} logo headings that state a venue count match ${VENUES}, including the French heading on /fr/commencer. /iaapa-europe-2026 and /2026-wwa use the module for a partner heading and do not carry the venue count. /competitor/booknow-software redirects to the homepage.`;

  const hcDrift = hc.pages.filter((p) => (p.numbers || []).some((n) => n.status === "drift"));
  if (hcDrift.length) {
    hc.updateNote = `${hcDrift.length} heading${hcDrift.length === 1 ? "" : "s"} show a retired venue count and need an edit: ${hcDrift.map((p) => p.display).join(", ")}.`;
  } else if (/retired venue count/.test(hc.updateNote || "")) {
    hc.updateNote = "Each of these pages is edited individually. None of the tracked headings show a retired venue count.";
  }

  const ssComp = component(data, "ss");
  ssComp.updateNote = (ssComp.updateNote || "").replace(/3,500\+|3 500\+/g, VENUES);
  data.scrapeDate = todayLong;
  assertConsistent(data);

  const venues = data.sourceOfTruth.find((t) => t.id === "venues");
  const revenue = data.sourceOfTruth.find((t) => t.id === "revenue");
  const report = {
    auditedAt: new Date().toISOString(),
    method: "Live re-check of sitemap marketing pages, published pages already tracked by Brand Signal, and all blog posts, scored against 3,800+ venues and $5B transactions processed. Linked PDFs were not re-read.",
    pagesRequested: urls.length,
    marketingPages: marketingOk.length,
    blogPagesChecked: blogChecked,
    fetchErrors: fetched.filter((p) => !p.ok).slice(0, 20).map((p) => p.url),
    flippedToOffBrand: flippedDrift,
    restoredToOnBrand: restored,
    newOffBrandPages: added,
    logoHeadingsRead: logosRead,
    statusAfter: data.statusCounts,
    sourceOfTruth: data.sourceOfTruth.map((t) => ({
      id: t.id,
      value: t.value,
      instances: t.instances,
      onBrand: t.onBrand,
      offBrand: t.offBrand,
      retiredFound: t.retiredFound
    }))
  };

  console.log(`${todayLong}: ${marketingOk.length} marketing pages, ${blogChecked} posts, ${citing} with a brand figure, venues ${venues.onBrand}/${venues.instances}, revenue ${revenue.onBrand}/${revenue.instances}, off brand ${data.statusCounts.drift}, logo headings read ${logosRead}`);
  for (const page of blog.pages) {
    console.log(`BLOG ${page.numbers.map((n) => n.status).join(",")} | ${page.title} | ${page.numbers.map((n) => n.value).join(" || ")}`);
  }
  if (!logosRead) console.error("Warning: no logo headings were read. Logo-Set rows were left as they were.");
  if (dryRun) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  saveWindowFile(DATA_FILE, "BRAND_NUMBERS", data, 1);
  fs.writeFileSync(REPORT_FILE, JSON.stringify(report, null, 2) + "\n");
  console.log("Wrote brand-numbers.data.js and brand-numbers-audit-report.json");
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.stack || err.message || err);
    process.exit(1);
  });
}

module.exports = { retiredMentions, moneyHits, signalsOf };
