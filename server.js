const express = require('express');
const path = require('path');
const fs = require('fs');
const axios = require('axios');
const cheerio = require('cheerio');
const crypto = require('crypto');

const PORT = process.env.PORT || (() => {
  try {
    const rawData = fs.readFileSync(path.join(__dirname, 'portfolio-data.json'), 'utf8');
    return JSON.parse(rawData).config?.port || 3000;
  } catch (err) {
    return 3000;
  }
})();

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Path to central data file
const DATA_FILE = path.join(__dirname, 'portfolio-data.json');
const CONTACTS_FILE = path.join(__dirname, 'contacts.db.json');

// Helper to read central portfolio data
function getPortfolioData() {
  try {
    const rawData = fs.readFileSync(DATA_FILE, 'utf8');
    return JSON.parse(rawData);
  } catch (err) {
    console.error('Error reading portfolio data:', err);
    return {};
  }
}

// ----------------------------------------------------
// REST API v1 Endpoints
// ----------------------------------------------------

// GET /api/v1/cv/profile
app.get('/api/v1/cv/profile', (req, res) => {
  const data = getPortfolioData();
  if (data.profile) {
    res.json(data.profile);
  } else {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Profile data not found' } });
  }
});

// GET /api/v1/cv/skills
app.get('/api/v1/cv/skills', (req, res) => {
  const data = getPortfolioData();
  if (data.skills) {
    res.json(data.skills);
  } else {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Skills data not found' } });
  }
});

// GET /api/v1/cv/projects
app.get('/api/v1/cv/projects', (req, res) => {
  const data = getPortfolioData();
  if (data.projects) {
    res.json(data.projects);
  } else {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Projects data not found' } });
  }
});

// POST /api/v1/contact - Accepts message, validates input, stores to contacts.db.json
app.post('/api/v1/contact', (req, res) => {
  const requestId = crypto.randomUUID();
  const timestamp = new Date().toISOString();
  const { name, email, message } = req.body;
  const errors = [];

  // Validation according to API reviewer guidelines
  if (!name || typeof name !== 'string' || name.trim().length === 0) {
    errors.push({ field: 'name', code: 'REQUIRED_FIELD', message: 'Name is required' });
  }
  
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!email || typeof email !== 'string' || !emailRegex.test(email)) {
    errors.push({ field: 'email', code: 'INVALID_FORMAT', message: 'Email address is not valid' });
  }

  if (!message || typeof message !== 'string' || message.trim().length < 5) {
    errors.push({ field: 'message', code: 'MIN_LENGTH', message: 'Message must be at least 5 characters long' });
  }

  if (errors.length > 0) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Input validation failed',
        details: errors,
        requestId,
        timestamp
      }
    });
  }

  try {
    let contacts = [];
    if (fs.existsSync(CONTACTS_FILE)) {
      const rawContacts = fs.readFileSync(CONTACTS_FILE, 'utf8');
      contacts = JSON.parse(rawContacts);
    }
    
    const newContact = {
      id: crypto.randomUUID(),
      name: name.trim(),
      email: email.trim(),
      message: message.trim(),
      timestamp
    };

    contacts.push(newContact);
    fs.writeFileSync(CONTACTS_FILE, JSON.stringify(contacts, null, 2), 'utf8');

    return res.status(201).json({
      success: true,
      message: 'Message received successfully!',
      data: {
        id: newContact.id,
        timestamp: newContact.timestamp
      }
    });

  } catch (err) {
    console.error('Error saving contact:', err);
    return res.status(500).json({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An error occurred while saving your message',
        requestId,
        timestamp
      }
    });
  }
});

