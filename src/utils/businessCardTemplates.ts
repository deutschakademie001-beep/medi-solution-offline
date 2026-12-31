import type { BusinessType, StoreSettings } from '../types/pos';
import { getBusinessProfile } from './businessProfiles';

export type BusinessCardSampleId =
  // Pharmacy & Medical
  | 'crimson_capsule'
  | 'interlock_pill'
  | 'emerald_medical'
  | 'royal_navy'
  // Retail / General Shop & Supermart
  | 'retail_hex_orange'
  | 'retail_mart_amber'
  | 'retail_clean_minimal'
  | 'retail_golden_crest'
  // Book Shop & Stationery
  | 'book_classic_bronze'
  | 'book_scholastic_sapphire'
  | 'book_campus_modern'
  // Wholesale & Logistics Distributor
  | 'distributor_cargo_cobalt'
  | 'distributor_industrial_slate'
  | 'distributor_commercial_teal';

export interface BusinessCardSampleDefinition {
  id: BusinessCardSampleId;
  name: string;
  subtitle: string;
  referenceImage: string;
  accentColor: string;
  accentDarkColor: string;
  accentSoftBg: string;
  businessType: BusinessType | 'all';
  logoStyle:
    | 'capsule_tablet'
    | 'interlock_capsules'
    | 'medical_cross'
    | 'shield_rx'
    | 'hex_cube'
    | 'shopping_cart'
    | 'store_crest'
    | 'retail_tag'
    | 'open_book'
    | 'quill_book'
    | 'cargo_truck'
    | 'globe_dist'
    | 'logistics_crate';
  layoutStyle: 'diagonal_capsule' | 'interlock_corp' | 'classic_split' | 'modern_stripe' | 'hex_orange_geo';
}

export interface BusinessCardCustomFields {
  templateId: BusinessCardSampleId;
  storeName: string;
  tagline: string;
  personName: string;
  jobTitle: string;
  phone: string;
  secondaryPhone: string;
  email: string;
  website: string;
  address: string;
  license: string;
  ntn: string;
}

