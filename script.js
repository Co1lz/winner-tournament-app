/* =========================================================
   Winner — Tournament Manager PWA
   Clean Vanilla JavaScript (Zero Dependencies)
   ========================================================= */

(() => {
  'use strict';

  const STORAGE_KEY = 'winner_pwa_state_v1';

  const TEAM_PALETTE = [
    '#3b82f6', '#ef4444', '#22c55e', '#f59e0b',
    '#a855f7', '#06b6d4', '#ec4899', '#84cc16',
    '#f97316', '#6366f1', '#14b8a6', '#e11d48',
    '#0ea5e9', '#eab308', '#8b5cf6', '#10b981'
  ];

  // App State
  let state = {
    tournaments: [],
    activeTournamentId: null
  };

  let activeTab = 'home';
  let selectedRoundFilter = 'all';
  let pendingConfirmCallback = null;
  let toastTimer = null;

  // =========================================================
  // Utility Helpers
  // =========================================================

  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function deriveShortCode(name, fallbackIdx = 1) {
    const cleaned = String(name || '').trim().replace(/[^a-zA-Z0-9\s]/g, '');
    if (!cleaned) return `T${String(fallbackIdx).padStart(2, '0')}`;
    const words = cleaned.split(/\s+/).filter(Boolean);
    if (words.length >= 3) {
      return (words[0][0] + words[1][0] + words[2][0]).toUpperCase();
    }
    if (words.length === 2) {
      return (words[0].slice(0, 2) + words[1][0]).toUpperCase();
    }
    return words[0].slice(0, 3).toUpperCase();
  }

  function clampInt(val, min, max) {
    const n = parseInt(val, 10);
    if (Number.isNaN(n)) return min;
    return Math.max(min, Math.min(max, n));
  }

  function showToast(message, isError = false) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.toggle('toast-error', isError);
    toast.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove('show');
    }, 2600);
  }

  // =========================================================
  // Persistence (LocalStorage)
  // =========================================================

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.tournaments)) {
        state.tournaments = parsed.tournaments;
        state.activeTournamentId = parsed.activeTournamentId || (parsed.tournaments[0]?.id ?? null);
        if (state.activeTournamentId && !state.tournaments.some((t) => t.id === state.activeTournamentId)) {
          state.activeTournamentId = state.tournaments[0]?.id ?? null;
        }
      }
    } catch {
      state = { tournaments: [], activeTournamentId: null };
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      showToast('Unable to save to browser storage.', true);
    }
  }

  function getActiveTournament() {
    if (!state.activeTournamentId) return state.tournaments[0] || null;
    return state.tournaments.find((t) => t.id === state.activeTournamentId) || state.tournaments[0] || null;
  }

  function getTeamMap(tournament) {
    const map = new Map();
    if (!tournament) return map;
    for (const team of tournament.teams) {
      map.set(team.id, team);
    }
    return map;
  }

  // =========================================================
  // Fixture Generators
  // =========================================================

  function generateLeagueFixtures(teams, legs = 1) {
    const list = teams.map((t) => t.id);
    const hasBye = list.length % 2 !== 0;
    if (hasBye) list.push(null);

    const n = list.length;
    const totalRoundsSingle = n - 1;
    const half = n / 2;
    const firstLegMatches = [];

    const rotating = list.slice(1);
    const fixed = list[0];

    for (let r = 0; r < totalRoundsSingle; r++) {
      const roundNum = r + 1;
      const roundOrder = [fixed, ...rotating];

      for (let i = 0; i < half; i++) {
        let homeId = roundOrder[i];
        let awayId = roundOrder[n - 1 - i];
        if (!homeId || !awayId) continue;

        // Alternate home/away for fairness
        if ((r + i) % 2 === 1) {
          [homeId, awayId] = [awayId, homeId];
        }

        firstLegMatches.push({
          id: uid('m'),
          round: roundNum,
          roundName: `Matchday ${roundNum}`,
          homeTeamId: homeId,
          awayTeamId: awayId,
          homeScore: null,
          awayScore: null,
          completed: false,
          notes: '',
          penaltyWinner: null
        });
      }

      // Rotate clockwise
      rotating.unshift(rotating.pop());
    }

    if (legs === 2) {
      const secondLegMatches = firstLegMatches.map((m) => {
        const nextRound = m.round + totalRoundsSingle;
        return {
          id: uid('m'),
          round: nextRound,
          roundName: `Matchday ${nextRound}`,
          homeTeamId: m.awayTeamId,
          awayTeamId: m.homeTeamId,
          homeScore: null,
          awayScore: null,
          completed: false,
          notes: '',
          penaltyWinner: null
        };
      });
      return [...firstLegMatches, ...secondLegMatches];
    }

    return firstLegMatches;
  }

  function getKnockoutRoundName(matchesInRound) {
    if (matchesInRound === 1) return 'Final';
    if (matchesInRound === 2) return 'Semi-Finals';
    if (matchesInRound === 4) return 'Quarter-Finals';
    if (matchesInRound === 8) return 'Round of 16';
    return `Round of ${matchesInRound * 2}`;
  }

  function generateKnockoutFixtures(teams) {
    const count = teams.length;
    let bracketSize = 2;
    while (bracketSize < count) bracketSize *= 2;

    const totalRounds = Math.log2(bracketSize);
    const matchesByRound = [];

    // Create empty bracket skeleton
    for (let r = 1; r <= totalRounds; r++) {
      const matchesInRound = bracketSize / Math.pow(2, r);
      const roundName = getKnockoutRoundName(matchesInRound);
      const roundMatches = [];

      for (let i = 0; i < matchesInRound; i++) {
        roundMatches.push({
          id: uid('m'),
          round: r,
          roundName,
          bracketIndex: i,
          homeTeamId: null,
          awayTeamId: null,
          homeScore: null,
          awayScore: null,
          completed: false,
          isBye: false,
          notes: '',
          penaltyWinner: null,
          nextMatchId: null,
          nextSlot: null
        });
      }
      matchesByRound.push(roundMatches);
    }

    // Link each match to its next-round match
    for (let r = 0; r < totalRounds - 1; r++) {
      const currentRound = matchesByRound[r];
      const nextRound = matchesByRound[r + 1];
      currentRound.forEach((m, idx) => {
        const target = nextRound[Math.floor(idx / 2)];
        m.nextMatchId = target.id;
        m.nextSlot = idx % 2 === 0 ? 'homeTeamId' : 'awayTeamId';
      });
    }

    // Seed round 1 teams (spread byes evenly across matchups)
    const firstRound = matchesByRound[0];
    const teamIds = teams.map((t) => t.id);
    const numMatchesR1 = firstRound.length;

    // Assign first team to every match's home slot, then fill away slots
    for (let i = 0; i < numMatchesR1; i++) {
      if (teamIds[i]) firstRound[i].homeTeamId = teamIds[i];
    }
    for (let i = 0; i < numMatchesR1; i++) {
      if (teamIds[numMatchesR1 + i]) firstRound[i].awayTeamId = teamIds[numMatchesR1 + i];
    }

    const allMatches = matchesByRound.flat();

    // Auto-advance round 1 byes
    for (const m of firstRound) {
      if (m.homeTeamId && !m.awayTeamId) {
        m.isBye = true;
        m.completed = true;
        if (m.nextMatchId && m.nextSlot) {
          const next = allMatches.find((x) => x.id === m.nextMatchId);
          if (next) next[m.nextSlot] = m.homeTeamId;
        }
      }
    }

    return allMatches;
  }

  function getMatchWinnerId(match) {
    if (!match || !match.completed) return null;
    if (match.isBye) return match.homeTeamId || match.awayTeamId || null;
    if (match.homeScore === null || match.awayScore === null) return null;
    if (match.homeScore > match.awayScore) return match.homeTeamId;
    if (match.awayScore > match.homeScore) return match.awayTeamId;
    if (match.penaltyWinner === 'home') return match.homeTeamId;
    if (match.penaltyWinner === 'away') return match.awayTeamId;
    return null;
  }

  function clearDownstreamKnockout(tournament, matchId, slotKey) {
    const nextMatch = tournament.matches.find((m) => m.id === matchId);
    if (!nextMatch) return;
    const prevTeam = nextMatch[slotKey];
    nextMatch[slotKey] = null;

    if (prevTeam !== null || nextMatch.completed) {
      nextMatch.homeScore = null;
      nextMatch.awayScore = null;
      nextMatch.completed = false;
      nextMatch.penaltyWinner = null;
      if (nextMatch.nextMatchId && nextMatch.nextSlot) {
        clearDownstreamKnockout(tournament, nextMatch.nextMatchId, nextMatch.nextSlot);
      }
    }
  }

  function propagateKnockoutWinner(tournament, match) {
    if (tournament.format !== 'knockout' || !match.nextMatchId || !match.nextSlot) return;
    const nextMatch = tournament.matches.find((m) => m.id === match.nextMatchId);
    if (!nextMatch) return;

    const winnerId = getMatchWinnerId(match);
    const currentInSlot = nextMatch[match.nextSlot];

    if (currentInSlot !== winnerId) {
      // If slot changed, reset downstream matches so bracket stays consistent
      if (currentInSlot !== null) {
        clearDownstreamKnockout(tournament, nextMatch.id, match.nextSlot);
      }
      nextMatch[match.nextSlot] = winnerId;
    }
  }

  // =========================================================
  // Standings Calculation
  // =========================================================

  function computeStandings(tournament) {
    const statsMap = new Map();

    for (const team of tournament.teams) {
      statsMap.set(team.id, {
        team,
        p: 0,
        w: 0,
        d: 0,
        l: 0,
        gf: 0,
        ga: 0,
        gd: 0,
        pts: 0
      });
    }

    for (const match of tournament.matches) {
      if (!match.completed || match.isBye) continue;
      if (!match.homeTeamId || !match.awayTeamId) continue;
      if (match.homeScore === null || match.awayScore === null) continue;

      const home = statsMap.get(match.homeTeamId);
      const away = statsMap.get(match.awayTeamId);
      if (!home || !away) continue;

      const hs = Number(match.homeScore);
      const as = Number(match.awayScore);

      home.p += 1;
      away.p += 1;
      home.gf += hs;
      home.ga += as;
      away.gf += as;
      away.ga += hs;

      if (hs > as) {
        home.w += 1;
        home.pts += 3;
        away.l += 1;
      } else if (as > hs) {
        away.w += 1;
        away.pts += 3;
        home.l += 1;
      } else {
        home.d += 1;
        away.d += 1;
        home.pts += 1;
        away.pts += 1;
      }
    }

    const rows = Array.from(statsMap.values()).map((r) => {
      r.gd = r.gf - r.ga;
      return r;
    });

    rows.sort((a, b) => {
      if (b.pts !== a.pts) return b.pts - a.pts;
      if (b.gd !== a.gd) return b.gd - a.gd;
      if (b.gf !== a.gf) return b.gf - a.gf;
      if (b.w !== a.w) return b.w - a.w;
      return a.team.name.localeCompare(b.team.name);
    });

    return rows;
  }

  function getPlayableMatchCounts(tournament) {
    const playable = tournament.matches.filter((m) => !m.isBye);
    const completed = playable.filter((m) => m.completed);
    return { total: playable.length, completed: completed.length };
  }

  // =========================================================
  // Navigation & Rendering
  // =========================================================

  function switchTab(tabName) {
    activeTab = tabName;

    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.dataset.panel === tabName);
    });

    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });

    renderAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderHeader() {
    const active = getActiveTournament();
    const pill = document.getElementById('headerTournamentPill');
    const nameEl = document.getElementById('headerTournamentName');

    if (active) {
      pill.hidden = false;
      nameEl.textContent = active.name;
    } else {
      pill.hidden = true;
    }
  }

  function renderHome() {
    const summaryEl = document.getElementById('homeActiveSummary');
    const listEl = document.getElementById('homeTournamentList');
    const active = getActiveTournament();

    if (state.tournaments.length === 0) {
      summaryEl.innerHTML = '';
      listEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">
            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/>
              <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/>
              <path d="M4 22h16"/>
              <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>
              <path d="M12 15v7"/>
            </svg>
          </div>
          <h2 class="empty-title">No Tournaments Yet</h2>
          <p class="empty-desc">Create your first league or knockout competition to generate fixtures and live standings automatically.</p>
          <button type="button" class="btn btn-primary" data-action="open-create">Create Tournament</button>
        </div>
      `;
      return;
    }

    if (active) {
      const counts = getPlayableMatchCounts(active);
      const pct = counts.total > 0 ? Math.round((counts.completed / counts.total) * 100) : 0;
      const formatLabel = active.format === 'league'
        ? (active.legs === 2 ? 'League · Home & Away' : 'League · Round-Robin')
        : 'Knockout Bracket';

      summaryEl.innerHTML = `
        <div class="hero-card">
          <div class="hero-top">
            <div>
              <span class="hero-eyebrow">Active Competition</span>
              <h2 class="hero-title">${escapeHtml(active.name)}</h2>
              <div class="hero-badges">
                <span class="badge badge-blue">${escapeHtml(active.sport)}</span>
                <span class="badge">${escapeHtml(formatLabel)}</span>
                <span class="badge">${active.teams.length} Teams</span>
              </div>
            </div>
          </div>

          <div class="progress-wrap">
            <div class="progress-meta">
              <span>${counts.completed} of ${counts.total} matches completed</span>
              <span>${pct}%</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width: ${pct}%"></div>
            </div>
          </div>

          <div class="hero-actions">
            <button type="button" class="btn btn-primary" data-action="go-fixtures">Fixtures</button>
            <button type="button" class="btn btn-secondary" data-action="go-standings">${active.format === 'knockout' ? 'Bracket' : 'Standings'}</button>
            <button type="button" class="btn btn-secondary" data-action="edit-teams" data-id="${escapeHtml(active.id)}">Edit Teams</button>
            <button type="button" class="btn btn-ghost-danger" data-action="delete-tournament" data-id="${escapeHtml(active.id)}">Delete</button>
          </div>
        </div>
      `;
    } else {
      summaryEl.innerHTML = '';
    }

    const itemsHtml = state.tournaments.map((t) => {
      const isActive = active && t.id === active.id;
      const counts = getPlayableMatchCounts(t);
      const formatTag = t.format === 'league' ? 'League' : 'Knockout';

      return `
        <div class="tournament-item ${isActive ? 'is-active' : ''}" data-action="select-tournament" data-id="${escapeHtml(t.id)}" role="button" tabindex="0">
          <div class="tournament-item-info">
            <div class="tournament-item-title-row">
              <span class="tournament-item-name">${escapeHtml(t.name)}</span>
              ${isActive ? '<span class="badge badge-blue">Active</span>' : ''}
            </div>
            <div class="tournament-item-meta">
              ${escapeHtml(t.sport)} &middot; ${formatTag} &middot; ${t.teams.length} Teams &middot; ${counts.completed}/${counts.total} Played
            </div>
          </div>
          <div class="tournament-item-actions">
            <button type="button" class="icon-btn" data-action="edit-teams" data-id="${escapeHtml(t.id)}" aria-label="Edit ${escapeHtml(t.name)}" title="Edit Teams">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
            <button type="button" class="icon-btn danger" data-action="delete-tournament" data-id="${escapeHtml(t.id)}" aria-label="Delete ${escapeHtml(t.name)}" title="Delete Tournament">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
            </button>
          </div>
        </div>
      `;
    }).join('');

    listEl.innerHTML = `
      <div class="list-heading">Saved Tournaments (${state.tournaments.length})</div>
      <div class="tournament-grid">${itemsHtml}</div>
    `;
  }

  function renderFixtures() {
    const filtersEl = document.getElementById('fixturesRoundFilters');
    const containerEl = document.getElementById('fixturesContainer');
    const subtitleEl = document.getElementById('fixturesSubtitle');
    const active = getActiveTournament();

    if (!active) {
      subtitleEl.textContent = 'Create a tournament first to view matches.';
      filtersEl.innerHTML = '';
      containerEl.innerHTML = `
        <div class="empty-state">
          <h2 class="empty-title">No Active Tournament</h2>
          <p class="empty-desc">Create or select a tournament on the Home tab to generate fixtures.</p>
          <button type="button" class="btn btn-primary" data-action="open-create">New Tournament</button>
        </div>
      `;
      return;
    }

    subtitleEl.textContent = `${active.name} · Tap any match to enter or edit scores.`;

    const teamMap = getTeamMap(active);
    const visibleMatches = active.matches.filter((m) => !m.isBye);

    // Group by round
    const roundsMap = new Map();
    for (const m of visibleMatches) {
      if (!roundsMap.has(m.round)) {
        roundsMap.set(m.round, { round: m.round, name: m.roundName, matches: [] });
      }
      roundsMap.get(m.round).matches.push(m);
    }

    const rounds = Array.from(roundsMap.values()).sort((a, b) => a.round - b.round);

    // Reset filter if invalid for current tournament
    if (selectedRoundFilter !== 'all' && !rounds.some((r) => String(r.round) === String(selectedRoundFilter))) {
      selectedRoundFilter = 'all';
    }

    // Filter chips
    const chipsHtml = [
      `<button type="button" class="filter-chip ${selectedRoundFilter === 'all' ? 'active' : ''}" data-round-filter="all">All Rounds</button>`,
      ...rounds.map((r) => {
        const shortLabel = active.format === 'league' ? `MD ${r.round}` : r.name;
        const isActive = String(selectedRoundFilter) === String(r.round);
        return `<button type="button" class="filter-chip ${isActive ? 'active' : ''}" data-round-filter="${r.round}">${escapeHtml(shortLabel)}</button>`;
      })
    ].join('');
    filtersEl.innerHTML = chipsHtml;

    const filteredRounds = selectedRoundFilter === 'all'
      ? rounds
      : rounds.filter((r) => String(r.round) === String(selectedRoundFilter));

    containerEl.innerHTML = filteredRounds.map((group) => {
      const doneInGroup = group.matches.filter((m) => m.completed).length;

      const cardsHtml = group.matches.map((m) => {
        const home = m.homeTeamId ? teamMap.get(m.homeTeamId) : null;
        const away = m.awayTeamId ? teamMap.get(m.awayTeamId) : null;
        const isPlayable = Boolean(home && away);
        const winnerId = getMatchWinnerId(m);

        const homeClass = m.completed && winnerId
          ? (winnerId === m.homeTeamId ? 'is-winner' : 'is-loser')
          : '';
        const awayClass = m.completed && winnerId
          ? (winnerId === m.awayTeamId ? 'is-winner' : 'is-loser')
          : '';

        const scoreContent = m.completed
          ? `<span>${m.homeScore} - ${m.awayScore}</span><span class="match-score-sub">${m.penaltyWinner ? 'PEN' : 'FT'}</span>`
          : `<span class="match-vs-text">vs</span>`;

        const penNote = m.penaltyWinner
          ? `${m.penaltyWinner === 'home' ? home?.shortCode : away?.shortCode} won on pens`
          : '';
        const combinedNote = [penNote, m.notes].filter(Boolean).join(' · ');

        return `
          <button type="button" class="match-card ${m.completed ? 'is-completed' : ''}" data-open-score="${escapeHtml(m.id)}" ${isPlayable ? '' : 'disabled'}>
            <div class="match-row">
              <div class="match-team home ${homeClass}">
                <span class="match-team-name">${escapeHtml(home ? home.name : 'TBD')}</span>
                <span class="team-dot-badge" style="background:${escapeHtml(home ? home.color : '#27272a')}">${escapeHtml(home ? home.shortCode : '?')}</span>
              </div>

              <div class="match-score-pill">${scoreContent}</div>

              <div class="match-team away ${awayClass}">
                <span class="team-dot-badge" style="background:${escapeHtml(away ? away.color : '#27272a')}">${escapeHtml(away ? away.shortCode : '?')}</span>
                <span class="match-team-name">${escapeHtml(away ? away.name : 'TBD')}</span>
              </div>
            </div>
            ${combinedNote ? `<div class="match-note-line"><span class="match-note-text">${escapeHtml(combinedNote)}</span></div>` : ''}
          </button>
        `;
      }).join('');

      return `
        <div class="round-group">
          <div class="round-header">
            <h2 class="round-title">${escapeHtml(group.name)}</h2>
            <span class="round-count">${doneInGroup}/${group.matches.length} Played</span>
          </div>
          <div class="match-list">${cardsHtml}</div>
        </div>
      `;
    }).join('');
  }

  function renderStandings() {
    const titleEl = document.getElementById('standingsTitle');
    const subtitleEl = document.getElementById('standingsSubtitle');
    const containerEl = document.getElementById('standingsContainer');
    const active = getActiveTournament();

    if (!active) {
      titleEl.textContent = 'Standings';
      subtitleEl.textContent = 'Create a tournament to view live standings.';
      containerEl.innerHTML = `
        <div class="empty-state">
          <h2 class="empty-title">No Standings Available</h2>
          <p class="empty-desc">Create a tournament and log match scores to see the live standings table.</p>
          <button type="button" class="btn btn-primary" data-action="open-create">New Tournament</button>
        </div>
      `;
      return;
    }

    const counts = getPlayableMatchCounts(active);
    const totalGoals = active.matches.reduce((sum, m) => {
      if (!m.completed || m.isBye) return sum;
      return sum + (Number(m.homeScore) || 0) + (Number(m.awayScore) || 0);
    }, 0);
    const avgGoals = counts.completed > 0 ? (totalGoals / counts.completed).toFixed(1) : '0.0';

    const kpiHtml = `
      <div class="kpi-strip">
        <div class="kpi-card">
          <span class="kpi-val">${counts.completed}/${counts.total}</span>
          <span class="kpi-lbl">Played</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-val">${totalGoals}</span>
          <span class="kpi-lbl">Goals</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-val">${avgGoals}</span>
          <span class="kpi-lbl">Avg / Match</span>
        </div>
      </div>
    `;

    const rows = computeStandings(active);
    const bottomCount = rows.length >= 8 ? 2 : (rows.length >= 3 ? 1 : 0);

    const tableRowsHtml = rows.map((row, idx) => {
      const pos = idx + 1;
      let zoneClass = '';
      if (active.format === 'league') {
        if (pos === 1) zoneClass = 'zone-top';
        else if (bottomCount > 0 && pos > rows.length - bottomCount) zoneClass = 'zone-bottom';
      }

      const gdClass = row.gd > 0 ? 'gd-pos' : (row.gd < 0 ? 'gd-neg' : '');
      const gdLabel = row.gd > 0 ? `+${row.gd}` : `${row.gd}`;

      return `
        <tr class="${zoneClass}">
          <td class="col-pos">${pos}</td>
          <td class="col-team">
            <div class="standings-team-cell">
              <span class="standings-color-dot" style="background:${escapeHtml(row.team.color)}"></span>
              <span class="standings-team-name" title="${escapeHtml(row.team.name)}">${escapeHtml(row.team.name)}</span>
            </div>
          </td>
          <td>${row.p}</td>
          <td>${row.w}</td>
          <td>${row.d}</td>
          <td>${row.l}</td>
          <td>${row.gf}</td>
          <td>${row.ga}</td>
          <td class="${gdClass}">${gdLabel}</td>
          <td class="col-pts">${row.pts}</td>
        </tr>
      `;
    }).join('');

    const tableCardHtml = `
      <div class="table-card">
        <div class="table-scroll">
          <table class="standings-table" aria-label="Tournament Standings">
            <thead>
              <tr>
                <th class="col-pos">#</th>
                <th class="col-team">Team</th>
                <th>P</th>
                <th>W</th>
                <th>D</th>
                <th>L</th>
                <th>GF</th>
                <th>GA</th>
                <th>GD</th>
                <th class="col-pts">Pts</th>
              </tr>
            </thead>
            <tbody>${tableRowsHtml}</tbody>
          </table>
        </div>
        ${active.format === 'league' ? `
          <div class="table-legend">
            <span class="legend-item"><span class="legend-swatch top"></span>Top Position</span>
            <span class="legend-item"><span class="legend-swatch bottom"></span>Bottom Zone</span>
          </div>
        ` : ''}
      </div>
    `;

    if (active.format === 'knockout') {
      titleEl.textContent = 'Bracket & Stats';
      subtitleEl.textContent = `${active.name} · Tap any bracket match to update scores.`;

      const teamMap = getTeamMap(active);
      const maxRound = Math.max(...active.matches.map((m) => m.round));
      const finalMatch = active.matches.find((m) => m.round === maxRound);
      const championId = finalMatch ? getMatchWinnerId(finalMatch) : null;
      const champion = championId ? teamMap.get(championId) : null;

      const championHtml = champion ? `
        <div class="champion-banner">
          <div class="champion-label">Tournament Champion</div>
          <h2 class="champion-name">${escapeHtml(champion.name)}</h2>
        </div>
      ` : '';

      const cols = [];
      for (let r = 1; r <= maxRound; r++) {
        const rMatches = active.matches
          .filter((m) => m.round === r)
          .sort((a, b) => (a.bracketIndex ?? 0) - (b.bracketIndex ?? 0));

        const slotsHtml = rMatches.map((m) => {
          const home = m.homeTeamId ? teamMap.get(m.homeTeamId) : null;
          const away = m.awayTeamId ? teamMap.get(m.awayTeamId) : null;
          const winnerId = getMatchWinnerId(m);
          const clickable = Boolean(home && away && !m.isBye);

          return `
            <div class="bracket-match" ${clickable ? `data-open-score="${escapeHtml(m.id)}" role="button" tabindex="0"` : ''}>
              <div class="bracket-team-row ${winnerId && winnerId === m.homeTeamId ? 'winner' : ''}">
                <div class="bracket-team-left">
                  <span class="standings-color-dot" style="background:${escapeHtml(home ? home.color : '#3f3f46')}"></span>
                  <span class="bracket-team-name">${escapeHtml(home ? home.name : (m.isBye ? 'BYE' : 'TBD'))}</span>
                </div>
                <span class="bracket-score">${m.completed && !m.isBye ? m.homeScore : (m.isBye && home ? 'BYE' : '–')}</span>
              </div>
              <div class="bracket-team-row ${winnerId && winnerId === m.awayTeamId ? 'winner' : ''}">
                <div class="bracket-team-left">
                  <span class="standings-color-dot" style="background:${escapeHtml(away ? away.color : '#3f3f46')}"></span>
                  <span class="bracket-team-name">${escapeHtml(away ? away.name : (m.isBye ? 'BYE' : 'TBD'))}</span>
                </div>
                <span class="bracket-score">${m.completed && !m.isBye ? m.awayScore : '–'}</span>
              </div>
            </div>
          `;
        }).join('');

        cols.push(`
          <div class="bracket-col">
            <div class="bracket-col-title">${escapeHtml(rMatches[0]?.roundName || `Round ${r}`)}</div>
            <div class="bracket-slots">${slotsHtml}</div>
          </div>
        `);
      }

      containerEl.innerHTML = `
        ${championHtml}
        ${kpiHtml}
        <div class="bracket-scroll">
          <div class="bracket-grid">${cols.join('')}</div>
        </div>
        <div class="list-heading">Team Statistics</div>
        ${tableCardHtml}
      `;
      return;
    }

    titleEl.textContent = 'Standings';
    subtitleEl.textContent = `${active.name} · Sorted by Pts, GD, then GF.`;
    containerEl.innerHTML = `${kpiHtml}${tableCardHtml}`;
  }

  function renderSettings() {
    const tCount = state.tournaments.length;
    const mCount = state.tournaments.reduce(
      (sum, t) => sum + t.matches.filter((m) => m.completed && !m.isBye).length,
      0
    );
    const teamCount = state.tournaments.reduce((sum, t) => sum + t.teams.length, 0);

    document.getElementById('statTournaments').textContent = String(tCount);
    document.getElementById('statMatches').textContent = String(mCount);
    document.getElementById('statTeams').textContent = String(teamCount);
  }

  function renderAll() {
    renderHeader();
    renderHome();
    renderFixtures();
    renderStandings();
    renderSettings();
  }

  // =========================================================
  // Modal Controls
  // =========================================================

  function openModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.add('open');
    el.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove('open');
    el.setAttribute('aria-hidden', 'true');
    if (!document.querySelector('.modal-backdrop.open')) {
      document.body.style.overflow = '';
    }
  }

  function showConfirm(title, message, okLabel, onConfirm) {
    document.getElementById('confirmTitle').textContent = title;
    document.getElementById('confirmMessage').textContent = message;
    document.getElementById('confirmOkBtn').textContent = okLabel || 'Confirm';
    pendingConfirmCallback = onConfirm;
    openModal('confirmModal');
  }

  // =========================================================
  // Create Tournament Flow
  // =========================================================

  function buildTeamBuilderRows(count) {
    const container = document.getElementById('teamBuilderList');
    const existing = Array.from(container.querySelectorAll('.team-builder-row')).map((row) => ({
      color: row.querySelector('.color-swatch-input').value,
      name: row.querySelector('.team-name-input').value,
      code: row.querySelector('.team-code-input').value,
      codeEdited: row.querySelector('.team-code-input').dataset.edited === 'true'
    }));

    const safeCount = clampInt(count, 2, 16);
    container.innerHTML = '';

    for (let i = 0; i < safeCount; i++) {
      const prev = existing[i];
      const defaultName = `Team ${i + 1}`;
      const nameVal = prev ? prev.name : defaultName;
      const codeVal = prev ? prev.code : deriveShortCode(nameVal, i + 1);
      const colorVal = prev ? prev.color : TEAM_PALETTE[i % TEAM_PALETTE.length];
      const editedFlag = prev && prev.codeEdited ? 'true' : 'false';

      const row = document.createElement('div');
      row.className = 'team-builder-row';
      row.innerHTML = `
        <input type="color" class="color-swatch-input" value="${escapeHtml(colorVal)}" aria-label="Team ${i + 1} color">
        <input type="text" class="form-input team-name-input" value="${escapeHtml(nameVal)}" placeholder="Team ${i + 1} name" maxlength="28" required>
        <input type="text" class="form-input team-code-input" value="${escapeHtml(codeVal)}" data-edited="${editedFlag}" maxlength="3" placeholder="COD" aria-label="Team ${i + 1} short code">
      `;

      const nameInput = row.querySelector('.team-name-input');
      const codeInput = row.querySelector('.team-code-input');

      nameInput.addEventListener('input', () => {
        if (codeInput.dataset.edited !== 'true') {
          codeInput.value = deriveShortCode(nameInput.value, i + 1);
        }
      });

      codeInput.addEventListener('input', () => {
        codeInput.dataset.edited = codeInput.value.trim() ? 'true' : 'false';
      });

      container.appendChild(row);
    }
  }

  function openCreateTournamentModal() {
    const form = document.getElementById('createTournamentForm');
    form.reset();
    document.getElementById('teamCountInput').value = '4';
    document.getElementById('tournamentFormatInput').value = 'league';
    document.getElementById('tournamentLegsInput').value = '1';
    document.getElementById('leagueLegsGroup').hidden = false;

    document.querySelectorAll('[data-format]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.format === 'league');
    });
    document.querySelectorAll('[data-legs]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.legs === '1');
    });

    document.getElementById('teamBuilderList').innerHTML = '';
    buildTeamBuilderRows(4);
    openModal('createTournamentModal');
    setTimeout(() => document.getElementById('tournamentNameInput').focus(), 120);
  }

  function handleCreateTournamentSubmit(e) {
    e.preventDefault();

    const name = document.getElementById('tournamentNameInput').value.trim();
    const sport = document.getElementById('tournamentSportSelect').value;
    const format = document.getElementById('tournamentFormatInput').value;
    const legs = clampInt(document.getElementById('tournamentLegsInput').value, 1, 2);

    if (!name) {
      showToast('Please enter a tournament name.', true);
      return;
    }

    const rows = Array.from(document.querySelectorAll('#teamBuilderList .team-builder-row'));
    if (rows.length < 2) {
      showToast('Add at least 2 teams.', true);
      return;
    }

    const teams = rows.map((row, idx) => {
      const teamName = row.querySelector('.team-name-input').value.trim() || `Team ${idx + 1}`;
      const rawCode = row.querySelector('.team-code-input').value.trim().toUpperCase();
      const shortCode = (rawCode || deriveShortCode(teamName, idx + 1)).slice(0, 3);
      const color = row.querySelector('.color-swatch-input').value || TEAM_PALETTE[idx % TEAM_PALETTE.length];
      return {
        id: uid('t'),
        name: teamName,
        shortCode,
        color
      };
    });

    const matches = format === 'league'
      ? generateLeagueFixtures(teams, legs)
      : generateKnockoutFixtures(teams);

    const tournament = {
      id: uid('trn'),
      name,
      sport,
      format,
      legs: format === 'league' ? legs : 1,
      createdAt: new Date().toISOString(),
      teams,
      matches
    };

    state.tournaments.unshift(tournament);
    state.activeTournamentId = tournament.id;
    selectedRoundFilter = 'all';
    saveState();
    closeModal('createTournamentModal');
    renderAll();
    showToast(`Created "${tournament.name}"`);
  }

  // =========================================================
  // Edit Teams Modal
  // =========================================================

  let editingTournamentId = null;

  function openEditTeamsModal(tournamentId) {
    const tournament = state.tournaments.find((t) => t.id === tournamentId);
    if (!tournament) return;

    editingTournamentId = tournament.id;
    document.getElementById('editTournamentNameInput').value = tournament.name;
    const list = document.getElementById('editTeamsList');
    list.innerHTML = '';

    tournament.teams.forEach((team, idx) => {
      const row = document.createElement('div');
      row.className = 'team-builder-row';
      row.dataset.teamId = team.id;
      row.innerHTML = `
        <input type="color" class="color-swatch-input" value="${escapeHtml(team.color)}" aria-label="Team ${idx + 1} color">
        <input type="text" class="form-input team-name-input" value="${escapeHtml(team.name)}" maxlength="28" required>
        <input type="text" class="form-input team-code-input" value="${escapeHtml(team.shortCode)}" maxlength="3" required>
      `;
      list.appendChild(row);
    });

    openModal('editTeamsModal');
  }

  function handleEditTeamsSubmit(e) {
    e.preventDefault();
    const tournament = state.tournaments.find((t) => t.id === editingTournamentId);
    if (!tournament) return;

    const newName = document.getElementById('editTournamentNameInput').value.trim();
    if (newName) tournament.name = newName;

    const rows = Array.from(document.querySelectorAll('#editTeamsList .team-builder-row'));
    for (const row of rows) {
      const team = tournament.teams.find((t) => t.id === row.dataset.teamId);
      if (!team) continue;
      const tName = row.querySelector('.team-name-input').value.trim();
      const tCode = row.querySelector('.team-code-input').value.trim().toUpperCase();
      const tColor = row.querySelector('.color-swatch-input').value;
      if (tName) team.name = tName;
      team.shortCode = (tCode || deriveShortCode(team.name)).slice(0, 3);
      if (tColor) team.color = tColor;
    }

    saveState();
    closeModal('editTeamsModal');
    renderAll();
    showToast('Tournament updated');
  }

  // =========================================================
  // Score Entry Modal
  // =========================================================

  function syncScoreModalUI() {
    const active = getActiveTournament();
    const completed = document.getElementById('scoreCompletedToggle').checked;
    const homeVal = clampInt(document.getElementById('scoreHomeInput').value, 0, 99);
    const awayVal = clampInt(document.getElementById('scoreAwayInput').value, 0, 99);

    const saveBtn = document.getElementById('saveScoreBtn');
    const hint = document.getElementById('scoreStatusHint');
    saveBtn.textContent = completed ? 'Save Result' : 'Save as Scheduled';
    hint.textContent = completed
      ? 'Counts toward standings & bracket progression'
      : 'Match will stay unplayed (excluded from standings)';

    const penBox = document.getElementById('knockoutPenaltyBox');
    const needsPens = active && active.format === 'knockout' && completed && homeVal === awayVal;
    penBox.hidden = !needsPens;
    if (!needsPens) {
      document.getElementById('scorePenaltyWinnerInput').value = '';
      document.querySelectorAll('[data-pen]').forEach((b) => b.classList.remove('active'));
    }
  }

  function openScoreModal(matchId) {
    const active = getActiveTournament();
    if (!active) return;
    const match = active.matches.find((m) => m.id === matchId);
    if (!match || !match.homeTeamId || !match.awayTeamId || match.isBye) return;

    const teamMap = getTeamMap(active);
    const home = teamMap.get(match.homeTeamId);
    const away = teamMap.get(match.awayTeamId);
    if (!home || !away) return;

    document.getElementById('scoreMatchId').value = match.id;
    document.getElementById('scoreModalRound').textContent = match.roundName;

    const homeBadge = document.getElementById('scoreHomeBadge');
    homeBadge.textContent = home.shortCode;
    homeBadge.style.background = home.color;
    document.getElementById('scoreHomeName').textContent = home.name;

    const awayBadge = document.getElementById('scoreAwayBadge');
    awayBadge.textContent = away.shortCode;
    awayBadge.style.background = away.color;
    document.getElementById('scoreAwayName').textContent = away.name;

    document.getElementById('penHomeBtn').textContent = `${home.shortCode} Won Pens`;
    document.getElementById('penAwayBtn').textContent = `${away.shortCode} Won Pens`;

    document.getElementById('scoreHomeInput').value = match.completed && match.homeScore !== null ? String(match.homeScore) : '0';
    document.getElementById('scoreAwayInput').value = match.completed && match.awayScore !== null ? String(match.awayScore) : '0';
    document.getElementById('scoreCompletedToggle').checked = true;
    document.getElementById('scoreNotesInput').value = match.notes || '';

    const penVal = match.penaltyWinner || '';
    document.getElementById('scorePenaltyWinnerInput').value = penVal;
    document.querySelectorAll('[data-pen]').forEach((b) => {
      b.classList.toggle('active', b.dataset.pen === penVal);
    });

    syncScoreModalUI();
    openModal('scoreModal');
  }

  function handleScoreSubmit(e) {
    e.preventDefault();
    const active = getActiveTournament();
    if (!active) return;

    const matchId = document.getElementById('scoreMatchId').value;
    const match = active.matches.find((m) => m.id === matchId);
    if (!match) return;

    const completed = document.getElementById('scoreCompletedToggle').checked;
    const homeScore = clampInt(document.getElementById('scoreHomeInput').value, 0, 99);
    const awayScore = clampInt(document.getElementById('scoreAwayInput').value, 0, 99);
    const notes = document.getElementById('scoreNotesInput').value.trim();
    const penWinner = document.getElementById('scorePenaltyWinnerInput').value || null;

    if (active.format === 'knockout' && completed && homeScore === awayScore && !penWinner) {
      showToast('Select the penalty shootout winner to advance the bracket.', true);
      return;
    }

    match.completed = completed;
    match.homeScore = completed ? homeScore : null;
    match.awayScore = completed ? awayScore : null;
    match.penaltyWinner = (active.format === 'knockout' && completed && homeScore === awayScore) ? penWinner : null;
    match.notes = notes;

    if (active.format === 'knockout') {
      propagateKnockoutWinner(active, match);
    }

    saveState();
    closeModal('scoreModal');
    renderAll();
    showToast(completed ? 'Match result saved' : 'Match marked as scheduled');
  }

  // =========================================================
  // Settings: Export, Import, Reset
  // =========================================================

  function exportBackup() {
    const payload = {
      app: 'Winner PWA',
      version: 1,
      exportedAt: new Date().toISOString(),
      data: state
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const dateStamp = new Date().toISOString().slice(0, 10);

    const a = document.createElement('a');
    a.href = url;
    a.download = `winner-backup-${dateStamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Backup exported');
  }

  function handleImportFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ''));
        const imported = parsed.data && Array.isArray(parsed.data.tournaments) ? parsed.data : parsed;
        if (!imported || !Array.isArray(imported.tournaments)) {
          throw new Error('Invalid backup structure');
        }
        state = {
          tournaments: imported.tournaments,
          activeTournamentId: imported.activeTournamentId || (imported.tournaments[0]?.id ?? null)
        };
        selectedRoundFilter = 'all';
        saveState();
        renderAll();
        showToast(`Imported ${state.tournaments.length} tournament(s)`);
      } catch {
        showToast('Invalid JSON backup file.', true);
      }
    };
    reader.readAsText(file);
  }

  // =========================================================
  // Event Wiring
  // =========================================================

  function bindEvents() {
    // Tab Switching (Desktop + Mobile Bottom Nav)
    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.getElementById('brandHomeBtn').addEventListener('click', () => switchTab('home'));
    document.getElementById('brandHomeBtn').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        switchTab('home');
      }
    });

    // Open Create Modal Buttons
    document.getElementById('createTournamentBtn').addEventListener('click', openCreateTournamentModal);
    document.getElementById('headerNewTournamentBtn').addEventListener('click', openCreateTournamentModal);

    // Create Tournament Form Interactions
    document.getElementById('teamCountInput').addEventListener('input', (e) => {
      buildTeamBuilderRows(e.target.value);
    });

    document.querySelectorAll('[data-format]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fmt = btn.dataset.format;
        document.getElementById('tournamentFormatInput').value = fmt;
        document.querySelectorAll('[data-format]').forEach((b) => b.classList.toggle('active', b === btn));
        document.getElementById('leagueLegsGroup').hidden = fmt !== 'league';
      });
    });

    document.querySelectorAll('[data-legs]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById('tournamentLegsInput').value = btn.dataset.legs;
        document.querySelectorAll('[data-legs]').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    document.getElementById('createTournamentForm').addEventListener('submit', handleCreateTournamentSubmit);
    document.getElementById('editTeamsForm').addEventListener('submit', handleEditTeamsSubmit);

    // Score Modal Interactions
    document.querySelectorAll('.stepper-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const side = btn.dataset.step;
        const delta = parseInt(btn.dataset.delta, 10);
        const input = document.getElementById(side === 'home' ? 'scoreHomeInput' : 'scoreAwayInput');
        input.value = String(clampInt((parseInt(input.value, 10) || 0) + delta, 0, 99));
        syncScoreModalUI();
      });
    });

    document.getElementById('scoreHomeInput').addEventListener('input', syncScoreModalUI);
    document.getElementById('scoreAwayInput').addEventListener('input', syncScoreModalUI);
    document.getElementById('scoreCompletedToggle').addEventListener('change', syncScoreModalUI);

    document.querySelectorAll('[data-pen]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById('scorePenaltyWinnerInput').value = btn.dataset.pen;
        document.querySelectorAll('[data-pen]').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    document.querySelectorAll('[data-note-prefix]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const textarea = document.getElementById('scoreNotesInput');
        const prefix = btn.dataset.notePrefix;
        const sep = textarea.value.trim() ? ' | ' : '';
        textarea.value = `${textarea.value.trim()}${sep}${prefix}`;
        textarea.focus();
      });
    });

    document.getElementById('scoreEntryForm').addEventListener('submit', handleScoreSubmit);

    // Close Modal Triggers
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });

    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeModal(backdrop.id);
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-backdrop.open').forEach((m) => closeModal(m.id));
      }
    });

    // Confirmation Dialog
    document.getElementById('confirmCancelBtn').addEventListener('click', () => {
      pendingConfirmCallback = null;
      closeModal('confirmModal');
    });

    document.getElementById('confirmOkBtn').addEventListener('click', () => {
      const cb = pendingConfirmCallback;
      pendingConfirmCallback = null;
      closeModal('confirmModal');
      if (typeof cb === 'function') cb();
    });

    // Settings Buttons
    document.getElementById('exportBackupBtn').addEventListener('click', exportBackup);
    document.getElementById('importBackupBtn').addEventListener('click', () => {
      document.getElementById('importFileInput').click();
    });
    document.getElementById('importFileInput').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) handleImportFile(file);
      e.target.value = '';
    });

    document.getElementById('resetAllDataBtn').addEventListener('click', () => {
      showConfirm(
        'Reset All Data?',
        'This will permanently delete all saved tournaments, teams, fixtures, and scores from this device.',
        'Delete All',
        () => {
          state = { tournaments: [], activeTournamentId: null };
          selectedRoundFilter = 'all';
          saveState();
          renderAll();
          showToast('All data cleared');
        }
      );
    });

    // Delegated Dynamic Clicks inside Main Content
    document.getElementById('mainContent').addEventListener('click', (e) => {
      const roundBtn = e.target.closest('[data-round-filter]');
      if (roundBtn) {
        selectedRoundFilter = roundBtn.dataset.roundFilter;
        renderFixtures();
        return;
      }

      const scoreTrigger = e.target.closest('[data-open-score]');
      if (scoreTrigger && !scoreTrigger.disabled) {
        openScoreModal(scoreTrigger.dataset.openScore);
        return;
      }

      const actionEl = e.target.closest('[data-action]');
      if (!actionEl) return;

      const action = actionEl.dataset.action;
      const id = actionEl.dataset.id;

      if (action === 'open-create') {
        openCreateTournamentModal();
      } else if (action === 'go-fixtures') {
        switchTab('fixtures');
      } else if (action === 'go-standings') {
        switchTab('standings');
      } else if (action === 'edit-teams') {
        e.stopPropagation();
        openEditTeamsModal(id);
      } else if (action === 'delete-tournament') {
        e.stopPropagation();
        const target = state.tournaments.find((t) => t.id === id);
        if (!target) return;
        showConfirm(
          `Delete "${target.name}"?`,
          'All fixtures and results for this tournament will be permanently removed.',
          'Delete',
          () => {
            state.tournaments = state.tournaments.filter((t) => t.id !== id);
            if (state.activeTournamentId === id) {
              state.activeTournamentId = state.tournaments[0]?.id ?? null;
            }
            selectedRoundFilter = 'all';
            saveState();
            renderAll();
            showToast('Tournament deleted');
          }
        );
      } else if (action === 'select-tournament') {
        if (state.activeTournamentId !== id) {
          state.activeTournamentId = id;
          selectedRoundFilter = 'all';
          saveState();
          renderAll();
          const chosen = getActiveTournament();
          if (chosen) showToast(`Switched to ${chosen.name}`);
        }
      }
    });
  }

  // =========================================================
  // Service Worker Registration (Safe on HTTPS / Localhost)
  // =========================================================

  function registerServiceWorker() {
    if (
      'serviceWorker' in navigator &&
      (window.location.protocol === 'https:' ||
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1')
    ) {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Silent fail if blocked in restricted preview contexts
      });
    }
  }

  // =========================================================
  // Boot
  // =========================================================

  function init() {
    loadState();
    bindEvents();
    renderAll();
    registerServiceWorker();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
