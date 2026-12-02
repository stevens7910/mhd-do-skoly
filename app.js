import { STOPS, ROUTES, normalizeText, getFallbackDepartures } from './schedule.js';

const STORAGE_KEY_API = 'mhd_do_skoly_golemio_api_key';
const GOLEMIO_ENDPOINT = 'https://api.golemio.cz/v2/pid/departureboards';
const REFRESH_INTERVAL_MS = 30000;

const state = {
  routeKey: getTimeBasedRoute(),
  manualOverride: false,
  gpsStatus: 'locating', // 'locating' | 'ready' | 'denied' | 'unsupported'
  gpsDistanceText: 'Zjišťuji polohu…',
  closerStopId: null,
  apiKey: localStorage.getItem(STORAGE_KEY_API) || '',
  departures: [],
  dataSource: 'fallback', // 'live' | 'fallback' | 'error'
  errorMessage: '',
  lastUpdated: null,
  isLoading: false,
};

// DOM prvky
const el = {
  clock: document.getElementById('live-clock'),
  dateLabel: document.getElementById('date-label'),
  gpsPill: document.getElementById('gps-pill'),
  gpsText: document.getElementById('gps-text'),
  gpsRefreshBtn: document.getElementById('gps-refresh-btn'),
  btnToSchool: document.getElementById('btn-to-school'),
  btnToHome: document.getElementById('btn-to-home'),
  routeSummary: document.getElementById('route-summary'),
  dataSourceBadge: document.getElementById('data-source-badge'),
  heroSection: document.getElementById('hero-card'),
  listContainer: document.getElementById('departures-list'),
  refreshBtn: document.getElementById('refresh-btn'),
  lastUpdated: document.getElementById('last-updated'),
  settingsBtn: document.getElementById('settings-btn'),
  settingsModal: document.getElementById('settings-modal'),
  settingsClose: document.getElementById('settings-close'),
  apiKeyInput: document.getElementById('api-key-input'),
  saveSettingsBtn: document.getElementById('save-settings-btn'),
  clearApiKeyBtn: document.getElementById('clear-api-key-btn'),
  settingsFeedback: document.getElementById('settings-feedback'),
  externalLink: document.getElementById('external-pid-link'),
};