export const BUSINESS_CARD_SAMPLES: BusinessCardSampleDefinition[] = [
  // --------------------------------------------------------------------------
  // PHARMACY & HEALTHCARE
  // --------------------------------------------------------------------------
  {
    id: 'crimson_capsule',
    name: 'Pharmacy · Crimson Capsule & Tablet',
    subtitle: 'Diagonal capsule emblem with right-edge ribbon contact icons',
    referenceImage: '/assets/aistudio/image_45aa8fe2.png',
    accentColor: '#C81E32',
    accentDarkColor: '#9E1425',
    accentSoftBg: '#FDF2F3',
    businessType: 'pharmacy',
    logoStyle: 'capsule_tablet',
    layoutStyle: 'diagonal_capsule',
  },
  {
    id: 'interlock_pill',
    name: 'Pharmacy · Ruby Interlocking Capsules',
    subtitle: 'Twin-capsule corporate pharmacy layout with square contact badges',
    referenceImage: '/assets/aistudio/image_da8e31fc.png',
    accentColor: '#D60F2A',
    accentDarkColor: '#A50A1F',
    accentSoftBg: '#FFF1F2',
    businessType: 'pharmacy',
    logoStyle: 'interlock_capsules',
    layoutStyle: 'interlock_corp',
  },
  {
    id: 'emerald_medical',
    name: 'Pharmacy · Emerald Clinical Health',
    subtitle: 'Clinical green medical crest with dual-column contact & license footer',
    referenceImage: '/assets/aistudio/image_45aa8fe2.png',
    accentColor: '#047857',
    accentDarkColor: '#065F46',
    accentSoftBg: '#ECFDF5',
    businessType: 'pharmacy',
    logoStyle: 'medical_cross',
    layoutStyle: 'classic_split',
  },
  {
    id: 'royal_navy',
    name: 'Pharmacy · Executive Navy & Gold Rx',
    subtitle: 'Executive dark navy & warm gold stripe layout for wholesale & retail chemist',
    referenceImage: '/assets/aistudio/image_da8e31fc.png',
    accentColor: '#1E3A8A',
    accentDarkColor: '#172554',
    accentSoftBg: '#EFF6FF',
    businessType: 'pharmacy',
    logoStyle: 'shield_rx',
    layoutStyle: 'modern_stripe',
  },

  // --------------------------------------------------------------------------
  // RETAIL / GENERAL SHOP & GROCERY MART
  // --------------------------------------------------------------------------
  {
    id: 'retail_hex_orange',
    name: 'Grocery · Orange Hex-Cube Corporate',
    subtitle: 'Orange & charcoal geometric ribbon, hex-cube emblem & angled accent corners',
    referenceImage: '/assets/aistudio/image_6279a31d.png',
    accentColor: '#F5821F',
    accentDarkColor: '#1F242B',
    accentSoftBg: '#FFF7ED',
    businessType: 'retail_shop',
    logoStyle: 'hex_cube',
    layoutStyle: 'hex_orange_geo',
  },
  {
    id: 'retail_mart_amber',
    name: 'Retail · Amber Supermart & Grocery',
    subtitle: 'Warm amber & charcoal retail design with cart emblem & ribbon contacts',
    referenceImage: '/assets/aistudio/image_6279a31d.png',
    accentColor: '#D97706',
    accentDarkColor: '#92400E',
    accentSoftBg: '#FFFBEB',
    businessType: 'retail_shop',
    logoStyle: 'shopping_cart',
    layoutStyle: 'diagonal_capsule',
  },
  {
    id: 'retail_clean_minimal',
    name: 'Retail · Fresh Mart & Daily Store',
    subtitle: 'Vibrant emerald & slate dual-column layout for modern retail grocers',
    referenceImage: '/assets/aistudio/image_45aa8fe2.png',
    accentColor: '#059669',
    accentDarkColor: '#064E3B',
    accentSoftBg: '#ECFDF5',
    businessType: 'retail_shop',
    logoStyle: 'retail_tag',
    layoutStyle: 'classic_split',
  },
  {
    id: 'retail_golden_crest',
    name: 'Retail · Prestige Departmental Mart',
    subtitle: 'Deep indigo & golden crest corporate retail layout with twin pillar badges',
    referenceImage: '/assets/aistudio/image_da8e31fc.png',
    accentColor: '#4338CA',
    accentDarkColor: '#1E1B4B',
    accentSoftBg: '#EEF2FF',
    businessType: 'retail_shop',
    logoStyle: 'store_crest',
    layoutStyle: 'modern_stripe',
  },

  // --------------------------------------------------------------------------
  // BOOK SHOP & STATIONERY
  // --------------------------------------------------------------------------
  // WHOLESALE & DISTRIBUTION
  // --------------------------------------------------------------------------
  {
    id: 'distributor_cargo_cobalt',
    name: 'Distributor · Enterprise Global Cargo',
    subtitle: 'Cobalt logistics layout with freight crate emblem & corporate badges',
    referenceImage: '/assets/aistudio/image_da8e31fc.png',
    accentColor: '#1D4ED8',
    accentDarkColor: '#1E293B',
    accentSoftBg: '#EFF6FF',
    businessType: 'distributor',
    logoStyle: 'cargo_truck',
    layoutStyle: 'interlock_corp',
  },
  {
    id: 'distributor_industrial_slate',
    name: 'Distributor · Industrial Wholesale Supply',
    subtitle: 'Charcoal slate & safety amber layout with left pillar branding',
    referenceImage: '/assets/aistudio/image_da8e31fc.png',
    accentColor: '#D97706',
    accentDarkColor: '#0F172A',
    accentSoftBg: '#F8FAFC',
    businessType: 'distributor',
    logoStyle: 'logistics_crate',
    layoutStyle: 'modern_stripe',
  },
  {
    id: 'distributor_commercial_teal',
    name: 'Distributor · Commercial Supply Agency',
    subtitle: 'Teal & platinum dual-column B2B wholesale layout with license info',
    referenceImage: '/assets/aistudio/image_45aa8fe2.png',
    accentColor: '#0D9488',
    accentDarkColor: '#115E59',
    accentSoftBg: '#F0FDFA',
    businessType: 'distributor',
    logoStyle: 'globe_dist',
    layoutStyle: 'classic_split',
  },
];

