// The driver page in three languages. Hospital names stay as they are.
// The Hindi and Kannada texts still need a check by a native speaker.

import { SEVERITIES, STATUSES, TYPES } from './labels.js';

export const LANGUAGES = { en: 'English', hi: 'हिन्दी', kn: 'ಕನ್ನಡ' };

export const TEXTS = {
  en: {
    map: 'Map of your route',
    yourAmbulance: 'Your ambulance',
    waitingAtRed: 'Waiting at red',
    arriving: (time, speed) => `Arriving in ${time}, at ${speed} km/h`,
    outOfService: 'Your ambulance is out of service. Please contact an admin.',
    loading: 'Loading…',
    keepMap: 'Keep the map on my ambulance',
    currentJob: 'Current job',
    noJob: 'No job right now. A new one appears here by itself.',
    waitingForBed: 'Waiting for a suitable hospital bed',
    types: TYPES,
    severities: SEVERITIES,
    statuses: STATUSES,
  },
  hi: {
    map: 'आपके रास्ते का नक्शा',
    yourAmbulance: 'आपकी एम्बुलेंस',
    waitingAtRed: 'लाल बत्ती पर रुकी है',
    arriving: (time, speed) => `पहुँचने में ${time}, गति ${speed} किमी/घंटा`,
    outOfService: 'आपकी एम्बुलेंस सेवा में नहीं है। कृपया एडमिन से संपर्क करें।',
    loading: 'लोड हो रहा है…',
    keepMap: 'नक्शा मेरी एम्बुलेंस पर रखें',
    currentJob: 'मौजूदा काम',
    noJob: 'अभी कोई काम नहीं है। नया काम यहाँ अपने आप दिखेगा।',
    waitingForBed: 'अस्पताल में सही बेड का इंतज़ार है',
    types: { accident: 'दुर्घटना', cardiac: 'दिल की समस्या', stroke: 'स्ट्रोक', maternity: 'प्रसव', other: 'अन्य' },
    severities: { 1: 'अति गंभीर', 2: 'गंभीर', 3: 'मामूली' },
    statuses: {
      AVAILABLE: 'उपलब्ध', WAITING: 'एम्बुलेंस का इंतज़ार', TO_PATIENT: 'मरीज़ की ओर', ON_SCENE: 'मरीज़ के पास',
      TO_HOSPITAL: 'अस्पताल की ओर', COMPLETED: 'पूरा हुआ',
    },
  },
  kn: {
    map: 'ನಿಮ್ಮ ಮಾರ್ಗದ ನಕ್ಷೆ',
    yourAmbulance: 'ನಿಮ್ಮ ಆಂಬುಲೆನ್ಸ್',
    waitingAtRed: 'ಕೆಂಪು ದೀಪದಲ್ಲಿ ನಿಂತಿದೆ',
    arriving: (time, speed) => `ತಲುಪಲು ${time}, ವೇಗ ${speed} ಕಿ.ಮೀ/ಗಂಟೆ`,
    outOfService: 'ನಿಮ್ಮ ಆಂಬುಲೆನ್ಸ್ ಸೇವೆಯಲ್ಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಅಡ್ಮಿನ್ ಅನ್ನು ಸಂಪರ್ಕಿಸಿ.',
    loading: 'ಲೋಡ್ ಆಗುತ್ತಿದೆ…',
    keepMap: 'ನಕ್ಷೆಯನ್ನು ನನ್ನ ಆಂಬುಲೆನ್ಸ್ ಮೇಲೆ ಇರಿಸಿ',
    currentJob: 'ಈಗಿನ ಕೆಲಸ',
    noJob: 'ಈಗ ಯಾವುದೇ ಕೆಲಸವಿಲ್ಲ. ಹೊಸ ಕೆಲಸ ಇಲ್ಲಿ ತಾನಾಗಿಯೇ ಕಾಣಿಸುತ್ತದೆ.',
    waitingForBed: 'ಆಸ್ಪತ್ರೆಯಲ್ಲಿ ಸೂಕ್ತ ಹಾಸಿಗೆಗಾಗಿ ಕಾಯಲಾಗುತ್ತಿದೆ',
    types: { accident: 'ಅಪಘಾತ', cardiac: 'ಹೃದಯ ಸಮಸ್ಯೆ', stroke: 'ಪಾರ್ಶ್ವವಾಯು', maternity: 'ಹೆರಿಗೆ', other: 'ಇತರೆ' },
    severities: { 1: 'ಅತಿ ಗಂಭೀರ', 2: 'ಗಂಭೀರ', 3: 'ಸಣ್ಣ' },
    statuses: {
      AVAILABLE: 'ಲಭ್ಯವಿದೆ', WAITING: 'ಆಂಬುಲೆನ್ಸ್‌ಗಾಗಿ ಕಾಯುತ್ತಿದೆ', TO_PATIENT: 'ರೋಗಿಯ ಕಡೆಗೆ', ON_SCENE: 'ರೋಗಿಯ ಬಳಿ',
      TO_HOSPITAL: 'ಆಸ್ಪತ್ರೆಯ ಕಡೆಗೆ', COMPLETED: 'ಮುಗಿದಿದೆ',
    },
  },
};

const KEY = 'goldenhour.language';

/** The last choice on this device. Storage can be blocked, so English is the fallback. */
export function readLanguage() {
  try {
    const saved = localStorage.getItem(KEY);
    return Object.hasOwn(LANGUAGES, saved) ? saved : 'en';
  } catch {
    return 'en';
  }
}

export function saveLanguage(language) {
  try {
    localStorage.setItem(KEY, language);
  } catch { /* the choice then lasts until the page closes */ }
}