// GET /api/v1/github-heatmap - Custom merger of two GitHub accounts
app.get('/api/v1/github-heatmap', async (req, res) => {
  const data = getPortfolioData();
  const personalUser = data.profile?.github?.personal || 'prasoonrahul19';
  const companyUser = data.profile?.github?.company || 'RahulLearnyst';

  try {
    const [personalHtml, companyHtml] = await Promise.all([
      fetchGithubContributions(personalUser),
      fetchGithubContributions(companyUser)
    ]);

    const personalDays = parseContributions(personalHtml);
    const companyDays = parseContributions(companyHtml);

    // Merge contribution levels
    const mergedDays = {};
    
    // Fill with personal days first
    for (const [date, level] of Object.entries(personalDays)) {
      mergedDays[date] = level;
    }
    
    // Add company days
    for (const [date, level] of Object.entries(companyDays)) {
      if (mergedDays[date] !== undefined) {
        mergedDays[date] = Math.min(4, mergedDays[date] + level);
      } else {
        mergedDays[date] = level;
      }
    }

    // Generate custom SVG
    const svg = generateContributionsSvg(mergedDays);

    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.send(svg);

  } catch (err) {
    console.error('Error merging github heatmaps:', err);
    // Return a styled fallback SVG instead of crashing
    const fallbackSvg = generateFallbackSvg();
    res.setHeader('Content-Type', 'image/svg+xml');
    return res.send(fallbackSvg);
  }
});

// ----------------------------------------------------
// GitHub Contributions Parsing & Fetching Helpers
// ----------------------------------------------------

async function fetchGithubContributions(username) {
  const url = `https://github.com/users/${username}/contributions`;
  const response = await axios.get(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9'
    }
  });
  return response.data;
}

function parseContributions(html) {
  const $ = cheerio.load(html);
  const contributionMap = {};

  // Parse table cells in newer GitHub UI
  $('.ContributionCalendar-day, [data-date]').each((i, el) => {
    const date = $(el).attr('data-date');
    const levelStr = $(el).attr('data-level');
    
    if (date) {
      const level = parseInt(levelStr, 10);
      contributionMap[date] = isNaN(level) ? 0 : level;
    }
  });

  return contributionMap;
}

function generateContributionsSvg(daysMap) {
  // Sort dates chronologically
  const sortedDates = Object.keys(daysMap).sort();
  if (sortedDates.length === 0) {
    return generateFallbackSvg();
  }

  // Dimensions
  const boxSize = 10;
  const gap = 2;
  const paddingLeft = 30;
  const paddingTop = 20;
  const weekSpacing = boxSize + gap; // 12
  
  // Custom colors matching #8bc34a theme
  const colors = {
    0: '#1b1b1c', // level 0 (card bg tone)
    1: '#254e22', // level 1
    2: '#3d7734', // level 2
    3: '#62a84e', // level 3
    4: '#8bc34a'  // level 4 (theme spring green)
  };

  const startDateStr = sortedDates[0];
  const startDate = new Date(startDateStr);
  const startDayOfWeek = startDate.getUTCDay(); // 0 is Sunday, 6 is Saturday

  let rects = [];
  let monthLabels = [];
  let currentMonth = -1;

  sortedDates.forEach((dateStr) => {
    const date = new Date(dateStr);
    const timeDiff = date.getTime() - startDate.getTime();
    const diffDays = Math.floor(timeDiff / (1000 * 60 * 60 * 24));
    
    const col = Math.floor((diffDays + startDayOfWeek) / 7);
    const row = date.getUTCDay(); // Align row strictly to day of week: 0 is Sun, 6 is Sat

    const x = paddingLeft + col * weekSpacing;
    const y = paddingTop + row * weekSpacing;
    const level = daysMap[dateStr] || 0;
    const color = colors[level];

    rects.push(`<rect class="day" width="${boxSize}" height="${boxSize}" x="${x}" y="${y}" fill="${color}" rx="2" ry="2" data-date="${dateStr}" data-level="${level}"><title>${dateStr}: Level ${level} contributions</title></rect>`);

    // Months labels (only place when month changes and we are at the first half of the month)
    const month = date.getUTCMonth();
    if (month !== currentMonth && date.getUTCDate() <= 7) {
      currentMonth = month;
      const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      monthLabels.push(`<text x="${x}" y="${paddingTop - 5}" font-family="monospace" font-size="9" fill="#888888">${monthNames[month]}</text>`);
    }
  });

  const totalCols = Math.ceil((sortedDates.length + startDayOfWeek) / 7);
  const svgWidth = paddingLeft + totalCols * weekSpacing + 10;
  const svgHeight = paddingTop + 7 * weekSpacing + 20;

  // Day labels (Mon, Wed, Fri)
  const dayLabels = `
    <text x="5" y="${paddingTop + 1 * weekSpacing + 8}" font-family="monospace" font-size="9" fill="#888888">Mon</text>
    <text x="5" y="${paddingTop + 3 * weekSpacing + 8}" font-family="monospace" font-size="9" fill="#888888">Wed</text>
    <text x="5" y="${paddingTop + 5 * weekSpacing + 8}" font-family="monospace" font-size="9" fill="#888888">Fri</text>
  `;

  // Legend
  const legendX = svgWidth - 120;
  const legendY = svgHeight - 12;
  const legend = `
    <g transform="translate(${legendX}, ${legendY})">
      <text x="-25" y="8" font-family="monospace" font-size="9" fill="#888888">Less</text>
      <rect width="8" height="8" x="5" y="0" fill="${colors[0]}" rx="1" ry="1"></rect>
      <rect width="8" height="8" x="17" y="0" fill="${colors[1]}" rx="1" ry="1"></rect>
      <rect width="8" height="8" x="29" y="0" fill="${colors[2]}" rx="1" ry="1"></rect>
      <rect width="8" height="8" x="41" y="0" fill="${colors[3]}" rx="1" ry="1"></rect>
      <rect width="8" height="8" x="53" y="0" fill="${colors[4]}" rx="1" ry="1"></rect>
      <text x="67" y="8" font-family="monospace" font-size="9" fill="#888888">More</text>
    </g>
  `;

  return `<svg viewBox="0 0 ${svgWidth} ${svgHeight}" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
    <style>
      .day { transition: opacity 0.2s ease; cursor: pointer; }
      .day:hover { opacity: 0.7; }
    </style>
    ${monthLabels.join('\n')}
    ${dayLabels}
    ${rects.join('\n')}
    ${legend}
  </svg>`;
}

