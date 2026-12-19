import { isEnglishActive } from '../i18n/locale';

/**
 * Bộ nhận diện nhanh các lịch trình liên quan đến ăn uống, giải trí, thể thao,
 * mua sắm, dịch vụ... mà chưa có địa điểm cụ thể trong tiêu đề/ghi chú.
 */

export interface LocationEligibilityResult {
  eligible: boolean;
  hasSpecificLocation: boolean;
  activityLabel?: string;
  activityIcon?: string;
  searchKeyword?: string;
}

interface ActivityPattern {
  label: string;
  icon: string;
  keyword: string;
  triggers: string[];
}

const SPECIFIC_ADDRESS_REGEX =
  /\b(?:tai|o tai|so|duong|phuong|quan|hem|ngo|tang|lau|toa nha|chung cu|ktx|ky tuc xa)\s+\S+|\b\d{1,4}[a-z]?\/[\da-z]+\b|\b(?:vincom|aeon|gigamall|landmark\s*81|crescent\s*mall|takashimaya|van hanh mall|emart|coopmart|lotte\s*mart|big\s*c|go!|phuc long|highlands|starbucks|the coffee house|katinat|cgv|bhd|galaxy\s*cinema|beta\s*cinema|long chau|pharmacity|an khang|30shine|fpt\s*shop|the gioi di dong|bach hoa xanh|winmart|circle\s*k|ministop|gs25)\b/i;