export function getBusinessCardSample(id?: string): BusinessCardSampleDefinition {
  return (
    BUSINESS_CARD_SAMPLES.find((s) => s.id === id) || BUSINESS_CARD_SAMPLES[0]
  );
}

export function getBusinessCardSamplesForBusiness(
  businessType?: BusinessType
): BusinessCardSampleDefinition[] {
  if (!businessType) return BUSINESS_CARD_SAMPLES;
  const filtered = BUSINESS_CARD_SAMPLES.filter(
    (s) => s.businessType === businessType || s.businessType === 'all'
  );
  return filtered.length > 0 ? filtered : BUSINESS_CARD_SAMPLES;
}

export function getDefaultTemplateForBusinessType(
  businessType?: BusinessType
): BusinessCardSampleId {
  switch (businessType) {
    case 'retail_shop':
      return 'retail_hex_orange';
    case 'distributor':
      return 'distributor_cargo_cobalt';
    case 'pharmacy':
    default:
      return 'crimson_capsule';
  }
}

export function createDefaultBusinessCardFields(
  store: StoreSettings,
  ownerName?: string,
  preferredTemplateId?: BusinessCardSampleId
): BusinessCardCustomFields {
  const profile = getBusinessProfile(store);
  const bType = profile.id;
  const templateId = preferredTemplateId || getDefaultTemplateForBusinessType(bType);

  const cleanStoreName = (store.name || profile.defaultStoreName).trim();
  const slug =
    cleanStoreName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '')
      .slice(0, 22) || 'store';

  let defaultJobTitle = 'Proprietor & Manager';
  let defaultPerson = ownerName?.trim() || 'Proprietor';
  if (bType === 'pharmacy') {
    defaultJobTitle = 'Chief Pharmacist & Proprietor';
    if (!ownerName) defaultPerson = 'Chief Pharmacist / Proprietor';
  } else if (bType === 'retail_shop') {
    defaultJobTitle = 'Store Manager & Owner';
    if (!ownerName) defaultPerson = 'Store Manager';
  } else if (bType === 'distributor') {
    defaultJobTitle = 'Managing Director / Distribution Lead';
    if (!ownerName) defaultPerson = 'Distribution Director';
  }

  return {
    templateId,
    storeName: cleanStoreName,
    tagline: (store.tagline || profile.defaultTagline).trim(),
    personName: defaultPerson,
    jobTitle: defaultJobTitle,
    phone: (store.phone || '+92 300 1234567').trim(),
    secondaryPhone: '',
    email: `info@${slug}.com`,
    website: `www.${slug}.com`,
    address: (store.address || 'Main Commercial Market').trim(),
    license: (store.license || '').trim(),
    ntn: (store.ntn || '').trim(),
  };
}

export function splitCompanyNameParts(name: string): { firstPart: string; secondPart: string } {
  const cleaned = (name || 'STORE').trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length <= 1) {
    return { firstPart: words[0] || 'STORE', secondPart: 'ENTERPRISE' };
  }
  const mid = Math.ceil(words.length / 2);
  return {
    firstPart: words.slice(0, mid).join(' '),
    secondPart: words.slice(mid).join(' '),
  };
}

/**
 * Wraps text into lines guaranteed not to exceed `maxWidth` using the caller's
 * width measurement function. Handles comma-joined segments without spaces
 * (e.g. "2,kherapul,near") and ultra-long continuous tokens cleanly.
 */
