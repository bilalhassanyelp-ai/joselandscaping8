// Business Finder - Maximum Speed
let isScraping = false;
let db = null;

async function initDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('YelpScraperDB', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => { db = request.result; resolve(db); };
    request.onupgradeneeded = (event) => {
      const database = event.target.result;
      if (!database.objectStoreNames.contains('scrapedBusinesses')) {
        const objectStore = database.createObjectStore('scrapedBusinesses', { keyPath: 'url' });
        objectStore.createIndex('timestamp', 'timestamp', { unique: false });
      }
    };
  });
}

async function isBusinessScraped(url) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['scrapedBusinesses'], 'readonly');
    const objectStore = transaction.objectStore('scrapedBusinesses');
    const request = objectStore.get(url);
    request.onsuccess = () => resolve(!!request.result);
    request.onerror = () => reject(request.error);
  });
}

async function saveScrapedBusiness(url) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['scrapedBusinesses'], 'readwrite');
    const objectStore = transaction.objectStore('scrapedBusinesses');
    const request = objectStore.put({ url: url, timestamp: Date.now() });
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

async function getScrapedCount() {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['scrapedBusinesses'], 'readonly');
    const objectStore = transaction.objectStore('scrapedBusinesses');
    const request = objectStore.count();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function clearScrapedData() {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['scrapedBusinesses'], 'readwrite');
    const objectStore = transaction.objectStore('scrapedBusinesses');
    const request = objectStore.clear();
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

async function getAllCachedUrls() {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['scrapedBusinesses'], 'readonly');
    const objectStore = transaction.objectStore('scrapedBusinesses');
    const request = objectStore.getAll();
    request.onsuccess = () => resolve(request.result.map(r => r.url));
    request.onerror = () => reject(request.error);
  });
}

function parseUrls(text) {
  if (!text || !text.trim()) return [];
  const lines = text.replace(/\r/g, '').split('\n');
  const urls = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed && (trimmed.startsWith('http://') || trimmed.startsWith('https://'))) {
      if (trimmed.includes('yelp.com') || trimmed.includes('yelp.co.uk')) {
        urls.push(trimmed);
      }
    }
  }
  return urls;
}

// For bulk cache: accept any URL, strip query/hash
function parseAnyUrls(text) {
  if (!text) return [];
  return [...new Set(
    text.replace(/\r/g, '').split('\n')
      .map(l => l.trim().split('?')[0].split('#')[0])
      .filter(l => l.startsWith('http'))
  )];
}