function generateFallbackSvg() {
  // Return an empty/simple grid showing 53 columns of level 0
  const daysMap = {};
  const today = new Date();
  for (let i = 365; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 24 * 60 * 60 * 1000);
    const dateStr = d.toISOString().split('T')[0];
    daysMap[dateStr] = 0;
  }
  return generateContributionsSvg(daysMap);
}

// ----------------------------------------------------
// Coding Heatmap & Stats (LeetCode + Codeforces + CodeChef)
// ----------------------------------------------------

const CODING_USERNAMES = {
  leetcode: 'Rahul_19_08',
  codeforces: 'prasoon_rahul',
  codechef: 'silent_code08'
};

// Cache to avoid hammering 3rd party APIs on every request
const codingCache = {
  heatmap: { data: null, fetchedAt: 0 },
  stats:   { data: null, fetchedAt: 0 }
};
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

// ---- LeetCode: submission calendar via GraphQL ----
async function fetchLeetcodeActivity() {
  const query = `
    query getUserProfile($username: String!) {
      matchedUser(username: $username) {
        submissionCalendar
        userCalendar { streak totalActiveDays submissionCalendar }
        submitStats { acSubmissionNum { difficulty count } }
        profile { ranking }
      }
    }
  `;
  const resp = await axios.post(
    'https://leetcode.com/graphql',
    { query, variables: { username: CODING_USERNAMES.leetcode } },
    {
      headers: {
        'Content-Type': 'application/json',
        'Referer': 'https://leetcode.com',
        'User-Agent': 'Mozilla/5.0'
      },
      timeout: 10000
    }
  );
  const user = resp.data?.data?.matchedUser;
  if (!user) throw new Error('LeetCode user not found');

  // submissionCalendar is a JSON string: { "timestamp": count, ... }
  const calendar = JSON.parse(user.userCalendar?.submissionCalendar || user.submissionCalendar || '{}');
  const activity = {}; // date string -> count
  for (const [ts, count] of Object.entries(calendar)) {
    const date = new Date(parseInt(ts, 10) * 1000).toISOString().split('T')[0];
    activity[date] = (activity[date] || 0) + count;
  }

  const acStats = user.submitStats?.acSubmissionNum || [];
  const totalSolved = acStats.find(s => s.difficulty === 'All')?.count || 0;
  const ranking = user.profile?.ranking || 0;

  return {
    activity,
    stats: { platform: 'LeetCode', solved: totalSolved, ranking },
    calendar: {
      counts: calendar,
      streak: user.userCalendar?.streak,
      totalActiveDays: user.userCalendar?.totalActiveDays
    }
  };
}