export function wrapTextLinesWithMeasure(
  text: string,
  maxWidth: number,
  measureWidth: (candidate: string) => number,
  maxLines = 2
): string[] {
  const normalized = (text || '').replace(/\s+/g, ' ').trim();
  if (!normalized || maxLines < 1) return [];
  if (measureWidth(normalized) <= maxWidth) return [normalized];

  // Tokenize preserving spaces and post-comma/slash breaks so tight addresses wrap naturally
  const rawSegments = normalized.split(/(\s+|[,;/])/g).filter(Boolean);
  const tokens: string[] = [];
  for (let i = 0; i < rawSegments.length; i++) {
    const seg = rawSegments[i];
    if (/^\s+$/.test(seg)) continue;
    // Attach trailing comma/slash to preceding segment so it stays on the end of a line
    if ((seg === ',' || seg === ';' || seg === '/') && tokens.length > 0) {
      tokens[tokens.length - 1] = `${tokens[tokens.length - 1]}${seg}`;
    } else {
      tokens.push(seg);
    }
  }

  // Sub-split any atomic token that alone exceeds maxWidth
  const safeTokens: string[] = [];
  for (const tok of tokens) {
    if (measureWidth(tok) <= maxWidth) {
      safeTokens.push(tok);
      continue;
    }
    let chunk = '';
    for (const ch of tok) {
      const candidate = chunk + ch;
      if (chunk && measureWidth(candidate) > maxWidth) {
        safeTokens.push(chunk);
        chunk = ch;
      } else {
        chunk = candidate;
      }
    }
    if (chunk) safeTokens.push(chunk);
  }

  const lines: string[] = [];
  let current = '';

  const joinToken = (base: string, next: string) => {
    if (!base) return next;
    // If base ends with a trailing slash/hyphen and next is short segment, avoid awkward extra space when unnecessary; otherwise space
    return `${base} ${next}`;
  };

  for (let i = 0; i < safeTokens.length; i++) {
    const tok = safeTokens[i];
    const candidate = joinToken(current, tok);
    if (!current || measureWidth(candidate) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      if (lines.length === maxLines) {
        // Append ellipsis cleanly inside maxWidth to indicate remaining clipped tokens
        let last = lines[maxLines - 1];
        while (last.length > 1 && measureWidth(`${last}…`) > maxWidth) {
          last = last.slice(0, -1).trimEnd();
        }
        lines[maxLines - 1] = `${last}…`;
        return lines;
      }
      current = tok;
    }
  }

  if (current) {
    if (lines.length < maxLines) {
      lines.push(current);
    } else {
      let last = lines[maxLines - 1];
      while (last.length > 1 && measureWidth(`${last}…`) > maxWidth) {
        last = last.slice(0, -1).trimEnd();
      }
      lines[maxLines - 1] = `${last}…`;
    }
  }

  return lines;
}

export function formatCardShareText(
  fields: BusinessCardCustomFields,
  options?: { licenseLabel?: string; showLicense?: boolean; defaultStoreName?: string }
): string {
  const sample = getBusinessCardSample(fields.templateId);
  const sampleBiz = sample.businessType === 'all' ? undefined : sample.businessType;
  const sampleProfile = getBusinessProfile(sampleBiz);
  const showLicense = options?.showLicense ?? (sampleBiz ? sampleProfile.showLicenseField : true);
  const licenseLabel =
    options?.licenseLabel || (sampleBiz ? sampleProfile.labels.licenseField : 'License');
  const lines = [
    fields.storeName || options?.defaultStoreName || sampleProfile.defaultStoreName,
    fields.tagline ? `${fields.tagline}` : '',
    fields.personName
      ? `${fields.personName}${fields.jobTitle ? ` (${fields.jobTitle})` : ''}`
      : '',
    fields.phone
      ? `Phone / WhatsApp: ${fields.phone}${fields.secondaryPhone ? ` / ${fields.secondaryPhone}` : ''}`
      : '',
    fields.email ? `Email: ${fields.email}` : '',
    fields.address ? `Address: ${fields.address}` : '',
    fields.website ? `Website: ${fields.website}` : '',
    showLicense && fields.license ? `${licenseLabel}: ${fields.license}` : '',
    fields.ntn ? `NTN: ${fields.ntn}` : '',
  ];
  return lines.filter(Boolean).join('\n');
}

