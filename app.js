// ==========================================
// TURNERINGSSCHEMA
// ==========================================

(function () {
    'use strict';

    // --- State ---
    let currentSchedule = null;
    let currentConfig = null;

    // --- Team Colors ---
    function getTeamColor(index, total) {
        const hue = (index * (360 / total)) % 360;
        return `hsl(${hue}, 65%, 42%)`;
    }

    function getTeamColorLight(index, total) {
        const hue = (index * (360 / total)) % 360;
        return `hsl(${hue}, 60%, 93%)`;
    }

    // --- Utilities ---
    function minutesToTime(mins) {
        const days = Math.floor(mins / (24 * 60));
        const remaining = mins % (24 * 60);
        const h = Math.floor(remaining / 60);
        const m = remaining % 60;
        const time = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
        if (days > 0) return `${time} <span class="next-day">+${days}d</span>`;
        return time;
    }

    function minutesToTimeRaw(mins) {
        const remaining = mins % (24 * 60);
        const h = Math.floor(remaining / 60);
        const m = remaining % 60;
        const days = Math.floor(mins / (24 * 60));
        const time = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
        if (days > 0) return `${time} (+${days} dag)`;
        return time;
    }

    function timeToMinutes(timeStr) {
        const [h, m] = timeStr.split(':').map(Number);
        return h * 60 + m;
    }

    function formatDuration(mins) {
        const h = Math.floor(mins / 60);
        const m = mins % 60;
        if (h === 0) return `${m} min`;
        if (m === 0) return `${h}t`;
        return `${h}t ${m}min`;
    }

    // --- Round-Robin Generation (Circle Method) ---
    function generateRoundRobin(numTeams) {
        let n = numTeams;
        const hasBye = n % 2 !== 0;
        if (hasBye) n++;

        const teams = Array.from({ length: n }, (_, i) => i);
        const rounds = [];

        for (let round = 0; round < n - 1; round++) {
            const roundMatches = [];
            for (let i = 0; i < n / 2; i++) {
                const home = teams[i];
                const away = teams[n - 1 - i];
                if (hasBye && (home === numTeams || away === numTeams)) continue;
                roundMatches.push([home, away]);
            }
            rounds.push(roundMatches);
            const last = teams.pop();
            teams.splice(1, 0, last);
        }

        return rounds;
    }

    // --- Schedule Builder (Greedy with rest constraints) ---
    function buildSchedule(rounds, numPitches, minRestSlots) {
        const allMatches = [];
        for (const round of rounds) {
            for (const match of round) {
                allMatches.push(match);
            }
        }

        const schedule = [];
        const teamLastSlot = {};
        const remaining = [...allMatches];
        let slotIndex = 0;
        let safety = 0;
        const maxIterations = remaining.length * 20;

        while (remaining.length > 0 && safety < maxIterations) {
            safety++;
            const slotMatches = [];
            const teamsInSlot = new Set();
            const toRemove = [];

            for (let i = 0; i < remaining.length; i++) {
                if (slotMatches.length >= numPitches) break;

                const [a, b] = remaining[i];
                if (teamsInSlot.has(a) || teamsInSlot.has(b)) continue;

                if (teamLastSlot[a] !== undefined && slotIndex - teamLastSlot[a] <= minRestSlots) continue;
                if (teamLastSlot[b] !== undefined && slotIndex - teamLastSlot[b] <= minRestSlots) continue;

                slotMatches.push(remaining[i]);
                teamsInSlot.add(a);
                teamsInSlot.add(b);
                toRemove.push(i);
            }

            if (slotMatches.length === 0) {
                schedule.push({ type: 'matches', matches: [] });
                slotIndex++;
                continue;
            }

            for (let i = toRemove.length - 1; i >= 0; i--) {
                remaining.splice(toRemove[i], 1);
            }

            for (const [a, b] of slotMatches) {
                teamLastSlot[a] = slotIndex;
                teamLastSlot[b] = slotIndex;
            }

            schedule.push({ type: 'matches', matches: slotMatches });
            slotIndex++;
        }

        return schedule;
    }

    // --- Insert Lunch Break ---
    function insertLunchBreak(schedule, config) {
        if (!config.lunchEnabled) return schedule;

        const slotDuration = config.matchDuration + config.bufferTime;
        let insertIndex;

        if (config.lunchTiming === 'auto') {
            insertIndex = Math.floor(schedule.length / 2);
        } else {
            const lunchTimeMinutes = config.lunchTimeMinutes;
            let currentTime = config.startTimeMinutes;
            insertIndex = schedule.length;

            for (let i = 0; i < schedule.length; i++) {
                const slotEnd = currentTime + slotDuration;
                if (currentTime >= lunchTimeMinutes) {
                    insertIndex = i;
                    break;
                }
                if (slotEnd > lunchTimeMinutes) {
                    insertIndex = i + 1;
                    break;
                }
                currentTime += slotDuration;
            }
        }

        const newSchedule = [...schedule];
        newSchedule.splice(insertIndex, 0, {
            type: 'break',
            label: 'Lunchpaus',
            duration: config.lunchDuration,
        });
        return newSchedule;
    }

    // --- Calculate Times ---
    function assignTimes(schedule, startTimeMinutes, slotDuration) {
        let currentTime = startTimeMinutes;
        for (const entry of schedule) {
            entry.startTime = currentTime;
            if (entry.type === 'break') {
                entry.endTime = currentTime + entry.duration;
                currentTime += entry.duration;
            } else {
                entry.endTime = currentTime + slotDuration;
                currentTime += slotDuration;
            }
        }
        return schedule;
    }

    // --- Analyze Schedule ---
    function analyzeSchedule(schedule, config) {
        const numTeams = config.numTeams;
        const teamMatches = Array.from({ length: numTeams }, () => []);
        let totalMatches = 0;

        for (let i = 0; i < schedule.length; i++) {
            const entry = schedule[i];
            if (entry.type !== 'matches') continue;
            for (let p = 0; p < entry.matches.length; p++) {
                const [a, b] = entry.matches[p];
                totalMatches++;
                teamMatches[a].push({ slot: i, startTime: entry.startTime, endTime: entry.endTime, opponent: b, pitch: p });
                teamMatches[b].push({ slot: i, startTime: entry.startTime, endTime: entry.endTime, opponent: a, pitch: p });
            }
        }

        let minRest = Infinity;
        let maxRest = 0;
        let totalRest = 0;
        let restCount = 0;

        for (let t = 0; t < numTeams; t++) {
            const matches = teamMatches[t];
            for (let i = 1; i < matches.length; i++) {
                const rest = matches[i].startTime - matches[i - 1].endTime;
                minRest = Math.min(minRest, rest);
                maxRest = Math.max(maxRest, rest);
                totalRest += rest;
                restCount++;
            }
        }

        const lastEntry = schedule[schedule.length - 1];
        const firstEntry = schedule[0];
        const tournamentDuration = lastEntry.endTime - firstEntry.startTime;

        return {
            totalMatches,
            matchesPerTeam: numTeams > 1 ? numTeams - 1 : 0,
            totalSlots: schedule.filter(e => e.type === 'matches').length,
            startTime: firstEntry.startTime,
            endTime: lastEntry.endTime,
            tournamentDuration,
            minRest: restCount > 0 ? minRest : 0,
            maxRest: restCount > 0 ? maxRest : 0,
            avgRest: restCount > 0 ? Math.round(totalRest / restCount) : 0,
            teamMatches,
        };
    }

    // --- Read Config from Form ---
    function readConfig() {
        const numTeams = Math.max(2, Math.min(30, parseInt(document.getElementById('numTeams').value) || 2));
        const numPitches = Math.max(1, Math.min(10, parseInt(document.getElementById('numPitches').value) || 1));
        const matchDuration = Math.max(5, parseInt(document.getElementById('matchDuration').value) || 30);
        const bufferTime = Math.max(0, parseInt(document.getElementById('bufferTime').value) || 0);
        const startTimeMinutes = timeToMinutes(document.getElementById('startTime').value || '09:00');

        const lunchEnabled = document.getElementById('lunchEnabled').checked;
        const lunchDuration = parseInt(document.getElementById('lunchDuration').value) || 60;
        const lunchTiming = document.getElementById('lunchTiming').value;
        const lunchTimeMinutes = timeToMinutes(document.getElementById('lunchTime').value || '12:00');

        const useCustomNames = document.getElementById('customNames').checked;
        const teamNames = [];
        for (let i = 0; i < numTeams; i++) {
            const input = document.getElementById(`teamName_${i}`);
            const customName = useCustomNames && input ? input.value.trim() : '';
            teamNames.push(customName || `Lag ${i + 1}`);
        }

        const tournamentName = document.getElementById('tournamentName').value.trim();
        const tournamentDate = document.getElementById('tournamentDate').value;

        return {
            numTeams,
            numPitches,
            matchDuration,
            bufferTime,
            startTimeMinutes,
            lunchEnabled,
            lunchDuration,
            lunchTiming,
            lunchTimeMinutes,
            teamNames,
            tournamentName,
            tournamentDate,
        };
    }

    // --- Estimate Duration ---
    function updateEstimate() {
        const config = readConfig();
        const totalMatches = config.numTeams * (config.numTeams - 1) / 2;
        const slotDuration = config.matchDuration + config.bufferTime;
        const matchesPerSlot = Math.min(config.numPitches, Math.floor(config.numTeams / 2));
        const totalSlots = Math.ceil(totalMatches / Math.max(1, matchesPerSlot));
        const adjustedSlots = Math.ceil(totalSlots * 1.1);
        const matchMinutes = adjustedSlots * slotDuration;
        const lunchMinutes = config.lunchEnabled ? config.lunchDuration : 0;
        const totalMinutes = matchMinutes + lunchMinutes;

        const endTime = config.startTimeMinutes + totalMinutes;

        const bar = document.getElementById('estimateBar');
        const text = document.getElementById('estimateText');

        bar.classList.add('visible');

        if (totalMinutes > 10 * 60) {
            bar.classList.add('warning');
            text.innerHTML = `<strong>Obs!</strong> ${totalMatches} matcher tar uppskattningsvis <strong>${formatDuration(totalMinutes)}</strong> ` +
                `(${minutesToTimeRaw(config.startTimeMinutes)} - ~${minutesToTimeRaw(endTime)}). ` +
                `Överväg färre lag, kortare matcher eller fler planer.`;
        } else {
            bar.classList.remove('warning');
            text.innerHTML = `<strong>${totalMatches} matcher</strong> beräknat till <strong>~${formatDuration(totalMinutes)}</strong> ` +
                `(${minutesToTimeRaw(config.startTimeMinutes)} - ~${minutesToTimeRaw(endTime)})`;
        }
    }

    // --- Render Summary ---
    function renderSummary(stats, config) {
        const el = document.getElementById('summary');
        const cards = [
            { value: stats.totalMatches, label: 'Totalt matcher' },
            { value: stats.matchesPerTeam, label: 'Matcher / lag' },
            { value: formatDuration(stats.tournamentDuration), label: 'Total tid' },
            { value: minutesToTime(stats.startTime), label: 'Start' },
            { value: minutesToTime(stats.endTime), label: 'Slut' },
            { value: formatDuration(stats.minRest), label: 'Min vila' },
        ];

        el.innerHTML = cards.map(c =>
            `<div class="summary-card"><div class="stat-value">${c.value}</div><div class="stat-label">${c.label}</div></div>`
        ).join('');
    }

    // --- Render Master Schedule ---
    function renderMasterSchedule(schedule, config) {
        const el = document.getElementById('masterView');
        const names = config.teamNames;
        const numPitches = config.numPitches;

        let html = '<div class="print-title"><h2>' + escapeHtml(config.tournamentName || 'Turneringsschema') + '</h2>';
        if (config.tournamentDate) {
            html += `<p>${new Date(config.tournamentDate + 'T00:00:00').toLocaleDateString('sv-SE', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>`;
        }
        html += '</div>';

        html += '<div class="schedule-table-wrapper"><table class="schedule-table">';
        html += '<thead><tr><th>Tid</th>';
        for (let p = 0; p < numPitches; p++) {
            html += `<th>Plan ${p + 1}</th>`;
        }
        html += '</tr></thead><tbody>';

        let matchSlotNum = 0;
        for (const entry of schedule) {
            if (entry.type === 'break') {
                html += `<tr class="break-row"><td class="time-cell">${minutesToTime(entry.startTime)}</td>`;
                html += `<td colspan="${numPitches}"><div class="break-content">&#127860; ${entry.label} (${entry.duration} min)</div></td></tr>`;
                continue;
            }

            if (entry.matches.length === 0) continue;
            matchSlotNum++;

            html += `<tr><td class="time-cell">${minutesToTime(entry.startTime)} <div class="slot-number">#${matchSlotNum}</div></td>`;
            for (let p = 0; p < numPitches; p++) {
                if (p < entry.matches.length) {
                    const [a, b] = entry.matches[p];
                    html += `<td>${renderMatchCell(a, b, names, config.numTeams)}</td>`;
                } else {
                    html += `<td><span class="empty-pitch">-</span></td>`;
                }
            }
            html += '</tr>';
        }

        html += '</tbody></table></div>';
        el.innerHTML = html;
    }

    function renderMatchCell(a, b, names, total) {
        return `<div class="match-cell">` +
            `<span class="team-badge" style="background:${getTeamColorLight(a, total)}; color:${getTeamColor(a, total)}">` +
            `<span class="dot" style="background:${getTeamColor(a, total)}"></span>${escapeHtml(names[a])}</span>` +
            `<span class="vs-text">vs</span>` +
            `<span class="team-badge" style="background:${getTeamColorLight(b, total)}; color:${getTeamColor(b, total)}">` +
            `<span class="dot" style="background:${getTeamColor(b, total)}"></span>${escapeHtml(names[b])}</span>` +
            `</div>`;
    }

    // --- Render Team View ---
    function renderTeamView(schedule, stats, config) {
        const el = document.getElementById('teamsView');
        const names = config.teamNames;
        const numTeams = config.numTeams;

        let html = '<div class="team-selector"><label for="teamSelect"><strong>Välj lag:</strong></label> ';
        html += '<select id="teamSelect">';
        for (let i = 0; i < numTeams; i++) {
            html += `<option value="${i}">${escapeHtml(names[i])}</option>`;
        }
        html += '</select></div>';
        html += '<div id="teamScheduleContent"></div>';

        el.innerHTML = html;

        const select = document.getElementById('teamSelect');
        const renderTeam = () => {
            const teamIndex = parseInt(select.value);
            renderSingleTeamSchedule(teamIndex, schedule, stats, config);
        };
        select.addEventListener('change', renderTeam);
        renderTeam();
    }

    function renderSingleTeamSchedule(teamIndex, schedule, stats, config) {
        const el = document.getElementById('teamScheduleContent');
        const names = config.teamNames;
        const matches = stats.teamMatches[teamIndex];

        let html = '<div class="team-schedule-cards">';

        let lunchEntry = null;
        for (const entry of schedule) {
            if (entry.type === 'break') { lunchEntry = entry; break; }
        }

        let prevEndTime = null;
        let lunchShown = false;

        for (const m of matches) {
            if (lunchEntry && !lunchShown && m.startTime >= lunchEntry.startTime) {
                html += `<div class="team-match-card is-break">` +
                    `<div class="team-match-time">${minutesToTime(lunchEntry.startTime)}</div>` +
                    `<div class="team-match-info"><div class="team-match-opponent">&#127860; ${lunchEntry.label}</div>` +
                    `<div class="team-match-pitch">${lunchEntry.duration} min paus</div></div></div>`;
                lunchShown = true;
            }

            const restText = prevEndTime !== null ? formatDuration(m.startTime - prevEndTime) + ' vila' : '';

            html += `<div class="team-match-card">` +
                `<div class="team-match-time">${minutesToTime(m.startTime)}</div>` +
                `<div class="team-match-info">` +
                `<div class="team-match-opponent">vs ${renderBadge(m.opponent, names, config.numTeams)}</div>` +
                `<div class="team-match-pitch">Plan ${m.pitch + 1}</div>` +
                `</div>` +
                `<div class="team-rest-info">${restText}</div>` +
                `</div>`;

            prevEndTime = m.endTime;
        }

        if (lunchEntry && !lunchShown) {
            html += `<div class="team-match-card is-break">` +
                `<div class="team-match-time">${minutesToTime(lunchEntry.startTime)}</div>` +
                `<div class="team-match-info"><div class="team-match-opponent">&#127860; ${lunchEntry.label}</div>` +
                `<div class="team-match-pitch">${lunchEntry.duration} min paus</div></div></div>`;
        }

        html += '</div>';
        el.innerHTML = html;
    }

    function renderBadge(teamIndex, names, total) {
        return `<span class="team-badge" style="background:${getTeamColorLight(teamIndex, total)}; color:${getTeamColor(teamIndex, total)}">` +
            `<span class="dot" style="background:${getTeamColor(teamIndex, total)}"></span>${escapeHtml(names[teamIndex])}</span>`;
    }

    // --- Render Pitch View ---
    function renderPitchView(schedule, config) {
        const el = document.getElementById('pitchesView');
        const names = config.teamNames;
        const numPitches = config.numPitches;

        let html = '<div class="pitch-view-grid">';

        for (let p = 0; p < numPitches; p++) {
            html += `<div class="pitch-card">`;
            html += `<div class="pitch-card-header">Plan ${p + 1}</div>`;
            html += '<table class="schedule-table"><thead><tr><th>Tid</th><th>Match</th></tr></thead><tbody>';

            let matchNum = 0;
            for (const entry of schedule) {
                if (entry.type === 'break') {
                    html += `<tr class="break-row"><td class="time-cell">${minutesToTime(entry.startTime)}</td>` +
                        `<td><div class="break-content">&#127860; ${entry.label} (${entry.duration} min)</div></td></tr>`;
                    continue;
                }
                if (entry.matches.length === 0) continue;

                if (p < entry.matches.length) {
                    matchNum++;
                    const [a, b] = entry.matches[p];
                    html += `<tr><td class="time-cell">${minutesToTime(entry.startTime)}</td>` +
                        `<td>${renderMatchCell(a, b, names, config.numTeams)}</td></tr>`;
                }
            }

            if (matchNum === 0) {
                html += '<tr><td colspan="2" style="text-align:center;color:#9ca3af;padding:20px;">Inga matcher på denna plan</td></tr>';
            }

            html += '</tbody></table></div>';
        }

        html += '</div>';
        el.innerHTML = html;
    }

    // --- HTML Escape ---
    function escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }

    // --- Generate Team Name Inputs ---
    function updateTeamNameInputs() {
        const numTeams = parseInt(document.getElementById('numTeams').value) || 2;
        const container = document.getElementById('teamNamesContainer');
        const useCustom = document.getElementById('customNames').checked;

        container.style.display = useCustom ? 'grid' : 'none';

        const existingValues = {};
        container.querySelectorAll('input[type="text"]').forEach(input => {
            existingValues[input.id] = input.value;
        });

        container.innerHTML = '';
        for (let i = 0; i < numTeams; i++) {
            const div = document.createElement('div');
            div.className = 'team-name-input';
            div.innerHTML =
                `<span class="team-color-dot" style="background:${getTeamColor(i, numTeams)}"></span>` +
                `<input type="text" id="teamName_${i}" placeholder="Lag ${i + 1}" value="${escapeHtml(existingValues[`teamName_${i}`] || '')}">`;
            container.appendChild(div);
        }
    }

    // --- Tab Switching ---
    function setupTabs() {
        const tabs = document.querySelectorAll('.tab');
        const views = {
            master: document.getElementById('masterView'),
            teams: document.getElementById('teamsView'),
            pitches: document.getElementById('pitchesView'),
        };

        tabs.forEach(tab => {
            tab.addEventListener('click', () => {
                tabs.forEach(t => t.classList.remove('active'));
                tab.classList.add('active');
                const viewName = tab.dataset.view;
                for (const [name, el] of Object.entries(views)) {
                    el.style.display = name === viewName ? '' : 'none';
                }
            });
        });
    }

    // --- Main Generate Function ---
    function generate() {
        const config = readConfig();
        currentConfig = config;

        const rounds = generateRoundRobin(config.numTeams);
        const minRestSlots = 1;
        let schedule = buildSchedule(rounds, config.numPitches, minRestSlots);
        schedule = insertLunchBreak(schedule, config);

        const slotDuration = config.matchDuration + config.bufferTime;
        schedule = assignTimes(schedule, config.startTimeMinutes, slotDuration);

        const stats = analyzeSchedule(schedule, config);
        currentSchedule = schedule;

        renderSummary(stats, config);
        renderMasterSchedule(schedule, config);
        renderTeamView(schedule, stats, config);
        renderPitchView(schedule, config);

        const resultsEl = document.getElementById('results');
        resultsEl.style.display = '';

        document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
        document.querySelector('.tab[data-view="master"]').classList.add('active');
        document.getElementById('masterView').style.display = '';
        document.getElementById('teamsView').style.display = 'none';
        document.getElementById('pitchesView').style.display = 'none';

        setTimeout(() => {
            resultsEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100);
    }

    // --- Initialization ---
    function init() {
        document.getElementById('generateBtn').addEventListener('click', generate);

        document.getElementById('lunchEnabled').addEventListener('change', function () {
            document.getElementById('lunchOptions').style.display = this.checked ? '' : 'none';
            updateEstimate();
        });

        document.getElementById('lunchTiming').addEventListener('change', function () {
            document.getElementById('lunchTimeGroup').style.display = this.value === 'time' ? '' : 'none';
        });

        document.getElementById('customNames').addEventListener('change', function () {
            updateTeamNameInputs();
        });

        document.getElementById('numTeams').addEventListener('change', function () {
            updateTeamNameInputs();
            updateEstimate();
        });

        ['numTeams', 'numPitches', 'matchDuration', 'bufferTime', 'startTime', 'lunchDuration'].forEach(id => {
            document.getElementById(id).addEventListener('input', updateEstimate);
        });
        document.getElementById('lunchEnabled').addEventListener('change', updateEstimate);

        const today = new Date().toISOString().split('T')[0];
        document.getElementById('tournamentDate').value = today;

        setupTabs();
        updateEstimate();
        updateTeamNameInputs();
    }

    document.addEventListener('DOMContentLoaded', init);
})();