let leetcodeCalendar;
let leetcodeCalendarRequest;

app.get('/api/leetcode', async (req, res) => {
  try {
    if (!leetcodeCalendar || Date.now() - leetcodeCalendar.fetchedAt >= 5 * 60 * 1000) {
      leetcodeCalendarRequest ??= fetchLeetcodeActivity().then(({ calendar, stats }) => {
        if (![calendar.streak, calendar.totalActiveDays, stats.solved].every(Number.isSafeInteger)) {
          throw new Error('Incomplete LeetCode calendar');
        }
        return { ...calendar, solved: stats.solved, fetchedAt: Date.now() };
      }).finally(() => { leetcodeCalendarRequest = null; });
      leetcodeCalendar = await leetcodeCalendarRequest;
    }
    res.set('Cache-Control', 'no-store').json(leetcodeCalendar);
  } catch (error) {
    console.error('LeetCode calendar unavailable:', error.message);
    res.status(503).json({ error: 'LeetCode unavailable' });
  }
});

// ---- Codeforces: submissions API ----
async function fetchCodeforcesActivity() {
  const [submissionsResp, infoResp] = await Promise.all([
    axios.get(`https://codeforces.com/api/user.status?handle=${CODING_USERNAMES.codeforces}&from=1&count=10000`, {
      timeout: 10000
    }),
    axios.get(`https://codeforces.com/api/user.info?handles=${CODING_USERNAMES.codeforces}`, {
      timeout: 10000
    })
  ]);

  const submissions = submissionsResp.data?.result || [];
  const activity = {};
  const seenProblems = new Set();

  for (const sub of submissions) {
    const date = new Date(sub.creationTimeSeconds * 1000).toISOString().split('T')[0];
    activity[date] = (activity[date] || 0) + 1;
    if (sub.verdict === 'OK') {
      seenProblems.add(`${sub.problem.contestId}-${sub.problem.index}`);
    }
  }

  const userInfo = infoResp.data?.result?.[0] || {};
  return {
    activity,
    stats: {
      platform: 'Codeforces',
      rating: userInfo.rating || 0,
      maxRating: userInfo.maxRating || 0,
      rank: userInfo.rank || 'unrated',
      solved: seenProblems.size
    }
  };
}

// ---- CodeChef: scrape profile page ----
async function fetchCodechefActivity() {
  const resp = await axios.get(`https://www.codechef.com/users/${CODING_USERNAMES.codechef}`, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9'
    },
    timeout: 12000
  });

  const $ = cheerio.load(resp.data);
  const activity = {};

  // CodeChef heatmap uses calendar-heatmap data in a script tag as JSON
  // Look for the submission heatmap data embedded in the page
  $('script').each((_, el) => {
    const src = $(el).html() || '';
    // Look for date-keyed submission data patterns
    const match = src.match(/var\s+submissionsCalendar\s*=\s*(\{[^;]+\})/);
    if (match) {
      try {
        const raw = JSON.parse(match[1]);
        for (const [dateStr, count] of Object.entries(raw)) {
          activity[dateStr] = (activity[dateStr] || 0) + parseInt(count, 10);
        }
      } catch (_e) { /* ignore parse errors */ }
    }
  });

  // Parse stats from the profile page
  const ratingText = $('.rating-number').first().text().trim();
  const rating = parseInt(ratingText, 10) || 0;
  const starsText = $('.user-country-rank').text().trim();
  const solvedText = $('section.rating-data-section.problems-solved h3').first().text().trim();
  const solvedMatch = solvedText.match(/(\d+)/);
  const solved = solvedMatch ? parseInt(solvedMatch[1], 10) : 0;

  // Fallback: parse total problems solved from "Total Problems Solved:" text
  let totalSolved = solved;
  $('*').each((_, el) => {
    const txt = $(el).children().length === 0 ? $(el).text() : '';
    if (txt.includes('Total Problems Solved:')) {
      const m = txt.match(/Total Problems Solved:\s*(\d+)/);
      if (m) totalSolved = parseInt(m[1], 10);
    }
  });

  return {
    activity,
    stats: { platform: 'CodeChef', rating, solved: totalSolved }
  };
}

