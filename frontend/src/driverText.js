// The driver page in three languages. Hospital names stay as they are.
// The Hindi and Kannada texts still need a check by a native speaker.

import { REASONS, SEVERITIES, STATUSES, TYPES } from './labels.js';

export const CRITICAL_REASONS = Object.keys(REASONS);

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
    reasons: REASONS,
    signals: 'Traffic signals',
    priorities: {
      FULL: ['Full green corridor', 'Because the patient is critical. Lights ahead turn green early.'],
      LIMITED: ['Limited priority', 'Because the patient is serious. A green light stays on for you, but a red one keeps its normal time.'],
      NONE: ['No priority', 'Because the condition of the patient is normal. Lights follow their usual cycle.'],
      OFF: ['Switched off', 'The green corridor is switched off for the whole city.'],
    },
    signalNow: { HELPS: 'A light ahead is being held green for you.', OTHER_FIRST: 'Another ambulance goes first at the next signal.' },
    condition: 'Condition of the patient',
    confirm: 'Is this right? Confirm it or choose another one.',
    confirmed: 'Saved. You can still change it during the trip.',
    whyCritical: 'Why is the patient critical?',
    back: 'Back',
    found: 'Found a patient on the way?',
    foundButton: 'Start a trip for a patient',
    kind: 'What happened?',
    cancel: 'Cancel',
    notSaved: 'Not saved.',
    simulation: 'This is a simulation, not an emergency service. In a real emergency in India, call 112.',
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
    severities: { 1: 'अति गंभीर', 2: 'गंभीर', 3: 'सामान्य' },
    reasons: {
      unconscious: 'बेहोश', breathing: 'साँस लेने में दिक्कत', bleeding: 'बहुत खून बह रहा है', chest_pain: 'सीने में तेज़ दर्द',
      stroke_signs: 'स्ट्रोक के लक्षण', getting_worse: 'हालत तेज़ी से बिगड़ रही है',
    },
    signals: 'ट्रैफ़िक सिग्नल',
    priorities: {
      FULL: ['पूरा ग्रीन कॉरिडोर', 'क्योंकि मरीज़ की हालत अति गंभीर है। आगे की बत्तियाँ जल्दी हरी होती हैं।'],
      LIMITED: ['सीमित प्राथमिकता', 'क्योंकि मरीज़ की हालत गंभीर है। हरी बत्ती आपके लिए हरी रहती है, लेकिन लाल बत्ती अपना सामान्य समय पूरा करती है।'],
      NONE: ['कोई प्राथमिकता नहीं', 'क्योंकि मरीज़ की हालत सामान्य है। बत्तियाँ अपने सामान्य क्रम से चलती हैं।'],
      OFF: ['बंद है', 'पूरे शहर के लिए ग्रीन कॉरिडोर बंद है।'],
    },
    signalNow: { HELPS: 'आगे की बत्ती आपके लिए हरी रखी जा रही है।', OTHER_FIRST: 'अगले सिग्नल पर दूसरी एम्बुलेंस पहले जाएगी।' },
    condition: 'मरीज़ की हालत',
    confirm: 'क्या यह सही है? पुष्टि करें या दूसरा विकल्प चुनें।',
    confirmed: 'सेव हो गया। यात्रा के दौरान इसे बदला जा सकता है।',
    whyCritical: 'मरीज़ की हालत अति गंभीर क्यों है?',
    back: 'वापस',
    found: 'रास्ते में कोई मरीज़ मिला?',
    foundButton: 'मरीज़ के लिए यात्रा शुरू करें',
    kind: 'क्या हुआ?',
    cancel: 'रद्द करें',
    notSaved: 'सेव नहीं हुआ।',
    simulation: 'यह एक सिमुलेशन है, आपातकालीन सेवा नहीं। भारत में असली आपात स्थिति में 112 पर कॉल करें।',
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
    severities: { 1: 'ಅತಿ ಗಂಭೀರ', 2: 'ಗಂಭೀರ', 3: 'ಸಾಮಾನ್ಯ' },
    reasons: {
      unconscious: 'ಪ್ರಜ್ಞೆ ಇಲ್ಲ', breathing: 'ಉಸಿರಾಟದ ತೊಂದರೆ', bleeding: 'ತೀವ್ರ ರಕ್ತಸ್ರಾವ', chest_pain: 'ತೀವ್ರ ಎದೆ ನೋವು',
      stroke_signs: 'ಪಾರ್ಶ್ವವಾಯುವಿನ ಲಕ್ಷಣಗಳು', getting_worse: 'ಸ್ಥಿತಿ ಬೇಗನೆ ಹದಗೆಡುತ್ತಿದೆ',
    },
    signals: 'ಸಂಚಾರ ಸಿಗ್ನಲ್‌ಗಳು',
    priorities: {
      FULL: ['ಪೂರ್ಣ ಗ್ರೀನ್ ಕಾರಿಡಾರ್', 'ಏಕೆಂದರೆ ರೋಗಿಯ ಸ್ಥಿತಿ ಅತಿ ಗಂಭೀರವಾಗಿದೆ. ಮುಂದಿನ ದೀಪಗಳು ಬೇಗ ಹಸಿರಾಗುತ್ತವೆ.'],
      LIMITED: ['ಸೀಮಿತ ಆದ್ಯತೆ', 'ಏಕೆಂದರೆ ರೋಗಿಯ ಸ್ಥಿತಿ ಗಂಭೀರವಾಗಿದೆ. ಹಸಿರು ದೀಪ ನಿಮಗಾಗಿ ಹಸಿರಾಗಿಯೇ ಇರುತ್ತದೆ, ಆದರೆ ಕೆಂಪು ದೀಪ ತನ್ನ ಸಾಮಾನ್ಯ ಸಮಯವನ್ನು ಪೂರ್ಣಗೊಳಿಸುತ್ತದೆ.'],
      NONE: ['ಆದ್ಯತೆ ಇಲ್ಲ', 'ಏಕೆಂದರೆ ರೋಗಿಯ ಸ್ಥಿತಿ ಸಾಮಾನ್ಯವಾಗಿದೆ. ದೀಪಗಳು ಎಂದಿನ ಕ್ರಮದಲ್ಲಿ ಬದಲಾಗುತ್ತವೆ.'],
      OFF: ['ಆಫ್ ಆಗಿದೆ', 'ಇಡೀ ನಗರಕ್ಕೆ ಗ್ರೀನ್ ಕಾರಿಡಾರ್ ಆಫ್ ಆಗಿದೆ.'],
    },
    signalNow: { HELPS: 'ಮುಂದಿನ ದೀಪವನ್ನು ನಿಮಗಾಗಿ ಹಸಿರಾಗಿ ಇರಿಸಲಾಗಿದೆ.', OTHER_FIRST: 'ಮುಂದಿನ ಸಿಗ್ನಲ್‌ನಲ್ಲಿ ಬೇರೆ ಆಂಬುಲೆನ್ಸ್ ಮೊದಲು ಹೋಗುತ್ತದೆ.' },
    condition: 'ರೋಗಿಯ ಸ್ಥಿತಿ',
    confirm: 'ಇದು ಸರಿಯೇ? ಖಚಿತಪಡಿಸಿ ಅಥವಾ ಬೇರೆಯದನ್ನು ಆರಿಸಿ.',
    confirmed: 'ಉಳಿಸಲಾಗಿದೆ. ಪ್ರಯಾಣದ ಸಮಯದಲ್ಲಿ ಇದನ್ನು ಬದಲಾಯಿಸಬಹುದು.',
    whyCritical: 'ರೋಗಿಯ ಸ್ಥಿತಿ ಅತಿ ಗಂಭೀರ ಏಕೆ?',
    back: 'ಹಿಂದೆ',
    found: 'ದಾರಿಯಲ್ಲಿ ರೋಗಿ ಸಿಕ್ಕಿದ್ದಾರೆಯೇ?',
    foundButton: 'ರೋಗಿಗಾಗಿ ಪ್ರಯಾಣ ಪ್ರಾರಂಭಿಸಿ',
    kind: 'ಏನಾಯಿತು?',
    cancel: 'ರದ್ದುಮಾಡಿ',
    notSaved: 'ಉಳಿಸಲಾಗಿಲ್ಲ.',
    simulation: 'ಇದು ಸಿಮ್ಯುಲೇಶನ್, ತುರ್ತು ಸೇವೆಯಲ್ಲ. ಭಾರತದಲ್ಲಿ ನಿಜವಾದ ತುರ್ತು ಪರಿಸ್ಥಿತಿಯಲ್ಲಿ 112 ಗೆ ಕರೆ ಮಾಡಿ.',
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
