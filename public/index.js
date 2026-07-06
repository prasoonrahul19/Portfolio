document.addEventListener('DOMContentLoaded', () => {
  // Elements
  const endpointSelect = document.getElementById('endpointSelect');
  const executeBtn = document.getElementById('executeBtn');
  const copyUrlBtn = document.getElementById('copyUrlBtn');
  const responsePanel = document.getElementById('responsePanel');
  const heatmapContainer = document.getElementById('heatmapContainer');
  const contactForm = document.getElementById('contactForm');
  const formStatus = document.getElementById('formStatus');
  const submitBtn = document.getElementById('submitBtn');

  // ----------------------------------------------------
  // GitHub Dropdown Toggle
  // ----------------------------------------------------
  const githubDropdownBtn = document.getElementById('githubDropdownBtn');
  const githubDropdownMenu = document.getElementById('githubDropdownMenu');

  githubDropdownBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = githubDropdownMenu.classList.contains('open');
    githubDropdownMenu.classList.toggle('open', !isOpen);
    githubDropdownBtn.classList.toggle('active', !isOpen);
    githubDropdownBtn.setAttribute('aria-expanded', String(!isOpen));
  });

  // Close dropdown when clicking outside
  document.addEventListener('click', () => {
    githubDropdownMenu.classList.remove('open');
    githubDropdownBtn.classList.remove('active');
    githubDropdownBtn.setAttribute('aria-expanded', 'false');
  });

  // Close dropdown when a menu item is clicked
  githubDropdownMenu.querySelectorAll('a').forEach(link => {
    link.addEventListener('click', () => {
      githubDropdownMenu.classList.remove('open');
      githubDropdownBtn.classList.remove('active');
      githubDropdownBtn.setAttribute('aria-expanded', 'false');
    });
  });

  // ----------------------------------------------------
  // Load GitHub Contributions Heatmap
  // ----------------------------------------------------
  async function loadGithubHeatmap() {
    try {
      // Endpoint retrieves merged SVGs directly
      const response = await fetch('/api/v1/github-heatmap');
      if (!response.ok) {
        throw new Error('Failed to load contributions calendar');
      }
      const svgText = await response.text();
      heatmapContainer.innerHTML = svgText;
    } catch (err) {
      console.error(err);
      heatmapContainer.innerHTML = `<div class="status-error" style="font-family: monospace; font-size: 0.85rem;">Error loading contribution calendar: ${err.message}</div>`;
    }
  }

  // ----------------------------------------------------
  // Load Coding Activity Heatmap (LeetCode + Codeforces + CodeChef)
  // ----------------------------------------------------
  async function loadCodingHeatmap() {
    const container = document.getElementById('codingHeatmapContainer');
    if (!container) return;
    try {
      const response = await fetch('/api/v1/coding-heatmap');
      if (!response.ok) throw new Error('Failed to load coding activity');
      const svgText = await response.text();
      container.innerHTML = svgText;
    } catch (err) {
      console.error(err);
      container.innerHTML = `<div class="loading-state" style="color: var(--red);">⚠ ${err.message}</div>`;
    }
  }

  // ----------------------------------------------------
  // Load Coding Stats (platform cards)
  // ----------------------------------------------------
  async function loadCodingStats() {
    try {
      const response = await fetch('/api/v1/coding-stats');
      if (!response.ok) throw new Error('Failed to load coding stats');
      const data = await response.json();

      for (const p of data.platforms) {
        if (!p.ok) {
          const statusEl = document.getElementById(`${p.platform.toLowerCase().replace('leetcode','lc').replace('codeforces','cf').replace('codechef','cc')}Status`);
          if (statusEl) statusEl.innerHTML = `<span class="stat-error">⚠ Unavailable</span>`;
          continue;
        }

        if (p.platform === 'LeetCode') {
          setText('lcSolved', p.solved?.toLocaleString() ?? '—');
          setText('lcRanking', p.ranking ? `#${p.ranking.toLocaleString()}` : '—');
          setStatus('lcStatus', '● Live', 'stat-ok');
        }

        if (p.platform === 'Codeforces') {
          setText('cfRating', p.rating ?? '—');
          setText('cfRank', capitalize(p.rank ?? '—'));
          setText('cfSolved', p.solved?.toLocaleString() ?? '—');
          setStatus('cfStatus', '● Live', 'stat-ok');
        }

        if (p.platform === 'CodeChef') {
          setText('ccRating', p.rating ?? '—');
          setText('ccSolved', p.solved?.toLocaleString() ?? '—');
          setStatus('ccStatus', '● Live', 'stat-ok');
        }
      }
    } catch (err) {
      console.error('Coding stats error:', err);
    }
  }

  function setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function setStatus(id, text, cls) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = `<span class="${cls}">${text}</span>`;
  }

  function capitalize(str) {
    return str ? str.charAt(0).toUpperCase() + str.slice(1) : str;
  }

  // ----------------------------------------------------
  // API Explorer Logic
  // ----------------------------------------------------
  async function executeApiCall() {
    const endpoint = endpointSelect.value;
    responsePanel.innerHTML = `<div class="res-hint"><span class="cli-prompt">$</span> curl -X GET ${window.location.origin}${endpoint}<span class="spinner" style="margin-left: 10px;"></span></div>`;
    
    const startTime = performance.now();
    try {
      const response = await fetch(endpoint);
      const endTime = performance.now();
      const responseTime = Math.round(endTime - startTime);
      
      const statusText = response.status === 200 ? '200 OK' : `${response.status} ${response.statusText}`;
      const statusClass = response.ok ? 'status-code-ok' : 'status-code-err';
      
      const json = await response.json();
      
      // Render Explorer Window details
      let html = `
        <div class="response-status-bar">
          <span class="${statusClass}">HTTP/1.1 ${statusText}</span>
          <span class="response-time">Time: ${responseTime} ms</span>
        </div>
        <div style="color: #888888; font-size: 0.75rem; margin-bottom: 0.5rem;">
          Content-Type: application/json; charset=utf-8<br>
          X-Powered-By: Express
        </div>
        <div class="res-body">${syntaxHighlight(json)}</div>
      `;
      responsePanel.innerHTML = html;
    } catch (err) {
      const endTime = performance.now();
      const responseTime = Math.round(endTime - startTime);
      responsePanel.innerHTML = `
        <div class="response-status-bar">
          <span class="status-code-err">Connection Error</span>
          <span class="response-time">Time: ${responseTime} ms</span>
        </div>
        <div class="res-body" style="color: #ff5f56;">
          Failed to fetch resource from server. Ensure node application is running.
        </div>
      `;
    }
  }

  // Syntax highlighting helper for JSON
  function syntaxHighlight(json) {
    if (typeof json !== 'string') {
      json = JSON.stringify(json, null, 2);
    }
    json = json.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return json.replace(/("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g, function (match) {
      let cls = 'json-number';
      if (/^"/.test(match)) {
        if (/:$/.test(match)) {
          cls = 'json-key';
        } else {
          cls = 'json-string';
        }
      } else if (/true|false/.test(match)) {
        cls = 'json-boolean';
      } else if (/null/.test(match)) {
        cls = 'json-null';
      }
      return '<span class="' + cls + '">' + match + '</span>';
    });
  }

  // ----------------------------------------------------
  // Contact Form AJAX Submit
  // ----------------------------------------------------
  contactForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const name = document.getElementById('name').value;
    const email = document.getElementById('email').value;
    const message = document.getElementById('message').value;

    submitBtn.disabled = true;
    formStatus.innerHTML = `<span style="color: #888888; font-family: monospace;">$ curl -X POST /api/v1/contact -d '...' <span class="spinner"></span></span>`;

    try {
      const response = await fetch('/api/v1/contact', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ name, email, message })
      });

      const result = await response.json();
      submitBtn.disabled = false;

      if (response.status === 201) {
        formStatus.innerHTML = `<span class="status-success">&gt; HTTP 201 Created (ID: ${result.data.id.substring(0, 8)}...) Message logged successfully!</span>`;
        contactForm.reset();
      } else {
        // Validation/Error details matching API standard
        let errDetails = '';
        if (result.error && result.error.details) {
          errDetails = result.error.details.map(d => `${d.field}: ${d.message}`).join(', ');
        }
        formStatus.innerHTML = `<span class="status-error">&gt; HTTP ${response.status} ${result.error?.message || 'Error'}: ${errDetails || 'Submission failed.'}</span>`;
      }
    } catch (err) {
      submitBtn.disabled = false;
      formStatus.innerHTML = `<span class="status-error">&gt; Connection refused. Unable to submit contact request.</span>`;
    }
  });

  // Copy Endpoint Clipboard helper
  copyUrlBtn.addEventListener('click', () => {
    const fullUrl = `${window.location.origin}${endpointSelect.value}`;
    navigator.clipboard.writeText(fullUrl).then(() => {
      const originalSvg = copyUrlBtn.innerHTML;
      // Change icon to a checkmark temporarily
      copyUrlBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8bc34a" stroke-width="2" stroke-linecap="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
      setTimeout(() => {
        copyUrlBtn.innerHTML = originalSvg;
      }, 1500);
    });
  });

  // Event Listeners for trigger clicks
  executeBtn.addEventListener('click', executeApiCall);

  // Initialize
  loadGithubHeatmap();
  loadCodingHeatmap();
  loadCodingStats();
});
