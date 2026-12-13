import {
  AL, AM, AZ, BA, BD, BG, BR, BY, CN, CZ, DE, DK, EE, ES, ET, FI, FR, GB, GE, GR,
  HR, HU, ID, IE, IL, IN, IR, IS, IT, JP, KE, KH, KR, KZ, LA, LK, LT, LV, MK, MM,
  MN, MY, NG, NL, NO, NP, PH, PK, PL, RO, RS, RU, SA, SE, SI, SK, TH, TR, TW, UA,
  US, UZ, VN, ZA,
} from 'country-flag-icons/react/3x2';

const FLAG_MAP = {
  AL, AM, AZ, BA, BD, BG, BR, BY, CN, CZ, DE, DK, EE, ES, ET, FI, FR, GB, GE, GR,
  HR, HU, ID, IE, IL, IN, IR, IS, IT, JP, KE, KH, KR, KZ, LA, LK, LT, LV, MK, MM,
  MN, MY, NG, NL, NO, NP, PH, PK, PL, RO, RS, RU, SA, SE, SI, SK, TH, TR, TW, UA,
  US, UZ, VN, ZA,
};

/**
 * Render vector flag icon based on BCP-47 locale region code so flags display cleanly on desktop and mobile offline.
 */
export default function LanguageFlag({ locale = 'id-ID', className = 'w-6 h-4' }) {
  const region = String(locale || 'id-ID').split('-').pop().toUpperCase();
  const FlagComp = FLAG_MAP[region] || ID;
  return (
    <FlagComp
      aria-hidden="true"
      className={`inline-block overflow-hidden rounded-[4px] ring-1 ring-black/10 dark:ring-white/15 shrink-0 ${className}`}
    />
  );
}