const ACTIVITY_PATTERNS: ActivityPattern[] = [
  {
    label: 'Đánh bida',
    icon: 'billiards',
    keyword: 'bida',
    triggers: ['bida', 'bi da', 'bi-a', 'billiard', 'billiards', 'pool', 'carom', 'danh bida', 'choi bida'],
  },
  {
    label: 'Trà sữa',
    icon: 'coffee',
    keyword: 'trà sữa',
    triggers: ['tra sua', 'milk tea', 'matcha', 'uong tra'],
  },
  {
    label: 'Cà phê',
    icon: 'coffee',
    keyword: 'quán cà phê',
    triggers: ['ca phe', 'cafe', 'coffee', 'caphe', 'uong nuoc', 'di nuoc'],
  },
  {
    label: 'Ăn phở',
    icon: 'utensils',
    keyword: 'quán phở',
    triggers: ['an pho', 'di an pho', 'quan pho', 'pho bo', 'pho ga'],
  },
  {
    label: 'Bún / Hủ tiếu',
    icon: 'utensils',
    keyword: 'quán bún',
    triggers: ['bun bo', 'bun dau', 'bun cha', 'bun rieu', 'bun thit nuong', 'hu tieu', 'mi quang', 'an bun'],
  },
  {
    label: 'Lẩu / Nướng',
    icon: 'utensils',
    keyword: 'quán lẩu nướng',
    triggers: ['an lau', 'di an lau', 'an nuong', 'bbq', 'buffet', 'lau nuong', 'do nuong'],
  },
  {
    label: 'Hải sản / Ốc',
    icon: 'utensils',
    keyword: 'quán ốc hải sản',
    triggers: ['an oc', 'di an oc', 'hai san', 'quan oc'],
  },
  {
    label: 'Món Nhật / Hàn',
    icon: 'utensils',
    keyword: 'nhà hàng nhật hàn',
    triggers: ['sushi', 'ramen', 'mi cay', 'tokbokki', 'mon nhat', 'mon han', 'do han', 'do nhat'],
  },
  {
    label: 'Đồ ăn nhanh',
    icon: 'utensils',
    keyword: 'pizza gà rán',
    triggers: ['pizza', 'ga ran', 'burger', 'hamburger', 'fast food', 'do an nhanh'],
  },
  {
    label: 'Ăn chay',
    icon: 'utensils',
    keyword: 'quán chay',
    triggers: ['an chay', 'com chay', 'quan chay', 'do chay'],
  },
  {
    label: 'Ăn uống',
    icon: 'utensils',
    keyword: 'quán ăn',
    triggers: [
      'di an', 'an sang', 'an trua', 'an toi', 'an dem', 'an vat', 'an com',
      'com tam', 'banh mi', 'banh xeo', 'nha hang', 'quan an', 'lien hoan',
      'tat nien', 'an uong',
    ],
  },
  {
    label: 'Nhậu / Pub',
    icon: 'beer',
    keyword: 'quán nhậu',
    triggers: ['di nhau', 'uong bia', 'quan nhau', 'nhau', 'pub', 'cocktail', 'di bar'],
  },
  {
    label: 'Xem phim',
    icon: 'film',
    keyword: 'rạp chiếu phim',
    triggers: ['xem phim', 'rap phim', 'chieu phim', 'coi phim', 'cinema', 'movie'],
  },
  {
    label: 'Karaoke',
    icon: 'music',
    keyword: 'karaoke',
    triggers: ['karaoke', 'di hat', 'hat ho'],
  },
  {
    label: 'Gym / Yoga',
    icon: 'dumbbell',
    keyword: 'phòng tập gym',
    triggers: ['tap gym', 'di gym', 'phong gym', 'tap ta', 'the hinh', 'yoga', 'pilates', 'fitness'],
  },
  {
    label: 'Thể thao',
    icon: 'dumbbell',
    keyword: 'sân thể thao',
    triggers: ['da bong', 'da banh', 'san bong', 'cau long', 'danh cau', 'tennis', 'pickleball', 'bong ro', 'bong chuyen'],
  },
  {
    label: 'Bơi lội',
    icon: 'waves',
    keyword: 'hồ bơi',
    triggers: ['di boi', 'ho boi', 'be boi', 'boi loi'],
  },
  {
    label: 'Nhà thuốc',
    icon: 'pill',
    keyword: 'nhà thuốc',
    triggers: ['mua thuoc', 'nha thuoc', 'thuoc tay', 'tiem thuoc'],
  },
  {
    label: 'Nha khoa',
    icon: 'stethoscope',
    keyword: 'nha khoa',
    triggers: ['nha khoa', 'kham rang', 'nho rang', 'lay cao rang', 'nieng rang'],
  },
  {
    label: 'Y tế / Khám bệnh',
    icon: 'stethoscope',
    keyword: 'bệnh viện phòng khám',
    triggers: ['kham benh', 'di kham', 'benh vien', 'phong kham', 'bac si', 'tiem ngua', 'xet nghiem', 'kham suc khoe'],
  },
  {
    label: 'Cắt tóc / Spa',
    icon: 'scissors',
    keyword: 'tiệm cắt tóc salon',
    triggers: ['cat toc', 'hot toc', 'goi dau', 'lam toc', 'uon toc', 'nhuom toc', 'tiem toc', 'barber', 'spa', 'massage', 'lam nail', 'lam mong'],
  },
  {
    label: 'Siêu thị / Mua sắm',
    icon: 'shopping',
    keyword: 'siêu thị',
    triggers: ['sieu thi', 'di cho', 'mua do', 'mua sam', 'shopping', 'tap hoa', 'bach hoa', 'mua thuc an', 'mua rau', 'mua quan ao', 'trung tam thuong mai', 'mall'],
  },
  {
    label: 'Đổ xăng',
    icon: 'fuel',
    keyword: 'trạm xăng',
    triggers: ['do xang', 'cay xang', 'tram xang'],
  },
  {
    label: 'Sửa / Rửa xe',
    icon: 'wrench',
    keyword: 'sửa xe rửa xe',
    triggers: ['sua xe', 'rua xe', 'thay nhot', 'bao duong xe', 'va xe'],
  },
  {
    label: 'Công viên',
    icon: 'trees',
    keyword: 'công viên',
    triggers: ['cong vien', 'chay bo', 'di dao', 'hong gio', 'picnic'],
  },
  {
    label: 'Ngân hàng / ATM',
    icon: 'landmark',
    keyword: 'ngân hàng ATM',
    triggers: ['ngan hang', 'rut tien', 'nop tien', 'ra cay atm', 'atm', 'lam the'],
  },
  {
    label: 'Bưu cục / Gửi hàng',
    icon: 'package',
    keyword: 'bưu cục gửi hàng',
    triggers: ['buu dien', 'buu cuc', 'gui hang', 'gui buu pham', 'ship hang'],
  },
  {
    label: 'Nhà sách / In ấn',
    icon: 'book',
    keyword: 'nhà sách',
    triggers: ['nha sach', 'mua sach', 'van phong pham', 'thu vien', 'in tai lieu', 'photocopy', 'di photo', 'in an'],
  },
  {
    label: 'Giặt ủi',
    icon: 'shirt',
    keyword: 'tiệm giặt ủi',
    triggers: ['giat do', 'giat ui', 'tiem giat', 'giat say'],
  },
];