// ---- Merge activity maps into level-based heatmap ----
function mergeActivityToLevels(activityMaps) {
  // Combine all counts by date
  const combined = {};
  for (const map of activityMaps) {
    for (const [date, count] of Object.entries(map)) {
      combined[date] = (combined[date] || 0) + count;
    }
  }

  // Determine thresholds from data (percentile-based)
  const counts = Object.values(combined).filter(c => c > 0).sort((a, b) => a - b);
  const p25 = counts[Math.floor(counts.length * 0.25)] || 1;
  const p50 = counts[Math.floor(counts.length * 0.5)]  || 2;
  const p75 = counts[Math.floor(counts.length * 0.75)] || 4;

  // Fill all dates for the last 365 days
  const levels = {};
  const today = new Date();
  for (let i = 365; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 24 * 60 * 60 * 1000);
    const dateStr = d.toISOString().split('T')[0];
    const count = combined[dateStr] || 0;
    let level = 0;
    if (count > 0)        level = 1;
    if (count >= p25)     level = 2;
    if (count >= p50)     level = 3;
    if (count >= p75)     level = 4;
    levels[dateStr] = level;
  }

  return levels;
}

// GET /api/v1/coding-heatmap
app.get('/api/v1/coding-heatmap', async (req, res) => {
  const now = Date.now();
  if (codingCache.heatmap.data && (now - codingCache.heatmap.fetchedAt) < CACHE_TTL_MS) {
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.send(codingCache.heatmap.data);
  }

  try {
    const results = await Promise.allSettled([
      fetchLeetcodeActivity(),
      fetchCodeforcesActivity(),
      fetchCodechefActivity()
    ]);

    const activityMaps = [];
    for (const result of results) {
      if (result.status === 'fulfilled') {
        activityMaps.push(result.value.activity);
      } else {
        console.warn('Coding platform fetch failed:', result.reason?.message);
      }
    }

    if (activityMaps.length === 0) throw new Error('All platform fetches failed');

    const levelMap = mergeActivityToLevels(activityMaps);
    const svg = generateContributionsSvg(levelMap);

    codingCache.heatmap = { data: svg, fetchedAt: now };

    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.send(svg);

  } catch (err) {
    console.error('Error building coding heatmap:', err);
    const fallback = generateFallbackSvg();
    res.setHeader('Content-Type', 'image/svg+xml');
    return res.send(fallback);
  }
});

// GET /api/v1/coding-stats
app.get('/api/v1/coding-stats', async (req, res) => {
  const now = Date.now();
  if (codingCache.stats.data && (now - codingCache.stats.fetchedAt) < CACHE_TTL_MS) {
    return res.json(codingCache.stats.data);
  }

  const results = await Promise.allSettled([
    fetchLeetcodeActivity(),
    fetchCodeforcesActivity(),
    fetchCodechefActivity()
  ]);

  const stats = [];
  const labels = ['leetcode', 'codeforces', 'codechef'];

  results.forEach((result, i) => {
    if (result.status === 'fulfilled') {
      stats.push({ ...result.value.stats, ok: true });
    } else {
      stats.push({ platform: labels[i], ok: false, error: result.reason?.message });
    }
  });

  const payload = { platforms: stats, fetchedAt: new Date().toISOString() };
  codingCache.stats = { data: payload, fetchedAt: now };

  return res.json(payload);
});

// Start Server
app.listen(PORT, () => {
  console.log(`Portfolio server running on port ${PORT}`);
});