document.addEventListener('DOMContentLoaded', async function() {
  const scrapeBtn  = document.getElementById('scrapeBtn');
  const clearBtn   = document.getElementById('clearDbBtn');
  const urlInput   = document.getElementById('urlInput');
  const urlCount   = document.getElementById('urlCount');
  const logEl      = document.getElementById('log');
  const statusEl   = document.getElementById('status');
  const cacheCount = document.getElementById('cacheCount');
  const bulkInput  = document.getElementById('bulkInput');
  const addBulkBtn = document.getElementById('addBulkBtn');
  const exportBtn  = document.getElementById('exportBtn');

  const log          = (msg) => { logEl.textContent += msg + '\n'; logEl.scrollTop = logEl.scrollHeight; };
  const clearLog     = () => { logEl.textContent = ''; };
  const updateStatus = (msg) => { statusEl.textContent = msg; };
  const refreshCount = async () => {
    const c = await getScrapedCount();
    if (cacheCount) cacheCount.textContent = '(' + c.toLocaleString() + ')';
    return c;
  };

  urlInput.addEventListener('input', () => {
    const count = parseUrls(urlInput.value).length;
    urlCount.textContent = `${count} URLs`;
    urlCount.style.color = count > 0 ? '#059669' : '#6b7280';
  });

  try {
    await initDB();
    const c = await refreshCount();
    updateStatus(`Cache: ${c}`);
  } catch (e) { updateStatus('DB error'); }

  // ── Start Scraping (unchanged) ───────────────────────────────────────────────
  scrapeBtn.addEventListener('click', async () => {
    if (isScraping) return;
    const urls = parseUrls(urlInput.value);
    if (!urls.length) { alert('No valid Yelp URLs found'); return; }

    isScraping = true;
    scrapeBtn.disabled = true;
    scrapeBtn.innerHTML = '<span class="spinner"></span>Running...';
    clearLog();

    try {
      await startScraping(urls, log, updateStatus);
    } catch (e) {
      log(`Error: ${e.message}`);
    } finally {
      isScraping = false;
      scrapeBtn.disabled = false;
      scrapeBtn.textContent = 'Start';
    }
  });

  // ── Bulk Add to Cache Manually ───────────────────────────────────────────────
  addBulkBtn.addEventListener('click', async () => {
    const urls = parseAnyUrls(bulkInput.value);
    if (!urls.length) { alert('No valid URLs found'); return; }
    addBulkBtn.disabled = true;
    addBulkBtn.textContent = 'Adding...';
    let added = 0;
    for (const url of urls) {
      const exists = await isBusinessScraped(url);
      if (!exists) { await saveScrapedBusiness(url); added++; }
    }
    const total = await refreshCount();
    bulkInput.value = '';
    log(`✅ Cached: ${added} new URLs | Total: ${total}`);
    updateStatus(`Cache: ${total}`);
    addBulkBtn.disabled = false;
    addBulkBtn.textContent = '+ Add to Cache';
  });

  // ── Export Cache ─────────────────────────────────────────────────────────────
  exportBtn.addEventListener('click', async () => {
    const allUrls = await getAllCachedUrls();
    if (!allUrls.length) { alert('Cache is empty'); return; }
    const blob = new Blob([allUrls.join('\n')], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `cache_export_${Date.now()}.txt`;
    a.click();
    log(`📤 Exported: ${allUrls.length} URLs`);
  });

  // ── Reset / Clear All ────────────────────────────────────────────────────────
  clearBtn.addEventListener('click', async () => {
    if (confirm('Clear all cached data?')) {
      try {
        await clearScrapedData();
        clearLog();
        updateStatus('Cleared');
        if (cacheCount) cacheCount.textContent = '(0)';
        setTimeout(async () => updateStatus(`Cache: ${await getScrapedCount()}`), 500);
      } catch (e) { updateStatus('Failed'); }
    }
  });
});

// Fetch with auto-retry on 429 - no artificial delays
async function fetchWithAutoRetry(url, options = {}, retries = 0) {
  const MAX_RETRIES = 5;
  try {
    const response = await fetch(url, options);
    if (response.status === 429) {
      if (retries < MAX_RETRIES) {
        const wait = 2000 * Math.pow(2, retries); // 2s, 4s, 8s, 16s, 32s
        await new Promise(r => setTimeout(r, wait));
        return fetchWithAutoRetry(url, options, retries + 1);
      }
      return null;
    }
    return response;
  } catch (e) {
    if (retries < 2) {
      await new Promise(r => setTimeout(r, 1000));
      return fetchWithAutoRetry(url, options, retries + 1);
    }
    return null;
  }
}

// Run N promises with max concurrency
async function runConcurrent(tasks, concurrency, onProgress) {
  const results = [];
  let idx = 0;
  let completed = 0;

  async function worker() {
    while (idx < tasks.length) {
      const i = idx++;
      results[i] = await tasks[i]();
      completed++;
      if (onProgress) onProgress(completed, tasks.length);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, worker);
  await Promise.all(workers);
  return results;
}

async function startScraping(searchUrls, log, updateStatus) {
  const TIMEOUT = 15000;

  log(`URLs: ${searchUrls.length}`);
  updateStatus(`Fetching ${searchUrls.length} pages...`);

  // PHASE 1: Fetch ALL search pages concurrently (50 at a time)
  const allBusinessUrls = new Set();

  await runConcurrent(
    searchUrls.map(searchUrl => async () => {
      const response = await fetchWithAutoRetry(searchUrl, {
        signal: AbortSignal.timeout(TIMEOUT),
        cache: 'no-store',
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
      });
      if (response && response.ok) {
        const html = await response.text();
        extractSponsoredFromHTML(html).forEach(u => allBusinessUrls.add(u));
      }
    }),
    50,
    (done, total) => updateStatus(`Fetching: ${done}/${total}`)
  );

  const urlsArray = [...allBusinessUrls];
  log(`Found: ${urlsArray.length} businesses`);

  if (!urlsArray.length) {
    log('No sponsored ads found');
    updateStatus(`Done - Cache: ${await getScrapedCount()}`);
    return;
  }

  // PHASE 2: Filter cached (fast batch DB check)
  updateStatus('Filtering cache...');
  const newUrls = [];
  for (let i = 0; i < urlsArray.length; i += 100) {
    const chunk = urlsArray.slice(i, i + 100);
    const results = await Promise.all(chunk.map(u => isBusinessScraped(u)));
    chunk.forEach((u, idx) => { if (!results[idx]) newUrls.push(u); });
  }
  log(`New: ${newUrls.length} | Cached: ${urlsArray.length - newUrls.length}`);

  if (!newUrls.length) {
    log('All already cached');
    updateStatus(`Done - Cache: ${await getScrapedCount()}`);
    return;
  }

  // PHASE 3: Check photos - 30 concurrent
  const businessesWithPhotos = [];

  await runConcurrent(
    newUrls.map(url => async () => {
      const photosUrl = url.replace('/biz/', '/biz_photos/');
      const response = await fetchWithAutoRetry(photosUrl, {
        signal: AbortSignal.timeout(TIMEOUT),
        cache: 'no-store'
      });
      if (response && response.ok) {
        const html = await response.text();
        if (checkRecentPhotos(html)) businessesWithPhotos.push(url);
      }
      await saveScrapedBusiness(url);
    }),
    30,
    (done, total) => updateStatus(`Photos: ${done}/${total} | Active: ${businessesWithPhotos.length}`)
  );

  log(`Checked: ${newUrls.length} | Active: ${businessesWithPhotos.length}`);

  const totalInDb = await getScrapedCount();
  log(`Cache: ${totalInDb}`);

  if (businessesWithPhotos.length > 0) {
    const blob = new Blob([businessesWithPhotos.join('\n')], { type: 'text/plain' });
    chrome.downloads.download({ url: URL.createObjectURL(blob), filename: `results_${Date.now()}.txt` });
    log(`✅ Downloaded ${businessesWithPhotos.length} results`);
  } else {
    log('No active businesses found');
  }
  updateStatus(`Done - Cache: ${totalInDb}`);
}

function extractSponsoredFromHTML(html) {
  const urls = [];
  const adPattern = /href="\/adredir\?[^"]*redirect_url=([^&"]+)/g;
  let match;
  while ((match = adPattern.exec(html)) !== null) {
    try {
      const url = decodeURIComponent(match[1]);
      if (url.includes('/biz/')) urls.push(url.split('?')[0].split('#')[0]);
    } catch (e) {}
  }
  return [...new Set(urls)];
}

function checkRecentPhotos(html) {
  const today = new Date(); today.setHours(0,0,0,0);
  const twoDaysAgo = new Date(); twoDaysAgo.setDate(twoDaysAgo.getDate() - 3); twoDaysAgo.setHours(0,0,0,0);
  const dateMatches = html.match(/"uploadDate":"([^"]+)"/g);
  if (!dateMatches) return false;
  for (const match of dateMatches) {
    const photoDate = new Date(match.match(/"uploadDate":"([^"]+)"/)[1]);
    photoDate.setHours(0,0,0,0);
    if (photoDate >= twoDaysAgo && photoDate <= today) return true;
  }
  return false;
}