export function normalizeVietnameseText(input: string): string {
  return (input || '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s/-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchesTrigger(haystack: string, trigger: string): boolean {
  if (!haystack || !trigger) return false;
  const padded = ` ${haystack} `;
  return padded.includes(` ${trigger} `) || haystack.includes(trigger);
}

export function evaluateLocationEligibility(
  title?: string,
  note?: string,
  locationName?: string,
  enableNearbySuggestion?: boolean,
  isEnglish: boolean = isEnglishActive()
): LocationEligibilityResult {
  const cleanTitle = (title || '').trim();
  const cleanNote = (note || '').trim();
  const cleanLoc = (locationName || '').trim();

  const normTitle = normalizeVietnameseText(cleanTitle);
  const normBoth = normalizeVietnameseText(`${cleanTitle} ${cleanNote}`);
  const hasSpecificLocation = cleanLoc.length > 0 || SPECIFIC_ADDRESS_REGEX.test(normBoth);

  let matched: ActivityPattern | undefined;
  for (const p of ACTIVITY_PATTERNS) {
    if (p.triggers.some((t) => matchesTrigger(normTitle, t))) {
      matched = p;
      break;
    }
  }
  if (!matched) {
    for (const p of ACTIVITY_PATTERNS) {
      if (p.triggers.some((t) => matchesTrigger(normBoth, t))) {
        matched = p;
        break;
      }
    }
  }

const ACTIVITY_LABELS_EN: Record<string, string> = {
  'Đánh bida': 'Billiards',
  'Trà sữa': 'Bubble tea',
  'Cà phê': 'Coffee',
  'Ăn phở': 'Phở',
  'Bún / Hủ tiếu': 'Noodles',
  'Lẩu / Nướng': 'Hot pot & Grill',
  'Hải sản / Ốc': 'Seafood',
  'Món Nhật / Hàn': 'Japanese / Korean food',
  'Đồ ăn nhanh': 'Fast food',
  'Ăn chay': 'Vegetarian food',
  'Ăn uống': 'Dining',
  'Nhậu / Pub': 'Pub / Drinks',
  'Xem phim': 'Cinema',
  'Karaoke': 'Karaoke',
  'Gym / Yoga': 'Gym / Yoga',
  'Thể thao': 'Sports',
  'Bơi lội': 'Swimming',
  'Nhà thuốc': 'Pharmacy',
  'Nha khoa': 'Dentist',
  'Y tế / Khám bệnh': 'Medical / Clinic',
  'Cắt tóc / Spa': 'Hair salon / Spa',
  'Siêu thị / Mua sắm': 'Supermarket / Shopping',
  'Đổ xăng': 'Gas station',
  'Sửa / Rửa xe': 'Auto repair / Wash',
  'Công viên': 'Park',
  'Ngân hàng / ATM': 'Bank / ATM',
  'Bưu cục / Gửi hàng': 'Post office',
  'Nhà sách / In ấn': 'Bookshop / Printing',
  'Giặt ủi': 'Laundry',
};

  if (matched) {
    return {
      eligible: !hasSpecificLocation,
      hasSpecificLocation,
      activityLabel: isEnglish ? ACTIVITY_LABELS_EN[matched.label] ?? matched.label : matched.label,
      activityIcon: matched.icon,
      searchKeyword: matched.keyword,
    };
  }

  if (enableNearbySuggestion && !hasSpecificLocation && cleanTitle.length > 0) {
    return {
      eligible: true,
      hasSpecificLocation: false,
      activityLabel: isEnglish ? 'Nearby places' : 'Địa điểm gần đây',
      activityIcon: 'mappin',
      searchKeyword: cleanTitle,
    };
  }

  return {
    eligible: false,
    hasSpecificLocation,
  };
}