function getTimeBasedRoute(now = new Date()) {
  // Dopoledne do školy, odpoledne domů (použije se, než přijde GPS nebo bez GPS)
  return now.getHours() < 12 ? 'toSchool' : 'toHome';
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function formatDistance(meters) {
  if (meters < 1000) return `${meters} m`;
  return `${(meters / 1000).toFixed(1).replace('.', ',')} km`;
}

function formatTime(date) {
  return date.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
}

function formatDate(date) {
  return date.toLocaleDateString('cs-CZ', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

function updateClock() {
  const now = new Date();
  el.clock.textContent = now.toLocaleTimeString('cs-CZ', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const dateStr = formatDate(now);
  el.dateLabel.textContent = dateStr.charAt(0).toUpperCase() + dateStr.slice(1);

  // Průběžně přepočítat zbývající minuty z aktuálního času v telefonu
  if (state.departures.length > 0) {
    recalculateMinutes(now);
    renderDepartures();
  }
}

function recalculateMinutes(now) {
  const fresh = state.departures
    .map((item) => ({
      ...item,
      minutesRemaining: Math.max(0, Math.round((item.departureDate.getTime() - now.getTime()) / 60000)),
    }))
    .filter((item) => item.departureDate.getTime() >= now.getTime() - 45000);

  // Pokud při offline jízdním řádu nějaký spoj odjel, doplníme další
  if (state.dataSource !== 'live' && fresh.length < 6) {
    state.departures = getFallbackDepartures(state.routeKey, now, 8);
  } else {
    state.departures = fresh;
  }
}

function detectLocation(forceAutoSelect = false) {
  if (!('geolocation' in navigator)) {
    state.gpsStatus = 'unsupported';
    state.gpsDistanceText = 'GPS není v prohlížeči dostupná (směr podle času)';
    renderHeader();
    return;
  }

  state.gpsStatus = 'locating';
  state.gpsDistanceText = 'Zjišťuji, která zastávka je blíž…';
  renderHeader();

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { latitude, longitude } = pos.coords;
      const distCimicky = haversineMeters(latitude, longitude, STOPS.cimickyHaj.lat, STOPS.cimickyHaj.lon);
      const distOdra = haversineMeters(latitude, longitude, STOPS.odra.lat, STOPS.odra.lon);

      const closerToCimicky = distCimicky <= distOdra;
      state.closerStopId = closerToCimicky ? 'cimickyHaj' : 'odra';
      state.gpsStatus = 'ready';

      if (closerToCimicky) {
        state.gpsDistanceText = `Blíž k Čimickému háji (${formatDistance(distCimicky)})`;
      } else {
        state.gpsDistanceText = `Blíž k Odře (${formatDistance(distOdra)})`;
      }

      const suggestedRoute = closerToCimicky ? 'toSchool' : 'toHome';
      if (forceAutoSelect || !state.manualOverride) {
        const changed = state.routeKey !== suggestedRoute;
        state.routeKey = suggestedRoute;
        state.manualOverride = false;
        renderHeader();
        if (changed) {
          loadDepartures();
        }
      } else {
        renderHeader();
      }
    },
    () => {
      state.gpsStatus = 'denied';
      state.gpsDistanceText = 'Poloha nepovolena – směr vybrán podle času';
      renderHeader();
    },
    {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 30000,
    }
  );
}

async function fetchGolemioDepartures(routeKey, apiKey) {
  const route = ROUTES[routeKey];
  const params = new URLSearchParams({
    names: route.from.name,
    minutesBefore: '0',
    minutesAfter: '90',
    limit: '45',
    preferredTimezone: 'Europe/Prague',
    airCondition: 'true',
    includeMetroTrains: 'false',
  });

  const response = await fetch(`${GOLEMIO_ENDPOINT}?${params.toString()}`, {
    headers: {
      'X-Access-Token': apiKey.trim(),
      Accept: 'application/json',
    },
  });

  if (response.status === 401 || response.status === 403) {
    throw new Error('Neplatný Golemio API klíč. Zkontroluj ho v nastavení.');
  }
  if (!response.ok) {
    throw new Error(`Chyba PID API (${response.status})`);
  }

  const data = await response.json();
  const rawList = Array.isArray(data.departures) ? data.departures : [];
  const now = new Date();

  const filtered = rawList
    .filter((dep) => {
      const line = String(dep?.route?.short_name || '');
      if (!route.directLines.includes(line)) return false;

      const headsignNorm = normalizeText(dep?.trip?.headsign || '');
      const matchesTarget = route.headsignIncludes.some((kw) => headsignNorm.includes(kw));
      const matchesOpposite = route.headsignExcludes.some((kw) => headsignNorm.includes(kw));

      return matchesTarget || !matchesOpposite;
    })
    .map((dep) => {
      const iso = dep?.departure_timestamp?.predicted || dep?.departure_timestamp?.scheduled;
      const departureDate = new Date(iso);
      const arrivalDate = new Date(departureDate.getTime() + route.travelMinutes * 60000);
      const delayAvailable = Boolean(dep?.delay?.is_available);
      const delayMinutes = delayAvailable && typeof dep?.delay?.minutes === 'number'
        ? dep.delay.minutes
        : null;

      return {
        line: String(dep?.route?.short_name || '?'),
        headsign: dep?.trip?.headsign || route.to.name,
        departureDate,
        arrivalDate,
        minutesRemaining: Math.max(0, Math.round((departureDate.getTime() - now.getTime()) / 60000)),
        delayMinutes,
        delayAvailable,
        isWheelchair: Boolean(dep?.trip?.is_wheelchair_accessible),
        isAirConditioned: Boolean(dep?.trip?.is_air_conditioned),
        isNight: Boolean(dep?.route?.is_night) || String(dep?.route?.short_name).startsWith('9'),
        isLive: true,
      };
    })
    .filter((item) => !Number.isNaN(item.departureDate.getTime()))
    .sort((a, b) => a.departureDate.getTime() - b.departureDate.getTime());

  return filtered.slice(0, 8);
}

async function loadDepartures() {
  state.isLoading = true;
  state.errorMessage = '';
  renderHeader();

  const now = new Date();

  if (state.apiKey.trim()) {
    try {
      const liveDepartures = await fetchGolemioDepartures(state.routeKey, state.apiKey);
      state.departures = liveDepartures;
      state.dataSource = 'live';
      state.lastUpdated = now;
    } catch (err) {
      state.errorMessage = err.message || 'Nepodařilo se načíst živá data.';
      state.departures = getFallbackDepartures(state.routeKey, now, 8);
      state.dataSource = 'error';
      state.lastUpdated = now;
    }
  } else {
    state.departures = getFallbackDepartures(state.routeKey, now, 8);
    state.dataSource = 'fallback';
    state.lastUpdated = now;
  }

  state.isLoading = false;
  renderHeader();
  renderDepartures();
}

function renderHeader() {
  const route = ROUTES[state.routeKey];

  // Přepínač směru
  el.btnToSchool.classList.toggle('active', state.routeKey === 'toSchool');
  el.btnToHome.classList.toggle('active', state.routeKey === 'toHome');
  el.btnToSchool.setAttribute('aria-pressed', String(state.routeKey === 'toSchool'));
  el.btnToHome.setAttribute('aria-pressed', String(state.routeKey === 'toHome'));

  // GPS pilulka
  el.gpsText.textContent = state.gpsDistanceText;
  el.gpsPill.dataset.status = state.gpsStatus;

  // Popis trasy
  el.routeSummary.innerHTML = `
    <span class="stop-name">${route.from.name}</span>
    <span class="route-arrow" aria-hidden="true">→</span>
    <span class="stop-name">${route.to.name}</span>
    <span class="route-duration">(${route.travelMinutes} min jízdy)</span>
  `;

  // Stav zdroje dat
  if (state.dataSource === 'live') {
    el.dataSourceBadge.className = 'source-badge live';
    el.dataSourceBadge.textContent = '● Živě z PID';
  } else if (state.dataSource === 'error') {
    el.dataSourceBadge.className = 'source-badge warn';
    el.dataSourceBadge.textContent = '⚠ Záloha (chyba API)';
  } else {
    el.dataSourceBadge.className = 'source-badge offline';
    el.dataSourceBadge.textContent = 'Jízdní řád (přidej API klíč pro živá data)';
  }

  // Odkaz na IDOS (PID) spojení jako rychlá záloha
  const fromQuery = encodeURIComponent(route.from.name);
  const toQuery = encodeURIComponent(route.to.name);
  el.externalLink.href = `https://idos.cz/pid/spojeni/?f=${fromQuery}&t=${toQuery}`;

  // Čas aktualizace
  if (state.lastUpdated) {
    el.lastUpdated.textContent = `Aktualizováno v ${formatTime(state.lastUpdated)}`;
  }
}

function renderDelayBadge(item) {
  if (!item.isLive || !item.delayAvailable || item.delayMinutes === null) {
    return '';
  }
  if (item.delayMinutes >= 2) {
    return `<span class="delay-badge late">+${item.delayMinutes} min zpoždění</span>`;
  }
  if (item.delayMinutes === 1) {
    return `<span class="delay-badge slight">+1 min</span>`;
  }
  return `<span class="delay-badge ontime">Na čas</span>`;
}

function formatCountdown(minutes) {
  if (minutes <= 0) return 'Právě jede!';
  if (minutes === 1) return 'Za 1 min';
  return `Za ${minutes} min`;
}

function renderDepartures() {
  const route = ROUTES[state.routeKey];

  if (state.departures.length === 0) {
    el.heroSection.innerHTML = `
      <div class="empty-state">
        <div class="empty-emoji">🚌</div>
        <p class="empty-title">V nejbližší době nic nejede</p>
        <p class="empty-sub">Zkus aktualizovat nebo přepnout směr.</p>
      </div>
    `;
    el.listContainer.innerHTML = '';
    return;
  }

  const [next, ...rest] = state.departures;
  const urgentClass = next.minutesRemaining <= 3 ? 'urgent' : '';

  el.heroSection.innerHTML = `
    <div class="hero-top">
      <span class="hero-label">Nejbližší autobus ${route.emoji}</span>
      ${renderDelayBadge(next)}
    </div>
    <div class="hero-main">
      <div class="line-badge hero-line ${next.isNight ? 'night' : ''}">${next.line}</div>
      <div class="hero-countdown ${urgentClass}">${formatCountdown(next.minutesRemaining)}</div>
    </div>
    <div class="hero-times">
      <div class="time-block">
        <span class="time-caption">Odjezd (${route.from.shortName})</span>
        <strong class="time-value">${formatTime(next.departureDate)}</strong>
      </div>
      <div class="time-divider" aria-hidden="true">➜</div>
      <div class="time-block">
        <span class="time-caption">Příjezd (${route.to.shortName})</span>
        <strong class="time-value">${formatTime(next.arrivalDate)}</strong>
      </div>
    </div>
    <div class="hero-meta">
      <span>Směr: <strong>${next.headsign}</strong></span>
      <span class="meta-icons">
        ${next.isWheelchair ? '<span title="Nízkopodlažní">♿</span>' : ''}
        ${next.isAirConditioned ? '<span title="Klimatizace">❄️</span>' : ''}
      </span>
    </div>
    ${state.errorMessage ? `<div class="inline-error">${state.errorMessage}</div>` : ''}
  `;

  el.listContainer.innerHTML = rest
    .map(
      (item) => `
      <li class="departure-row">
        <div class="row-left">
          <span class="line-badge ${item.isNight ? 'night' : ''}">${item.line}</span>
          <div class="row-info">
            <div class="row-times">
              <strong>${formatTime(item.departureDate)}</strong>
              <span class="row-arrow">→</span>
              <span>${formatTime(item.arrivalDate)}</span>
            </div>
            <div class="row-headsign">
              směr ${item.headsign}
              ${renderDelayBadge(item)}
            </div>
          </div>
        </div>
        <div class="row-right">
          <span class="row-mins">${formatCountdown(item.minutesRemaining)}</span>
        </div>
      </li>
    `
    )
    .join('');
}

// Nastavení (Golemio API klíč)
function openSettings() {
  el.apiKeyInput.value = state.apiKey;
  el.settingsFeedback.textContent = '';
  el.settingsModal.hidden = false;
}

function closeSettings() {
  el.settingsModal.hidden = true;
}

function saveSettings() {
  const key = el.apiKeyInput.value.trim();
  state.apiKey = key;
  if (key) {
    localStorage.setItem(STORAGE_KEY_API, key);
    el.settingsFeedback.textContent = 'Klíč uložen! Načítám živé odjezdy z PID…';
  } else {
    localStorage.removeItem(STORAGE_KEY_API);
    el.settingsFeedback.textContent = 'Klíč smazán – přepnuto na záložní jízdní řád.';
  }
  loadDepartures();
  setTimeout(closeSettings, 700);
}

// Události
el.btnToSchool.addEventListener('click', () => {
  state.routeKey = 'toSchool';
  state.manualOverride = true;
  loadDepartures();
});

el.btnToHome.addEventListener('click', () => {
  state.routeKey = 'toHome';
  state.manualOverride = true;
  loadDepartures();
});

el.gpsRefreshBtn.addEventListener('click', () => {
  detectLocation(true);
});

el.refreshBtn.addEventListener('click', () => {
  loadDepartures();
});

el.settingsBtn.addEventListener('click', openSettings);
el.settingsClose.addEventListener('click', closeSettings);
el.settingsModal.addEventListener('click', (e) => {
  if (e.target === el.settingsModal) closeSettings();
});
el.saveSettingsBtn.addEventListener('click', saveSettings);
el.clearApiKeyBtn.addEventListener('click', () => {
  el.apiKeyInput.value = '';
  saveSettings();
});

// Registrace Service Workeru pro PWA
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// Start aplikace
updateClock();
loadDepartures();
detectLocation(false);
setInterval(updateClock, 1000);
setInterval(loadDepartures, REFRESH_INTERVAL_MS);