export const BUSINESS_CARD_STORAGE_KEY = 'medi_solution_business_card_v1';

export function readSavedBusinessCardFields(): BusinessCardCustomFields | null {
  try {
    const raw = localStorage.getItem(BUSINESS_CARD_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BusinessCardCustomFields> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    const validIds: BusinessCardSampleId[] = [
      'crimson_capsule',
      'interlock_pill',
      'emerald_medical',
      'royal_navy',
      'retail_hex_orange',
      'retail_mart_amber',
      'retail_clean_minimal',
      'retail_golden_crest',
      'book_classic_bronze',
      'book_scholastic_sapphire',
      'book_campus_modern',
      'distributor_cargo_cobalt',
      'distributor_industrial_slate',
      'distributor_commercial_teal',
    ];
    const templateId = validIds.includes(parsed.templateId as BusinessCardSampleId)
      ? (parsed.templateId as BusinessCardSampleId)
      : 'crimson_capsule';
    return {
      templateId,
      storeName: typeof parsed.storeName === 'string' ? parsed.storeName : '',
      tagline: typeof parsed.tagline === 'string' ? parsed.tagline : '',
      personName: typeof parsed.personName === 'string' ? parsed.personName : '',
      jobTitle: typeof parsed.jobTitle === 'string' ? parsed.jobTitle : '',
      phone: typeof parsed.phone === 'string' ? parsed.phone : '',
      secondaryPhone: typeof parsed.secondaryPhone === 'string' ? parsed.secondaryPhone : '',
      email: typeof parsed.email === 'string' ? parsed.email : '',
      website: typeof parsed.website === 'string' ? parsed.website : '',
      address: typeof parsed.address === 'string' ? parsed.address : '',
      license: typeof parsed.license === 'string' ? parsed.license : '',
      ntn: typeof parsed.ntn === 'string' ? parsed.ntn : '',
    };
  } catch {
    return null;
  }
}

export function writeSavedBusinessCardFields(fields: BusinessCardCustomFields): void {
  try {
    localStorage.setItem(BUSINESS_CARD_STORAGE_KEY, JSON.stringify(fields));
  } catch {}
}

/**
 * Packs a single high-resolution A4 portrait JPEG (e.g. 2480x3508 @ 300 DPI)
 * into a standards-compliant PDF 1.4 byte array (595.28 x 841.89 pt).
 */
export function packA4SheetJpegToPdf(
  jpegBytes: Uint8Array,
  imgWidth: number,
  imgHeight: number
): Uint8Array {
  const a4W = 595.28;
  const a4H = 841.89;
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let byteLen = 0;

  const pushStr = (s: string) => {
    const b = enc.encode(s);
    chunks.push(b);
    byteLen += b.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    byteLen += b.length;
  };

  pushStr('%PDF-1.4\n');
  offsets.push(byteLen); // 1
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  offsets.push(byteLen); // 2
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  offsets.push(byteLen); // 3
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${a4W} ${a4H}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  offsets.push(byteLen); // 4
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgWidth} /Height ${imgHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushStr('\nendstream\nendobj\n');

  const contentStream = `q\n${a4W} 0 0 ${a4H} 0 0 cm\n/Im0 Do\nQ\n`;
  offsets.push(byteLen); // 5
  pushStr(
    `5 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`
  );

  const xrefStart = byteLen;
  pushStr(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (let i = 1; i < offsets.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`);

  const out = new Uint8Array(byteLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}
