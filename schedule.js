// Konfigurace zastávek, tras a záložního jízdního řádu PID (Čimický háj ↔ Odra)

export const STOPS = {
  cimickyHaj: {
    id: 'cimickyHaj',
    name: 'Čimický háj',
    shortName: 'Čimický háj',
    lat: 50.1273383,
    lon: 14.4355783,
  },
  odra: {
    id: 'odra',
    name: 'Odra',
    shortName: 'Odra',
    lat: 50.1307756,
    lon: 14.4236344,
  },
};

export const ROUTES = {
  toSchool: {
    id: 'toSchool',
    title: 'Do školy',
    emoji: '🎒',
    from: STOPS.cimickyHaj,
    to: STOPS.odra,
    travelMinutes: 3,
    directLines: ['177', '200', '905'],
    // Klíčová slova cílových stanic ve směru Čimický háj -> Odra
    headsignIncludes: ['mazursk', 'bohnice', 'cimice', 'odra', 'poliklinika'],
    headsignExcludes: ['kobylis', 'chodov', 'jizni mesto', 'vysocan', 'skalka', 'opatov', 'palmovk'],
  },
  toHome: {
    id: 'toHome',
    title: 'Domů ze školy',
    emoji: '🏠',
    from: STOPS.odra,
    to: STOPS.cimickyHaj,
    travelMinutes: 3,
    directLines: ['177', '200', '905'],
    // Klíčová slova cílových stanic ve směru Odra -> Čimický háj
    headsignIncludes: ['kobylis', 'chodov', 'jizni mesto', 'vysocan', 'skalka', 'opatov', 'palmovk', 'ladvi'],
    headsignExcludes: ['mazursk', 'bohnice', 'cimice'],
  },
};

export function normalizeText(str = '') {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Vygeneruje realistické orientační odjezdy linek 177, 200 a 905
 * pro případ, že není zadaný Golemio API klíč nebo chybí připojení.
 */
export function getFallbackDepartures(routeKey, now = new Date(), count = 8) {
  const route = ROUTES[routeKey];
  const isToSchool = routeKey === 'toSchool';
  const results = [];

  // Projdeme příštích 180 minut po minutách a posbíráme naplánované spoje
  const startMinute = Math.floor(now.getTime() / 60000);

  for (let offset = 0; offset <= 180 && results.length < count; offset++) {
    const candidate = new Date((startMinute + offset) * 60000);
    candidate.setSeconds(0, 0);

    if (candidate.getTime() < now.getTime() - 20000) continue;

    const day = candidate.getDay(); // 0 = Ne, 6 = So
    const isWeekend = day === 0 || day === 6;
    const h = candidate.getHours();
    const m = candidate.getMinutes();

    // Noční linka 905 (00:15 - 04:45)
    if (h >= 0 && h < 5) {
      const nightMin = isToSchool ? [14, 44] : [18, 48];
      if (nightMin.includes(m)) {
        results.push(buildFallbackItem({
          line: '905',
          headsign: isToSchool ? 'Sídliště Čimice' : 'Jižní Město',
          departureDate: candidate,
          travelMinutes: route.travelMinutes,
          now,
          isNight: true,
        }));
      }
      continue;
    }

    // Denní linky 200 a 177 (05:00 - 23:59)
    const minutes200 = getMinutesForLine('200', h, isWeekend, isToSchool);
    const minutes177 = getMinutesForLine('177', h, isWeekend, isToSchool);

    if (minutes200.includes(m)) {
      results.push(buildFallbackItem({
        line: '200',
        headsign: isToSchool ? 'Sídliště Bohnice' : 'Kobylisy',
        departureDate: candidate,
        travelMinutes: route.travelMinutes,
        now,
        isNight: false,
      }));
    }

    if (minutes177.includes(m) && results.length < count) {
      results.push(buildFallbackItem({
        line: '177',
        headsign: isToSchool ? 'Poliklinika Mazurská' : 'Chodov',
        departureDate: candidate,
        travelMinutes: route.travelMinutes,
        now,
        isNight: false,
      }));
    }
  }

  return results.slice(0, count);
}

function getMinutesForLine(line, hour, isWeekend, isToSchool) {
  const shift = isToSchool ? 0 : 2;

  if (line === '200') {
    if (!isWeekend) {
      // Ranní školní špička (6:00 - 8:59): každých ~5 min
      if (hour >= 6 && hour <= 8) return shiftMinutes([2, 7, 12, 17, 22, 27, 32, 37, 42, 47, 52, 57], shift);
      // Odpolední špička (13:00 - 18:59): každých ~6 min
      if (hour >= 13 && hour <= 18) return shiftMinutes([1, 7, 13, 19, 25, 31, 37, 43, 49, 55], shift);
      // Dopoledne (9:00 - 12:59): každých 7-8 min
      if (hour >= 9 && hour <= 12) return shiftMinutes([3, 11, 18, 26, 33, 41, 48, 56], shift);
      // Brzy ráno / večer: každých 10-12 min
      if (hour === 5 || hour >= 19) return shiftMinutes([4, 16, 28, 40, 52], shift);
    } else {
      // Víkend: každých 10 min
      return shiftMinutes([5, 15, 25, 35, 45, 55], shift);
    }
  }

  if (line === '177') {
    if (!isWeekend) {
      // Ranní špička: každých 7-8 min
      if (hour >= 6 && hour <= 8) return shiftMinutes([4, 11, 19, 26, 34, 41, 49, 56], shift);
      // Odpolední špička: každých 7-8 min
      if (hour >= 13 && hour <= 18) return shiftMinutes([4, 12, 20, 28, 36, 44, 52], shift);
      // Dopoledne: každých 10 min
      if (hour >= 9 && hour <= 12) return shiftMinutes([6, 16, 26, 36, 46, 56], shift);
      // Brzy ráno / večer: každých 15 min
      if (hour === 5 || hour >= 19) return shiftMinutes([9, 24, 39, 54], shift);
    } else {
      // Víkend: každých 15 min
      return shiftMinutes([10, 25, 40, 55], shift);
    }
  }

  return [];
}

function shiftMinutes(list, shift) {
  return list.map((m) => (m + shift) % 60);
}

function buildFallbackItem({ line, headsign, departureDate, travelMinutes, now, isNight }) {
  const arrivalDate = new Date(departureDate.getTime() + travelMinutes * 60000);
  const diffMinutes = Math.max(0, Math.round((departureDate.getTime() - now.getTime()) / 60000));

  return {
    line,
    headsign,
    departureDate,
    arrivalDate,
    minutesRemaining: diffMinutes,
    delayMinutes: null,
    delayAvailable: false,
    isWheelchair: true,
    isAirConditioned: false,
    isNight,
    isLive: false,
  };
}
