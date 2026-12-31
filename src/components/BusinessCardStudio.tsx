import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  CreditCard,
  Download,
  Edit3,
  FileText,
  Grid,
  Info,
  Layers,
  Printer,
  RotateCcw,
  Share2,
} from 'lucide-react';
import type { BusinessType, StoreSettings } from '../types/pos';
import {
  BUSINESS_CARD_SAMPLES,
  createDefaultBusinessCardFields,
  formatCardShareText,
  getBusinessCardSample,
  getDefaultTemplateForBusinessType,
  packA4SheetJpegToPdf,
  readSavedBusinessCardFields,
  splitCompanyNameParts,
  wrapTextLinesWithMeasure,
  writeSavedBusinessCardFields,
  type BusinessCardCustomFields,
  type BusinessCardSampleDefinition,
  type BusinessCardSampleId,
} from '../utils/businessCardTemplates';
import { getBusinessProfile } from '../utils/businessProfiles';

interface BusinessCardStudioProps {
  store: StoreSettings;
  ownerName?: string;
  embeddedInSettings?: boolean;
  preferredSampleId?: BusinessCardSampleId;
  onOpenThermalBusinessCard?: (fields: BusinessCardCustomFields) => void;
  onEditStoreSettings?: () => void;
  onNotify?: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

type PrintLayoutMode = 'front_back' | 'sheet_8up';

function CapsuleTabletEmblem({
  color,
  cutoutColor = '#FFFFFF',
  className = 'w-16 h-16',
}: {
  color: string;
  cutoutColor?: string;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 120 120" className={className} aria-hidden="true">
      {/* Diagonal two-tone capsule */}
      <g transform="rotate(42 64 46)">
        <rect x="44" y="12" width="40" height="72" rx="20" fill={color} />
        <rect x="42" y="45" width="44" height="5" fill={cutoutColor} />
      </g>
      {/* Round scored tablet below with cross lines */}
      <circle cx="46" cy="88" r="22" fill={color} />
      <g transform="rotate(22 46 88)">
        <rect x="22" y="85.5" width="48" height="5" fill={cutoutColor} />
        <rect x="43.5" y="64" width="5" height="48" fill={cutoutColor} />
      </g>
    </svg>
  );
}

function InterlockingCapsulesEmblem({
  color,
  bgColor = '#FFFFFF',
  className = 'w-16 h-16',
}: {
  color: string;
  bgColor?: string;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 140 110" className={className} aria-hidden="true">
      {/* Tilted left capsule */}
      <g transform="rotate(-58 58 54)">
        <rect
          x="36"
          y="12"
          width="44"
          height="84"
          rx="22"
          fill={bgColor}
          stroke={color}
          strokeWidth="6.5"
        />
        <path
          d="M36 54 H80 V74 A22 22 0 0 1 58 96 A22 22 0 0 1 36 74 Z"
          fill={color}
        />
      </g>
      {/* Horizontal right capsule */}
      <g>
        <rect
          x="44"
          y="44"
          width="84"
          height="44"
          rx="22"
          fill={bgColor}
          stroke={color}
          strokeWidth="6.5"
        />
        <path
          d="M44 66 A22 22 0 0 1 66 44 H86 V88 H66 A22 22 0 0 1 44 66 Z"
          fill={color}
        />
        <line
          x1="86"
          y1="44"
          x2="86"
          y2="88"
          stroke={color}
          strokeWidth="5"
        />
      </g>
    </svg>
  );
}

function MedicalCrossEmblem({
  color,
  cutoutColor = '#FFFFFF',
  className = 'w-16 h-16',
}: {
  color: string;
  cutoutColor?: string;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 120 120" className={className} aria-hidden="true">
      <rect x="14" y="14" width="92" height="92" rx="24" fill={color} />
      <rect x="48" y="28" width="24" height="64" rx="6" fill={cutoutColor} />
      <rect x="28" y="48" width="64" height="24" rx="6" fill={cutoutColor} />
    </svg>
  );
}

function ShieldRxEmblem({
  color,
  cutoutColor = '#FFFFFF',
  className = 'w-16 h-16',
}: {
  color: string;
  cutoutColor?: string;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 120 120" className={className} aria-hidden="true">
      <path
        d="M60 10 L102 26 V58 C102 84 84 102 60 112 C36 102 18 84 18 58 V26 Z"
        fill={color}
      />
      <text
        x="60"
        y="74"
        textAnchor="middle"
        fill={cutoutColor}
        fontSize="44"
        fontWeight="900"
        fontFamily="serif"
      >
        Rx
      </text>
    </svg>
  );
}

function ShoppingCartEmblem({
  color,
  cutoutColor = '#FFFFFF',
  className = 'w-16 h-16',
}: {
  color: string;
  cutoutColor?: string;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 120 120" className={className} aria-hidden="true">
      <rect x="14" y="14" width="92" height="92" rx="24" fill={color} />
      <path
        d="M32 38 h12 l10 30 h34 l8 -22 h-46"
        fill="none"
        stroke={cutoutColor}
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="56" cy="78" r="6" fill={cutoutColor} />
      <circle cx="82" cy="78" r="6" fill={cutoutColor} />
    </svg>
  );
}

function OpenBookEmblem({
  color,
  cutoutColor = '#FFFFFF',
  className = 'w-16 h-16',
}: {
  color: string;
  cutoutColor?: string;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 120 120" className={className} aria-hidden="true">
      <rect x="14" y="14" width="92" height="92" rx="24" fill={color} />
      <path
        d="M60 40 C50 34 36 34 30 38 V78 C36 74 50 74 60 80 C70 74 84 74 90 78 V38 C84 34 70 34 60 40 Z"
        fill="none"
        stroke={cutoutColor}
        strokeWidth="5.5"
        strokeLinejoin="round"
      />
      <line x1="60" y1="40" x2="60" y2="80" stroke={cutoutColor} strokeWidth="5.5" />
    </svg>
  );
}

function CargoCrateEmblem({
  color,
  cutoutColor = '#FFFFFF',
  className = 'w-16 h-16',
}: {
  color: string;
  cutoutColor?: string;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 120 120" className={className} aria-hidden="true">
      <rect x="14" y="14" width="92" height="92" rx="24" fill={color} />
      <path
        d="M60 30 L88 44 V74 L60 88 L32 74 V44 Z"
        fill="none"
        stroke={cutoutColor}
        strokeWidth="5.5"
        strokeLinejoin="round"
      />
      <line x1="60" y1="30" x2="60" y2="60" stroke={cutoutColor} strokeWidth="5" />
      <line x1="60" y1="60" x2="88" y2="44" stroke={cutoutColor} strokeWidth="5" />
      <line x1="60" y1="60" x2="32" y2="44" stroke={cutoutColor} strokeWidth="5" />
      <line x1="60" y1="60" x2="60" y2="88" stroke={cutoutColor} strokeWidth="5" />
    </svg>
  );
}

function HexCubeEmblem({
  color = '#F5821F',
  darkColor = '#1F242B',
  cutoutColor = '#FFFFFF',
  className = 'w-16 h-16',
}: {
  color?: string;
  darkColor?: string;
  cutoutColor?: string;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 120 120" className={className} aria-hidden="true">
      {/* Outer Orange Hexagon Outline */}
      <polygon
        points="60,8 106,34 106,86 60,112 14,86 14,34"
        fill="none"
        stroke={color}
        strokeWidth="8"
        strokeLinejoin="miter"
      />
      {/* Inner 3D Isometric Charcoal Cube */}
      <polygon
        points="60,25 89,42 89,78 60,95 31,78 31,42"
        fill={darkColor}
      />
      {/* Crisp White Isometric Y-Split */}
      <line x1="60" y1="60" x2="29" y2="41" stroke={cutoutColor} strokeWidth="6" strokeLinecap="butt" />
      <line x1="60" y1="60" x2="91" y2="41" stroke={cutoutColor} strokeWidth="6" strokeLinecap="butt" />
      <line x1="60" y1="60" x2="60" y2="97" stroke={cutoutColor} strokeWidth="6" strokeLinecap="butt" />
    </svg>
  );
}

function DynamicCardEmblem({
  logoStyle,
  color,
  cutoutColor = '#FFFFFF',
  className,
}: {
  logoStyle: BusinessCardSampleDefinition['logoStyle'];
  color: string;
  cutoutColor?: string;
  className?: string;
}) {
  switch (logoStyle) {
    case 'hex_cube':
      return <HexCubeEmblem color={color} darkColor="#1F242B" cutoutColor={cutoutColor} className={className} />;
    case 'shopping_cart':
    case 'retail_tag':
    case 'store_crest':
      return <ShoppingCartEmblem color={color} cutoutColor={cutoutColor} className={className} />;
    case 'open_book':
    case 'quill_book':
      return <OpenBookEmblem color={color} cutoutColor={cutoutColor} className={className} />;
    case 'cargo_truck':
    case 'logistics_crate':
    case 'globe_dist':
      return <CargoCrateEmblem color={color} cutoutColor={cutoutColor} className={className} />;
    case 'interlock_capsules':
      return <InterlockingCapsulesEmblem color={color} bgColor={cutoutColor} className={className} />;
    case 'medical_cross':
      return <MedicalCrossEmblem color={color} cutoutColor={cutoutColor} className={className} />;
    case 'shield_rx':
      return <ShieldRxEmblem color={color} cutoutColor={cutoutColor} className={className} />;
    case 'capsule_tablet':
    default:
      return <CapsuleTabletEmblem color={color} cutoutColor={cutoutColor} className={className} />;
  }
}

function ContactSvgIcon({
  type,
  color = 'currentColor',
  className = 'w-3.5 h-3.5',
}: {
  type: 'phone' | 'mail' | 'pin' | 'globe';
  color?: string;
  className?: string;
}) {
  if (type === 'phone') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" className={className}>
        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92z" />
      </svg>
    );
  }
  if (type === 'mail') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" className={className}>
        <rect x="2" y="4" width="20" height="16" rx="2" />
        <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
      </svg>
    );
  }
  if (type === 'pin') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" className={className}>
        <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
        <circle cx="12" cy="10" r="3" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" className={className}>
      <circle cx="12" cy="12" r="10" />
      <path d="M2 12h20" />
      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
    </svg>
  );
}

export const BusinessCardSurface: React.FC<{
  sample: BusinessCardSampleDefinition;
  fields: BusinessCardCustomFields;
  side: 'front' | 'back';
  compact?: boolean;
  businessType?: BusinessType;
}> = ({ sample, fields, side, compact = false, businessType }) => {
  const sampleProfile = getBusinessProfile(
    sample.businessType === 'all' ? businessType : sample.businessType
  );
  const { firstPart, secondPart } = splitCompanyNameParts(fields.storeName);
  const displayAddress = (fields.address || sampleProfile.labels.sampleAddress).replace(/,(?=\S)/g, ', ');

  // GROCERY BRAND SUITE: Orange & Charcoal Geometric Hex-Cube (Matches Attached Reference Image)
  if (sample.layoutStyle === 'hex_orange_geo') {
    const orange = sample.accentColor || '#F5821F';
    const charcoal = sample.accentDarkColor || '#1F242B';

    if (side === 'back') {
      return (
        <div className="relative w-full aspect-[1.75/1] bg-white overflow-hidden select-none shadow-md border border-slate-200 [container-type:inline-size]">
          {/* Center Brand Identity */}
          <div className="absolute inset-x-[8%] top-[8%] bottom-[26%] flex flex-col items-center justify-center text-center">
            <HexCubeEmblem
              color={orange}
              darkColor={charcoal}
              cutoutColor="#FFFFFF"
              className="w-[15.5cqw] h-[15.5cqw] mb-[1.3cqw] shrink-0"
            />
            <div
              className="text-[4.4cqw] font-black uppercase tracking-[0.06em] leading-none truncate max-w-full"
              style={{ color: orange }}
            >
              {firstPart}
            </div>
            <div
              className="text-[2.4cqw] tracking-[0.32em] font-extrabold uppercase mt-[0.8cqw] leading-none truncate max-w-full"
              style={{ color: charcoal }}
            >
              {secondPart}
            </div>
          </div>

          {/* Bottom Orange Email Ribbon + Charcoal Parallelogram Accent */}
          <div className="absolute inset-x-0 bottom-[8.5%] h-[12.8%] flex items-center">
            <svg
              viewBox="0 0 1050 84"
              preserveAspectRatio="none"
              className="absolute inset-0 w-full h-full pointer-events-none"
              aria-hidden="true"
            >
              <polygon points="0,0 645,0 688,84 0,84" fill={orange} />
              <polygon points="658,0 718,0 762,84 702,84" fill={charcoal} />
            </svg>
            <div className="relative z-10 pl-[7%] pr-[34%] w-full truncate font-bold text-white text-[2.4cqw] leading-none">
              {fields.email || fields.website || 'store@grocerymart.com'}
            </div>
          </div>
        </div>
      );
    }

    // Front Side
    const contactRows: Array<{ icon: 'phone' | 'mail' | 'globe' | 'pin'; val: string }> = [
      { icon: 'phone', val: fields.phone || '+92 300 1234567' },
      { icon: 'mail', val: fields.email || 'info@grocerymart.com' },
      { icon: 'globe', val: fields.website || 'www.grocerymart.com' },
      { icon: 'pin', val: displayAddress },
    ];

    return (
      <div className="relative w-full aspect-[1.75/1] bg-white overflow-hidden select-none shadow-md border border-slate-200 [container-type:inline-size]">
        {/* Geometric Accents Overlay (Top Ribbon + Top-Right Diagonals + Bottom Edge Bar) */}
        <svg
          viewBox="0 0 1050 600"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          {/* Top-left angled orange ribbon */}
          <polygon points="0,58 725,58 872,208 0,208" fill={orange} />
          {/* Top-right diagonal charcoal stripe */}
          <polygon points="704,0 754,0 1050,296 1050,346" fill={charcoal} />
          {/* Top-right orange corner triangle */}
          <polygon points="780,0 1050,0 1050,270" fill={orange} />
          {/* Bottom-left angled charcoal bar */}
          <polygon points="0,552 544,552 588,596 0,596" fill={charcoal} />
          {/* Bottom-right thin orange extension line */}
          <rect x="572" y="576" width="478" height="9" fill={orange} />
        </svg>

        {/* Top Header Text inside Orange Ribbon */}
        <div className="absolute top-[10.5%] left-[6.8%] right-[28%] h-[23%] z-10 flex flex-col justify-center">
          <div
            className="text-[4.3cqw] font-black uppercase tracking-tight leading-none truncate"
            style={{ color: charcoal }}
          >
            {fields.personName || 'YOUR NAME'}
          </div>
          <div className="flex items-center gap-[1.1cqw] mt-[0.9cqw]">
            <span className="text-[2.05cqw] font-bold uppercase tracking-[0.06em] text-white truncate leading-none">
              {fields.jobTitle || 'PROPRIETOR & MANAGER'}
            </span>
            <span className="inline-flex items-center shrink-0">
              <span className="w-[3.6cqw] h-[0.45cqw] inline-block" style={{ backgroundColor: charcoal }} />
              <span className="w-[5.8cqw] h-[0.35cqw] bg-white/90 inline-block" />
            </span>
          </div>
        </div>

        {/* Middle Row: Left 4 Orange-Badge Contact Rows, Right Hex-Cube Brand Mark */}
        <div className="absolute top-[37.5%] bottom-[10%] left-[6.8%] right-[5%] z-10 grid grid-cols-12 items-center gap-[1.5cqw]">
          <div className="col-span-7 space-y-[1.45cqw] min-w-0">
            {contactRows.map((row, idx) => (
              <div key={idx} className="flex items-center gap-[1.5cqw] min-w-0">
                <div
                  className="w-[3.2cqw] h-[3.2cqw] rounded-[0.55cqw] flex items-center justify-center shrink-0"
                  style={{ backgroundColor: orange }}
                >
                  <ContactSvgIcon
                    type={row.icon}
                    color="#FFFFFF"
                    className="w-[1.95cqw] h-[1.95cqw]"
                  />
                </div>
                <span className="text-[2.1cqw] font-semibold text-slate-700 leading-none truncate min-w-0 flex-1">
                  {row.val}
                </span>
              </div>
            ))}
          </div>

          <div className="col-span-5 flex flex-col items-center justify-center text-center min-w-0 pl-[0.8cqw]">
            <HexCubeEmblem
              color={orange}
              darkColor={charcoal}
              cutoutColor="#FFFFFF"
              className="w-[12.2cqw] h-[12.2cqw] mb-[0.9cqw] shrink-0"
            />
            <div
              className="text-[2.9cqw] font-black uppercase tracking-[0.04em] leading-tight truncate max-w-full"
              style={{ color: orange }}
            >
              {firstPart}
            </div>
            <div
              className="text-[1.85cqw] tracking-[0.26em] font-extrabold uppercase leading-tight truncate max-w-full mt-[0.3cqw]"
              style={{ color: charcoal }}
            >
              {secondPart}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // SAMPLE 1: Crimson Capsule & Tablet (Matches Attached Reference Image 1)
  if (sample.layoutStyle === 'diagonal_capsule') {
    if (side === 'front') {
      return (
        <div
          className="relative w-full aspect-[1.75/1] bg-white text-slate-900 rounded-lg overflow-hidden border border-slate-200 select-none flex flex-col justify-between"
          style={{ color: sample.accentColor }}
        >
          {/* Top-left Name + Position with left-edge underline bar */}
          <div className="pt-[6%] pr-[6%]">
            <div
              className="inline-block max-w-[92%] pl-[8%] pr-2.5 pb-1.5 border-b-[2.5px]"
              style={{ borderColor: sample.accentColor }}
            >
              <div
                className={`${
                  compact ? 'text-xs truncate' : 'text-base sm:text-xl break-words leading-tight'
                } font-normal tracking-wide uppercase`}
              >
                {fields.personName || 'NAME SURNAME'}
              </div>
              <div
                className={`${
                  compact ? 'text-[8px] truncate' : 'text-[10px] sm:text-xs break-words leading-snug'
                } tracking-wider uppercase text-right font-medium opacity-90`}
              >
                {fields.jobTitle || sampleProfile.labels.defaultJobTitle.toUpperCase()}
              </div>
            </div>
          </div>

          {/* Lower body: Left dynamic emblem, Right contact lines with right-edge ribbon circles */}
          <div className="flex items-center justify-between pl-[6%] pb-[5%] gap-2 min-w-0">
            <div className="shrink-0 flex flex-col items-center">
              <DynamicCardEmblem
                logoStyle={sample.logoStyle}
                color={sample.accentColor}
                cutoutColor="#FFFFFF"
                className={compact ? 'w-10 h-10' : 'w-14 h-14 sm:w-18 sm:h-18'}
              />
            </div>

            <div className="flex-1 min-w-0 flex flex-col items-end gap-1">
              {[
                { icon: 'phone' as const, text: fields.phone || '+92 300 1234567' },
                { icon: 'mail' as const, text: fields.email || sampleProfile.labels.sampleEmail },
                { icon: 'pin' as const, text: displayAddress },
                {
                  icon: 'globe' as const,
                  text:
                    fields.license
                      ? `${sampleProfile.showLicenseField ? 'Lic' : 'Reg'}: ${fields.license}${fields.ntn ? ` · NTN: ${fields.ntn}` : ''}`
                      : fields.website || sampleProfile.labels.sampleWebsite,
                },
              ].map((row, idx) => (
                <div key={idx} className="flex items-center justify-end gap-1.5 w-full min-w-0">
                  <span
                    className={`${
                      compact
                        ? 'text-[7px] truncate'
                        : 'text-[8.5px] sm:text-[9.5px] leading-tight break-words line-clamp-3'
                    } font-medium text-right max-w-[84%]`}
                    style={{ color: '#8F1D2C' }}
                  >
                    {row.text}
                  </span>
                  <div className="flex items-center shrink-0">
                    <div
                      className={`${
                        compact ? 'w-3.5 h-3.5' : 'w-5 h-5'
                      } rounded-full bg-white border-[1.5px] flex items-center justify-center z-10 -mr-1`}
                      style={{ borderColor: sample.accentColor }}
                    >
                      <ContactSvgIcon
                        type={row.icon}
                        color={sample.accentColor}
                        className={compact ? 'w-2 h-2' : 'w-2.5 h-2.5'}
                      />
                    </div>
                    <div
                      className={`${compact ? 'w-3 h-2.5' : 'w-4 sm:w-5 h-3.5'}`}
                      style={{ backgroundColor: sample.accentColor }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    }

    // Back Side for Sample 1: Solid Crimson with centered Dynamic Emblem + CREATIVE BUSINESS
    return (
      <div
        className="relative w-full aspect-[1.75/1] text-white rounded-lg overflow-hidden border border-slate-200 select-none flex flex-col items-center justify-center p-4 text-center"
        style={{ backgroundColor: sample.accentColor }}
      >
        <DynamicCardEmblem
          logoStyle={sample.logoStyle}
          color="#FFFFFF"
          cutoutColor={sample.accentColor}
          className={compact ? 'w-11 h-11 mb-1' : 'w-18 h-18 sm:w-20 sm:h-20 mb-2'}
        />
        <div className={`${compact ? 'text-xs' : 'text-base sm:text-xl'} tracking-wide uppercase leading-tight px-2 break-words`}>
          <span className="font-light">{firstPart} </span>
          <span className="font-extrabold">{secondPart}</span>
        </div>
        <div className={`${compact ? 'text-[7px] line-clamp-1' : 'text-[9px] sm:text-[11px] line-clamp-2 leading-snug'} uppercase tracking-[0.14em] text-white/90 mt-1 px-2`}>
          {fields.tagline || 'YOUR TAGLINE HERE'}
        </div>
      </div>
    );
  }

  // SAMPLE 2: Ruby Interlocking Capsules (Matches Attached Reference Image 2)
  if (sample.layoutStyle === 'interlock_corp') {
    if (side === 'back') {
      return (
        <div
          className="relative w-full aspect-[1.75/1] text-white rounded-lg overflow-hidden border border-slate-200 select-none flex flex-col items-center justify-center p-4 text-center"
          style={{
            background: `linear-gradient(135deg, ${sample.accentColor} 0%, ${sample.accentDarkColor} 100%)`,
          }}
        >
          <DynamicCardEmblem
            logoStyle={sample.logoStyle}
            color="#FFFFFF"
            cutoutColor={sample.accentColor}
            className={compact ? 'w-14 h-11 mb-1.5' : 'w-24 h-20 sm:w-28 sm:h-22 mb-2'}
          />
          <div className={`${compact ? 'text-xs truncate max-w-full' : 'text-lg sm:text-2xl break-words leading-tight'} font-extrabold tracking-wide uppercase px-2`}>
            {fields.storeName || 'COMPANY NAME'}
          </div>
          <div className="flex items-center justify-center gap-2 mt-1 w-full max-w-[85%]">
            <span className="h-[1px] flex-1 bg-white/70" />
            <span className={`${compact ? 'text-[6px]' : 'text-[9px] sm:text-[10px]'} font-bold uppercase tracking-widest text-white/95 truncate`}>
              {fields.tagline || 'YOUR COMPANY SLOGAN'}
            </span>
            <span className="h-[1px] flex-1 bg-white/70" />
          </div>
        </div>
      );
    }

    // Front Side for Sample 2: White card, Top-left interlocking red capsules + COMPANY NAME + horizontal line, Bottom-left YOUR NAME, Right red square icons
    return (
      <div className="relative w-full aspect-[1.75/1] bg-white text-slate-900 rounded-lg overflow-hidden border border-slate-200 select-none p-[6.5%] flex flex-col justify-between">
        {/* Top Header: Dynamic Emblem + Company Name + Horizontal line */}
        <div className="flex items-end gap-2 w-full min-w-0">
          <DynamicCardEmblem
            logoStyle={sample.logoStyle}
            color={sample.accentColor}
            cutoutColor="#FFFFFF"
            className={compact ? 'w-9 h-7 shrink-0' : 'w-14 h-11 sm:w-15 sm:h-12 shrink-0'}
          />
          <div className="min-w-0 max-w-[52%] leading-none pb-0.5">
            <div className={`${compact ? 'text-[9px]' : 'text-xs sm:text-sm'} font-extrabold uppercase tracking-tight text-slate-900 truncate`}>
              {firstPart}
            </div>
            <div className={`${compact ? 'text-[9px]' : 'text-xs sm:text-sm'} font-extrabold uppercase tracking-tight text-slate-900 truncate`}>
              {secondPart}
            </div>
          </div>
          <div className="flex-1 min-w-[20px] h-[1.5px] bg-slate-700 mb-1 ml-1" />
        </div>

        {/* Middle & Bottom: Left person name, Right contact blocks with red square badges */}
        <div className="flex items-end justify-between gap-2.5 w-full min-w-0">
          <div className="w-[41%] shrink-0 min-w-0">
            <div
              className={`${
                compact ? 'text-[10px] truncate' : 'text-[11px] sm:text-[12.5px] break-words leading-tight'
              } font-extrabold uppercase tracking-tight`}
              style={{ color: sample.accentColor }}
            >
              {fields.personName || 'YOUR NAME'}
            </div>
            <div
              className={`${
                compact ? 'text-[6px] truncate' : 'text-[7px] sm:text-[8px] break-words leading-snug mt-0.5'
              } font-semibold uppercase tracking-wider text-slate-600`}
            >
              {fields.jobTitle || sampleProfile.labels.defaultJobTitle.toUpperCase()}
            </div>
            {(fields.license || fields.ntn) && (
              <div
                className={`${
                  compact ? 'text-[5.5px] truncate' : 'text-[6.5px] sm:text-[7.5px] break-words leading-tight'
                } font-mono text-slate-500 mt-1`}
              >
                {fields.license ? `${sampleProfile.showLicenseField ? 'Lic' : 'Reg'}: ${fields.license}` : ''}
                {fields.license && fields.ntn ? ' · ' : ''}
                {fields.ntn ? `NTN: ${fields.ntn}` : ''}
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0 flex flex-col gap-1.5">
            {[
              {
                icon: 'phone' as const,
                line1: fields.phone || '+92 300 1234567',
                line2: fields.secondaryPhone || 'WhatsApp / Helpline',
              },
              {
                icon: 'globe' as const,
                line1: fields.email || sampleProfile.labels.sampleEmail,
                line2: fields.website || sampleProfile.labels.sampleWebsite,
              },
              {
                icon: 'pin' as const,
                line1: displayAddress,
                line2: fields.tagline || sampleProfile.defaultTagline,
              },
            ].map((item, idx) => (
              <div key={idx} className="flex items-start gap-2 min-w-0">
                <div
                  className={`${
                    compact ? 'w-4 h-4' : 'w-5 h-5 sm:w-5.5 sm:h-5.5 mt-0.5'
                  } shrink-0 flex items-center justify-center text-white rounded-[2px]`}
                  style={{ backgroundColor: sample.accentColor }}
                >
                  <ContactSvgIcon
                    type={item.icon}
                    color="#FFFFFF"
                    className={compact ? 'w-2.5 h-2.5' : 'w-3 h-3'}
                  />
                </div>
                <div className="min-w-0 flex-1 leading-tight">
                  <div
                    className={`${
                      compact
                        ? 'text-[6.5px] truncate'
                        : 'text-[7.5px] sm:text-[8.5px] break-words line-clamp-3 leading-tight'
                    } font-semibold text-slate-800`}
                  >
                    {item.line1}
                  </div>
                  <div
                    className={`${
                      compact ? 'text-[6px]' : 'text-[7.5px] sm:text-[8.5px] mt-0.5'
                    } text-slate-500 truncate`}
                  >
                    {item.line2}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // SAMPLE 3: Almadina Emerald Clinical
  if (sample.layoutStyle === 'classic_split') {
    if (side === 'back') {
      return (
        <div
          className="relative w-full aspect-[1.75/1] text-white rounded-lg overflow-hidden border border-slate-200 select-none flex flex-col items-center justify-center p-4 text-center"
          style={{
            background: `linear-gradient(135deg, ${sample.accentColor} 0%, ${sample.accentDarkColor} 100%)`,
          }}
        >
          <DynamicCardEmblem
            logoStyle={sample.logoStyle}
            color="#FFFFFF"
            cutoutColor={sample.accentColor}
            className={compact ? 'w-11 h-11 mb-1.5' : 'w-18 h-18 sm:w-20 sm:h-20 mb-2'}
          />
          <div className={`${compact ? 'text-xs truncate max-w-full' : 'text-lg sm:text-2xl break-words leading-tight'} font-extrabold uppercase tracking-tight px-2`}>
            {fields.storeName || sampleProfile.defaultStoreName.toUpperCase()}
          </div>
          <div className={`${compact ? 'text-[7px] line-clamp-1' : 'text-[9.5px] sm:text-[11px] line-clamp-2 leading-snug'} uppercase tracking-widest text-emerald-100 mt-1 px-2`}>
            {fields.tagline || sampleProfile.defaultTagline.toUpperCase()}
          </div>
        </div>
      );
    }

    return (
      <div className="relative w-full aspect-[1.75/1] bg-white text-slate-900 rounded-lg overflow-hidden border border-slate-200 select-none flex flex-col justify-between">
        <div
          className="h-2 w-full shrink-0"
          style={{ backgroundColor: sample.accentColor }}
        />
        <div className="p-[5.5%] flex-1 flex flex-col justify-between min-h-0">
          <div className="flex items-start justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0 w-full">
              <DynamicCardEmblem
                logoStyle={sample.logoStyle}
                color={sample.accentColor}
                cutoutColor="#FFFFFF"
                className={compact ? 'w-8 h-8 shrink-0' : 'w-11 h-11 sm:w-12 sm:h-12 shrink-0'}
              />
              <div className="min-w-0 flex-1">
                <div
                  className={`${
                    compact ? 'text-[10px] truncate' : 'text-sm sm:text-base break-words line-clamp-2 leading-tight'
                  } font-extrabold uppercase tracking-tight`}
                  style={{ color: sample.accentDarkColor }}
                >
                  {fields.storeName || sampleProfile.defaultStoreName.toUpperCase()}
                </div>
                <div className={`${compact ? 'text-[6.5px]' : 'text-[9px] sm:text-[10px]'} text-slate-500 font-medium truncate mt-0.5`}>
                  {fields.tagline || sampleProfile.defaultTagline}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-12 gap-3 items-end pt-2 border-t border-slate-200 min-w-0">
            <div className="col-span-5 min-w-0">
              <div className={`${compact ? 'text-[9px] truncate' : 'text-xs sm:text-sm break-words leading-tight'} font-extrabold text-slate-900`}>
                {fields.personName || 'Proprietor'}
              </div>
              <div
                className={`${compact ? 'text-[6px] truncate' : 'text-[8px] sm:text-[9.5px] break-words leading-snug mt-0.5'} font-bold uppercase tracking-wider`}
                style={{ color: sample.accentColor }}
              >
                {fields.jobTitle || sampleProfile.labels.defaultJobTitle}
              </div>
              {(fields.license || fields.ntn) && (
                <div className={`${compact ? 'text-[5.5px] truncate' : 'text-[7.5px] sm:text-[8.5px] break-words leading-tight'} font-mono text-slate-600 mt-1`}>
                  {fields.license ? `${sampleProfile.showLicenseField ? 'Lic' : 'Reg'}: ${fields.license}` : ''}{' '}
                  {fields.ntn ? `· NTN: ${fields.ntn}` : ''}
                </div>
              )}
            </div>

            <div className="col-span-7 space-y-0.5 text-right min-w-0">
              <div className={`${compact ? 'text-[7px] truncate' : 'text-[10px] sm:text-xs break-words leading-tight'} font-mono font-bold text-slate-900`}>
                {fields.phone}
              </div>
              <div className={`${compact ? 'text-[6.5px] truncate' : 'text-[8.5px] sm:text-[9.5px] break-words leading-tight'} text-slate-600`}>
                {fields.email}
              </div>
              <div className={`${compact ? 'text-[6.5px] truncate' : 'text-[8px] sm:text-[9px] break-words line-clamp-3 leading-tight'} text-slate-600`}>
                {displayAddress}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // SAMPLE 4: Executive Navy & Gold Rx
  if (side === 'back') {
    return (
      <div
        className="relative w-full aspect-[1.75/1] text-white rounded-lg overflow-hidden border border-slate-200 select-none flex flex-col items-center justify-center p-4 text-center"
        style={{
          background: `linear-gradient(135deg, ${sample.accentDarkColor} 0%, ${sample.accentColor} 100%)`,
        }}
      >
        <DynamicCardEmblem
          logoStyle={sample.logoStyle}
          color="#F59E0B"
          cutoutColor={sample.accentDarkColor}
          className={compact ? 'w-11 h-11 mb-1.5' : 'w-18 h-18 sm:w-20 sm:h-20 mb-2'}
        />
        <div className={`${compact ? 'text-xs truncate max-w-full' : 'text-lg sm:text-2xl break-words leading-tight'} font-extrabold uppercase tracking-wider text-amber-400 px-2`}>
          {fields.storeName || sampleProfile.defaultStoreName.toUpperCase()}
        </div>
        <div className={`${compact ? 'text-[7px] line-clamp-1' : 'text-[9.5px] sm:text-[11px] line-clamp-2 leading-snug'} uppercase tracking-[0.16em] text-blue-100 mt-1 px-2`}>
          {fields.tagline || sampleProfile.defaultTagline.toUpperCase()}
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full aspect-[1.75/1] bg-white text-slate-900 rounded-lg overflow-hidden border border-slate-200 select-none flex">
      {/* Left Pillar */}
      <div
        className="w-[34%] shrink-0 h-full text-white p-3 flex flex-col items-center justify-center text-center"
        style={{ backgroundColor: sample.accentDarkColor }}
      >
        <DynamicCardEmblem
          logoStyle={sample.logoStyle}
          color="#F59E0B"
          cutoutColor={sample.accentDarkColor}
          className={compact ? 'w-9 h-9 mb-1' : 'w-14 h-14 mb-2'}
        />
        <div className={`${compact ? 'text-[8px]' : 'text-xs sm:text-sm'} font-extrabold uppercase tracking-tight text-amber-400 leading-tight break-words w-full`}>
          {firstPart}
        </div>
        <div className={`${compact ? 'text-[7px]' : 'text-[10px] sm:text-xs'} font-bold uppercase tracking-wider text-white leading-tight break-words w-full`}>
          {secondPart}
        </div>
      </div>

      {/* Right Contact Details */}
      <div className="flex-1 p-[5%] flex flex-col justify-between min-w-0">
        <div className="border-b-2 border-amber-500 pb-1.5 min-w-0">
          <div
            className={`${compact ? 'text-[10px] truncate' : 'text-sm sm:text-base break-words leading-tight'} font-extrabold uppercase tracking-tight`}
            style={{ color: sample.accentDarkColor }}
          >
            {fields.personName || 'YOUR NAME'}
          </div>
          <div className={`${compact ? 'text-[6.5px] truncate' : 'text-[8.5px] sm:text-[9.5px] break-words leading-snug mt-0.5'} font-bold uppercase tracking-wider text-amber-700`}>
            {fields.jobTitle || sampleProfile.labels.defaultJobTitle.toUpperCase()}
          </div>
        </div>

        <div className="space-y-1 my-auto py-1 min-w-0">
          {[
            { icon: 'phone' as const, val: fields.phone },
            { icon: 'mail' as const, val: fields.email },
            { icon: 'pin' as const, val: displayAddress },
            {
              icon: 'globe' as const,
              val: fields.license
                ? `${sampleProfile.showLicenseField ? 'Lic' : 'Reg'}: ${fields.license}${fields.ntn ? ` · NTN: ${fields.ntn}` : ''}`
                : fields.website,
            },
          ].map((row, idx) => (
            <div key={idx} className="flex items-start gap-2 min-w-0">
              <div
                className={`${compact ? 'w-3.5 h-3.5' : 'w-5 h-5 mt-0.5'} rounded-full flex items-center justify-center shrink-0`}
                style={{ backgroundColor: sample.accentDarkColor }}
              >
                <ContactSvgIcon
                  type={row.icon}
                  color="#F59E0B"
                  className={compact ? 'w-2 h-2' : 'w-2.5 h-2.5'}
                />
              </div>
              <span
                className={`${
                  compact ? 'text-[6.5px] truncate' : 'text-[8px] sm:text-[9px] break-words line-clamp-3 leading-tight'
                } font-medium text-slate-700 min-w-0 flex-1`}
              >
                {row.val}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

/**
 * Renders High-Resolution 2100x600 Canvas (Front + Back side-by-side or single side)
 * for direct PNG/JPG download and WhatsApp sharing.
 */
function renderBusinessCardCanvas(
  sample: BusinessCardSampleDefinition,
  fields: BusinessCardCustomFields,
  mode: 'both_sides' | 'front_only' | 'back_only' = 'both_sides',
  businessType?: BusinessType
): HTMLCanvasElement {
  const sampleProfile = getBusinessProfile(
    sample.businessType === 'all' ? businessType : sample.businessType
  );
  const cardW = 1050;
  const cardH = 600;
  const gap = 48;
  const pad = 48;

  const isBoth = mode === 'both_sides';
  const canvas = document.createElement('canvas');
  canvas.width = isBoth ? cardW * 2 + gap + pad * 2 : cardW + pad * 2;
  canvas.height = cardH + pad * 2 + (isBoth ? 50 : 0);
  const ctx = canvas.getContext('2d')!;

  // Subtle studio backdrop
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const wrapLines = (
    text: string,
    maxWidth: number,
    maxLines: number,
    fontStr: string
  ): string[] => {
    ctx.font = fontStr;
    return wrapTextLinesWithMeasure(
      text,
      maxWidth,
      (candidate) => ctx.measureText(candidate).width,
      maxLines
    );
  };

  const fitFont = (
    text: string,
    weight: number | string,
    family: string,
    startPx: number,
    minPx: number,
    maxWidth: number
  ): string => {
    const clean = (text || '').trim();
    for (let sz = startPx; sz >= minPx; sz -= 2) {
      const f = `${weight} ${sz}px ${family}`;
      ctx.font = f;
      if (ctx.measureText(clean).width <= maxWidth) return f;
    }
    return `${weight} ${minPx}px ${family}`;
  };

  const drawCanvasContactIcon = (
    type: 'phone' | 'mail' | 'pin' | 'globe',
    cx: number,
    cy: number,
    size: number,
    color: string
  ) => {
    ctx.save();
    ctx.translate(cx, cy);
    const s = size / 24;
    ctx.scale(s, s);
    ctx.translate(-12, -12);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.fillStyle = color;

    if (type === 'phone') {
      ctx.beginPath();
      ctx.moveTo(6.5, 4);
      ctx.lineTo(9.2, 4);
      ctx.lineTo(10.5, 8.2);
      ctx.lineTo(8.3, 10.1);
      ctx.quadraticCurveTo(10.2, 13.8, 13.9, 15.7);
      ctx.lineTo(15.8, 13.5);
      ctx.lineTo(20, 14.8);
      ctx.lineTo(20, 17.5);
      ctx.quadraticCurveTo(20, 20, 17.2, 20);
      ctx.bezierCurveTo(10.2, 19.6, 4.4, 13.8, 4, 6.8);
      ctx.quadraticCurveTo(4, 4, 6.5, 4);
      ctx.stroke();
    } else if (type === 'mail') {
      ctx.beginPath();
      ctx.roundRect(2.5, 5, 19, 14, 2.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(3, 6.2);
      ctx.lineTo(12, 13.2);
      ctx.lineTo(21, 6.2);
      ctx.stroke();
    } else if (type === 'pin') {
      ctx.beginPath();
      ctx.arc(12, 10, 6.8, Math.PI * 0.85, Math.PI * 0.15, false);
      ctx.lineTo(12, 21.2);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(12, 10, 2.3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(12, 12, 9.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(3, 12);
      ctx.lineTo(21, 12);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(12, 12, 4.2, 9.2, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  };

  const drawSingleSide = (offsetX: number, offsetY: number, side: 'front' | 'back') => {
    ctx.save();
    ctx.translate(offsetX, offsetY);

    // Card shadow & rounded rect clip
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.14)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.roundRect(0, 0, cardW, cardH, 20);
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    ctx.roundRect(0, 0, cardW, cardH, 20);
    ctx.clip();

    const { firstPart, secondPart } = splitCompanyNameParts(fields.storeName);

    const drawCapsuleTablet = (cx: number, cy: number, scale: number, mainCol: string, cutCol: string) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(scale, scale);

      ctx.save();
      ctx.translate(12, -26);
      ctx.rotate((42 * Math.PI) / 180);
      ctx.fillStyle = mainCol;
      ctx.beginPath();
      ctx.roundRect(-28, -52, 56, 104, 28);
      ctx.fill();
      ctx.fillStyle = cutCol;
      ctx.fillRect(-30, -4, 60, 8);
      ctx.restore();

      ctx.save();
      ctx.translate(-16, 38);
      ctx.fillStyle = mainCol;
      ctx.beginPath();
      ctx.arc(0, 0, 32, 0, Math.PI * 2);
      ctx.fill();
      ctx.rotate((22 * Math.PI) / 180);
      ctx.fillStyle = cutCol;
      ctx.fillRect(-34, -4, 68, 8);
      ctx.fillRect(-4, -34, 8, 68);
      ctx.restore();

      ctx.restore();
    };

    const drawInterlockCapsules = (cx: number, cy: number, scale: number, mainCol: string, bgCol: string) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(scale, scale);

      ctx.save();
      ctx.translate(-18, -6);
      ctx.rotate((-58 * Math.PI) / 180);
      ctx.fillStyle = bgCol;
      ctx.strokeStyle = mainCol;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.roundRect(-30, -58, 60, 116, 30);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = mainCol;
      ctx.beginPath();
      ctx.roundRect(-30, 0, 60, 58, [0, 0, 30, 30]);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.translate(18, 12);
      ctx.fillStyle = bgCol;
      ctx.strokeStyle = mainCol;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.roundRect(-58, -30, 116, 60, 30);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = mainCol;
      ctx.beginPath();
      ctx.roundRect(-58, -30, 58, 60, [30, 0, 0, 30]);
      ctx.fill();
      ctx.restore();

      ctx.restore();
    };

    const drawMedicalCross = (cx: number, cy: number, size: number, boxCol: string, crossCol: string) => {
      ctx.save();
      ctx.translate(cx - size / 2, cy - size / 2);
      ctx.fillStyle = boxCol;
      ctx.beginPath();
      ctx.roundRect(0, 0, size, size, size * 0.22);
      ctx.fill();
      ctx.fillStyle = crossCol;
      ctx.beginPath();
      ctx.roundRect(size * 0.38, size * 0.17, size * 0.24, size * 0.66, size * 0.06);
      ctx.fill();
      ctx.beginPath();
      ctx.roundRect(size * 0.17, size * 0.38, size * 0.66, size * 0.24, size * 0.06);
      ctx.fill();
      ctx.restore();
    };

    const drawShieldRx = (cx: number, cy: number, size: number, fillCol: string, textCol: string) => {
      ctx.save();
      ctx.translate(cx - size / 2, cy - size / 2);
      const s = size / 120;
      ctx.scale(s, s);
      ctx.fillStyle = fillCol;
      ctx.beginPath();
      ctx.moveTo(60, 10);
      ctx.lineTo(102, 26);
      ctx.lineTo(102, 58);
      ctx.bezierCurveTo(102, 84, 84, 102, 60, 112);
      ctx.bezierCurveTo(36, 102, 18, 84, 18, 58);
      ctx.lineTo(18, 26);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = textCol;
      ctx.font = '900 44px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('Rx', 60, 74);
      ctx.restore();
    };

    const drawShoppingCart = (
      cx: number,
      cy: number,
      size: number,
      color: string,
      cutoutColor: string
    ) => {
      ctx.save();
      ctx.translate(cx - size / 2, cy - size / 2);
      const s = size / 120;
      ctx.scale(s, s);

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(14, 14, 92, 92, 24);
      ctx.fill();

      ctx.strokeStyle = cutoutColor;
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(32, 38);
      ctx.lineTo(44, 38);
      ctx.lineTo(54, 68);
      ctx.lineTo(88, 68);
      ctx.lineTo(96, 46);
      ctx.lineTo(48, 46);
      ctx.stroke();

      ctx.fillStyle = cutoutColor;
      ctx.beginPath();
      ctx.arc(56, 78, 6, 0, Math.PI * 2);
      ctx.arc(82, 78, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    };

    const drawOpenBook = (
      cx: number,
      cy: number,
      size: number,
      color: string,
      cutoutColor: string
    ) => {
      ctx.save();
      ctx.translate(cx - size / 2, cy - size / 2);
      const s = size / 120;
      ctx.scale(s, s);

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(14, 14, 92, 92, 24);
      ctx.fill();

      ctx.strokeStyle = cutoutColor;
      ctx.lineWidth = 5.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(60, 40);
      ctx.quadraticCurveTo(45, 34, 30, 38);
      ctx.lineTo(30, 78);
      ctx.quadraticCurveTo(45, 74, 60, 80);
      ctx.quadraticCurveTo(75, 74, 90, 78);
      ctx.lineTo(90, 38);
      ctx.quadraticCurveTo(75, 34, 60, 40);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(60, 40);
      ctx.lineTo(60, 80);
      ctx.stroke();

      ctx.restore();
    };

    const drawCargoCrate = (
      cx: number,
      cy: number,
      size: number,
      color: string,
      cutoutColor: string
    ) => {
      ctx.save();
      ctx.translate(cx - size / 2, cy - size / 2);
      const s = size / 120;
      ctx.scale(s, s);

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(14, 14, 92, 92, 24);
      ctx.fill();

      ctx.strokeStyle = cutoutColor;
      ctx.lineWidth = 5.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(60, 30);
      ctx.lineTo(88, 44);
      ctx.lineTo(88, 74);
      ctx.lineTo(60, 88);
      ctx.lineTo(32, 74);
      ctx.lineTo(32, 44);
      ctx.closePath();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(60, 30);
      ctx.lineTo(60, 60);
      ctx.lineTo(88, 44);
      ctx.moveTo(60, 60);
      ctx.lineTo(32, 44);
      ctx.moveTo(60, 60);
      ctx.lineTo(60, 88);
      ctx.stroke();

      ctx.restore();
    };

    const drawHexCube = (
      cx: number,
      cy: number,
      size: number,
      orangeColor: string,
      cutoutColor: string
    ) => {
      ctx.save();
      ctx.translate(cx - size / 2, cy - size / 2);
      const s = size / 120;
      ctx.scale(s, s);

      // Outer Orange Hexagon Outline
      ctx.strokeStyle = orangeColor || '#F5821F';
      ctx.lineWidth = 8;
      ctx.lineJoin = 'miter';
      ctx.beginPath();
      ctx.moveTo(60, 8);
      ctx.lineTo(106, 34);
      ctx.lineTo(106, 86);
      ctx.lineTo(60, 112);
      ctx.lineTo(14, 86);
      ctx.lineTo(14, 34);
      ctx.closePath();
      ctx.stroke();

      // Inner 3D Isometric Charcoal Cube
      ctx.fillStyle = '#1F242B';
      ctx.beginPath();
      ctx.moveTo(60, 25);
      ctx.lineTo(89, 42);
      ctx.lineTo(89, 78);
      ctx.lineTo(60, 95);
      ctx.lineTo(31, 78);
      ctx.lineTo(31, 42);
      ctx.closePath();
      ctx.fill();

      // Crisp White Isometric Y-Split
      ctx.strokeStyle = cutoutColor || '#FFFFFF';
      ctx.lineWidth = 6;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(60, 60);
      ctx.lineTo(29, 41);
      ctx.moveTo(60, 60);
      ctx.lineTo(91, 41);
      ctx.moveTo(60, 60);
      ctx.lineTo(60, 97);
      ctx.stroke();

      ctx.restore();
    };

    const drawEmblemDynamic = (
      cx: number,
      cy: number,
      size: number,
      color: string,
      cutoutColor: string
    ) => {
      switch (sample.logoStyle) {
        case 'hex_cube':
          drawHexCube(cx, cy, size, color, cutoutColor);
          break;
        case 'shopping_cart':
        case 'retail_tag':
        case 'store_crest':
          drawShoppingCart(cx, cy, size, color, cutoutColor);
          break;
        case 'open_book':
        case 'quill_book':
          drawOpenBook(cx, cy, size, color, cutoutColor);
          break;
        case 'cargo_truck':
        case 'logistics_crate':
        case 'globe_dist':
          drawCargoCrate(cx, cy, size, color, cutoutColor);
          break;
        case 'interlock_capsules':
          drawInterlockCapsules(cx, cy, size / 140, color, cutoutColor);
          break;
        case 'medical_cross':
          drawMedicalCross(cx, cy, size, color, cutoutColor);
          break;
        case 'shield_rx':
          drawShieldRx(cx, cy, size, color, cutoutColor);
          break;
        case 'capsule_tablet':
        default:
          drawCapsuleTablet(cx, cy, size / 88, color, cutoutColor);
          break;
      }
    };

    if (sample.layoutStyle === 'hex_orange_geo') {
      const orange = sample.accentColor || '#F5821F';
      const charcoal = sample.accentDarkColor || '#1F242B';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, cardW, cardH);

      if (side === 'back') {
        drawHexCube(cardW / 2, 186, 152, orange, '#FFFFFF');

        const p1 = firstPart.toUpperCase();
        const p2 = secondPart.toUpperCase();
        ctx.fillStyle = orange;
        ctx.font = fitFont(p1, 900, '"Outfit", sans-serif', 50, 30, 860);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(p1, cardW / 2, 336);

        ctx.fillStyle = charcoal;
        ctx.font = fitFont(p2, 800, '"Outfit", sans-serif', 28, 18, 840);
        ctx.fillText(p2.split('').join(' '), cardW / 2, 376);

        // Bottom orange ribbon + angled charcoal parallelogram
        const barY = 472;
        const barH = 74;
        ctx.fillStyle = orange;
        ctx.beginPath();
        ctx.moveTo(0, barY);
        ctx.lineTo(645, barY);
        ctx.lineTo(688, barY + barH);
        ctx.lineTo(0, barY + barH);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = charcoal;
        ctx.beginPath();
        ctx.moveTo(660, barY);
        ctx.lineTo(720, barY);
        ctx.lineTo(764, barY + barH);
        ctx.lineTo(704, barY + barH);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        const backEmail = fields.email || fields.website || 'store@grocerymart.com';
        ctx.font = fitFont(backEmail, 700, '"DM Sans", sans-serif', 26, 18, 560);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(backEmail, 76, barY + barH / 2);
      } else {
        // Front Side: Orange diagonal header ribbon
        ctx.fillStyle = orange;
        ctx.beginPath();
        ctx.moveTo(0, 58);
        ctx.lineTo(725, 58);
        ctx.lineTo(872, 208);
        ctx.lineTo(0, 208);
        ctx.closePath();
        ctx.fill();

        // Top-right charcoal diagonal stripe
        ctx.fillStyle = charcoal;
        ctx.beginPath();
        ctx.moveTo(704, 0);
        ctx.lineTo(754, 0);
        ctx.lineTo(1050, 296);
        ctx.lineTo(1050, 346);
        ctx.closePath();
        ctx.fill();

        // Top-right orange corner triangle
        ctx.fillStyle = orange;
        ctx.beginPath();
        ctx.moveTo(780, 0);
        ctx.lineTo(1050, 0);
        ctx.lineTo(1050, 270);
        ctx.closePath();
        ctx.fill();

        // Person Name & Job Title inside orange ribbon
        const personName = (fields.personName || 'YOUR NAME').toUpperCase();
        ctx.fillStyle = charcoal;
        ctx.font = fitFont(personName, 900, '"Outfit", sans-serif', 46, 28, 630);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(personName, 74, 134);

        const jobText = (fields.jobTitle || 'PROPRIETOR & MANAGER').toUpperCase();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = fitFont(jobText, 700, '"DM Sans", sans-serif', 22, 15, 520);
        ctx.fillText(jobText, 74, 174);
        const jobW = ctx.measureText(jobText).width;
        ctx.fillStyle = charcoal;
        ctx.fillRect(74 + jobW + 14, 165, 42, 6);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(74 + jobW + 56, 166, 72, 4);

        // Left contact rows (4 orange square icon badges)
        const geoRows: Array<{ icon: 'phone' | 'mail' | 'globe' | 'pin'; val: string }> = [
          { icon: 'phone', val: fields.phone || '+92 300 1234567' },
          { icon: 'mail', val: fields.email || 'info@grocerymart.com' },
          { icon: 'globe', val: fields.website || 'www.grocerymart.com' },
          { icon: 'pin', val: (fields.address || 'Main Market, Commercial Block').replace(/,(?=\S)/g, ', ') },
        ];
        const rowFont = '600 20px "DM Sans", sans-serif';
        let rowY = 276;
        geoRows.forEach((row) => {
          ctx.fillStyle = orange;
          ctx.beginPath();
          ctx.roundRect(74, rowY - 22, 34, 34, 6);
          ctx.fill();
          drawCanvasContactIcon(row.icon, 91, rowY - 5, 19, '#FFFFFF');

          ctx.fillStyle = '#334155';
          ctx.font = rowFont;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
          const lines = wrapLines(row.val, 490, 2, rowFont);
          lines.forEach((ln, li) => {
            ctx.fillText(ln, 126, rowY + li * 23);
          });
          rowY += lines.length > 1 ? 66 : 56;
        });

        // Right Brand Emblem + Stacked Company Name
        drawHexCube(834, 340, 128, orange, '#FFFFFF');
        const rp1 = firstPart.toUpperCase();
        const rp2 = secondPart.toUpperCase();
        ctx.fillStyle = orange;
        ctx.font = fitFont(rp1, 900, '"Outfit", sans-serif', 34, 20, 320);
        ctx.textAlign = 'center';
        ctx.fillText(rp1, 834, 444);

        ctx.fillStyle = charcoal;
        ctx.font = fitFont(rp2, 800, '"Outfit", sans-serif', 22, 14, 310);
        ctx.fillText(rp2.split('').join(' '), 834, 474);

        // Bottom-left angled charcoal bar + thin orange extension line
        ctx.fillStyle = charcoal;
        ctx.beginPath();
        ctx.moveTo(0, 552);
        ctx.lineTo(544, 552);
        ctx.lineTo(588, 596);
        ctx.lineTo(0, 596);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = orange;
        ctx.fillRect(572, 576, cardW - 572, 9);
      }
    } else if (sample.layoutStyle === 'diagonal_capsule') {
      if (side === 'front') {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, cardW, cardH);

        // Top-left Name & Job Position + Red underline extending from left edge
        const nameText = (fields.personName || 'NAME SURNAME').toUpperCase();
        const nameFont = fitFont(nameText, 500, '"Outfit", sans-serif', 42, 26, 860);
        ctx.fillStyle = sample.accentColor;
        ctx.font = nameFont;
        ctx.textAlign = 'left';
        ctx.fillText(nameText, 82, 108);
        const measuredNameW = ctx.measureText(nameText).width;

        const barW = Math.min(880, Math.max(400, measuredNameW));
        const jobFont = '500 22px "DM Sans", sans-serif';
        const jobLines = wrapLines((fields.jobTitle || 'JOB POSITION').toUpperCase(), barW, 2, jobFont);
        ctx.font = jobFont;
        ctx.textAlign = 'right';
        jobLines.forEach((line, li) => {
          ctx.fillText(line, 82 + barW, 146 + li * 26);
        });

        const ruleY = 164 + Math.max(0, jobLines.length - 1) * 26;
        ctx.fillStyle = sample.accentColor;
        ctx.fillRect(0, ruleY, 82 + barW, 5);

        // Left Emblem safely separated on left side
        drawEmblemDynamic(195, 388, 120, sample.accentColor, '#FFFFFF');

        // Right contact rows with ribbon circles & vector icons inside circles (maxWidth = 570px)
        const rows: Array<{ icon: 'phone' | 'mail' | 'pin' | 'globe'; text: string }> = [
          { icon: 'phone', text: fields.phone || '+92 300 1234567' },
          { icon: 'mail', text: fields.email || sampleProfile.labels.sampleEmail },
          { icon: 'pin', text: fields.address || sampleProfile.labels.sampleAddress },
          {
            icon: 'globe',
            text: fields.license
              ? `${sampleProfile.showLicenseField ? 'Lic' : 'Reg'}: ${fields.license}${fields.ntn ? ` · NTN: ${fields.ntn}` : ''}`
              : fields.website || sampleProfile.labels.sampleWebsite,
          },
        ];

        const rowFont = '500 22px "DM Sans", sans-serif';
        let curY = Math.max(246, ruleY + 62);
        const badgeX = cardW - 102;
        const textAnchorX = cardW - 144; // 906, leaves 570px back to x=336 (clear gap from emblem x=275)

        rows.forEach((row) => {
          const wrapped = wrapLines(row.text, 566, 2, rowFont);
          const blockH = wrapped.length * 26;
          const centerY = curY + blockH / 2 - 4;

          ctx.fillStyle = '#8F1D2C';
          ctx.font = rowFont;
          ctx.textAlign = 'right';
          wrapped.forEach((line, li) => {
            ctx.fillText(line, textAnchorX, curY + li * 26 + 14);
          });

          // Red bar to right edge
          ctx.fillStyle = sample.accentColor;
          ctx.fillRect(cardW - 96, centerY - 14, 96, 28);

          // Circle badge
          ctx.fillStyle = '#FFFFFF';
          ctx.strokeStyle = sample.accentColor;
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.arc(badgeX, centerY, 22, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          // Vector icon inside circle
          drawCanvasContactIcon(row.icon, badgeX, centerY, 21, sample.accentColor);

          curY += Math.max(66, blockH + 26);
        });
      } else {
        ctx.fillStyle = sample.accentColor;
        ctx.fillRect(0, 0, cardW, cardH);

        drawEmblemDynamic(cardW / 2, 218, 140, '#FFFFFF', sample.accentColor);

        const storeFull = `${firstPart} ${secondPart}`.toUpperCase();
        const titleFont = fitFont(storeFull, 700, '"Outfit", sans-serif', 44, 28, 900);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = titleFont;
        ctx.textAlign = 'center';
        ctx.fillText(storeFull, cardW / 2, 435);

        const tagFont = '500 22px "DM Sans", sans-serif';
        const tagLines = wrapLines((fields.tagline || 'YOUR TAGLINE HERE').toUpperCase(), 880, 2, tagFont);
        ctx.font = tagFont;
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        tagLines.forEach((line, li) => {
          ctx.fillText(line, cardW / 2, 482 + li * 28);
        });
      }
    } else if (sample.layoutStyle === 'interlock_corp') {
      if (side === 'back') {
        const grad = ctx.createLinearGradient(0, 0, cardW, cardH);
        grad.addColorStop(0, sample.accentColor);
        grad.addColorStop(1, sample.accentDarkColor);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, cardW, cardH);

        drawEmblemDynamic(cardW / 2, 216, 150, '#FFFFFF', sample.accentColor);

        const storeText = (fields.storeName || 'COMPANY NAME').toUpperCase();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = fitFont(storeText, 800, '"Outfit", sans-serif', 48, 30, 900);
        ctx.textAlign = 'center';
        ctx.fillText(storeText, cardW / 2, 425);

        const tagFont = '600 21px "DM Sans", sans-serif';
        const tagLines = wrapLines((fields.tagline || 'YOUR COMPANY SLOGAN').toUpperCase(), 860, 2, tagFont);
        ctx.font = tagFont;
        tagLines.forEach((line, li) => {
          ctx.fillText(line, cardW / 2, 472 + li * 26);
        });
      } else {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, cardW, cardH);

        drawEmblemDynamic(132, 114, 110, sample.accentColor, '#FFFFFF');

        const p1 = firstPart.toUpperCase();
        const p2 = secondPart.toUpperCase();
        const compFont = fitFont(p1.length >= p2.length ? p1 : p2, 800, '"Outfit", sans-serif', 30, 20, 410);
        ctx.fillStyle = '#0F172A';
        ctx.font = compFont;
        ctx.textAlign = 'left';
        ctx.fillText(p1, 224, 108);
        ctx.fillText(p2, 224, 144);
        const compMaxW = Math.max(ctx.measureText(p1).width, ctx.measureText(p2).width);

        const ruleStart = Math.min(680, 224 + compMaxW + 24);
        if (cardW - 64 - ruleStart > 40) {
          ctx.fillStyle = '#334155';
          ctx.fillRect(ruleStart, 139, cardW - 64 - ruleStart, 3);
        }

        // Bottom-left Person block strictly bounded to x = 68..430 (maxWidth = 362px)
        const leftX = 68;
        const leftMaxW = 362;
        const nameText = (fields.personName || 'YOUR NAME').toUpperCase();
        const nameFont = fitFont(nameText, 800, '"Outfit", sans-serif', 34, 22, leftMaxW);
        const nameLines = wrapLines(nameText, leftMaxW, 2, nameFont);
        const jobFont = '600 19px "DM Sans", sans-serif';
        const jobLines = wrapLines((fields.jobTitle || sampleProfile.labels.defaultJobTitle).toUpperCase(), leftMaxW, 2, jobFont);
        const metaStr = `${fields.license ? `${sampleProfile.showLicenseField ? 'Lic' : 'Reg'}: ${fields.license}` : ''}${fields.license && fields.ntn ? ' · ' : ''}${fields.ntn ? `NTN: ${fields.ntn}` : ''}`;
        const metaFont = '500 16px "IBM Plex Mono", monospace';
        const metaLines = metaStr ? wrapLines(metaStr, leftMaxW, 2, metaFont) : [];

        const leftTotalH =
          nameLines.length * 36 +
          jobLines.length * 24 +
          (metaLines.length > 0 ? 8 + metaLines.length * 21 : 0);
        let ly = Math.max(260, cardH - 54 - leftTotalH);

        ctx.fillStyle = sample.accentColor;
        ctx.font = nameFont;
        ctx.textAlign = 'left';
        nameLines.forEach((line) => {
          ctx.fillText(line, leftX, ly);
          ly += 36;
        });

        ctx.fillStyle = '#475569';
        ctx.font = jobFont;
        jobLines.forEach((line) => {
          ctx.fillText(line, leftX, ly);
          ly += 24;
        });

        if (metaLines.length > 0) {
          ly += 6;
          ctx.fillStyle = '#64748B';
          ctx.font = metaFont;
          metaLines.forEach((line) => {
            ctx.fillText(line, leftX, ly);
            ly += 21;
          });
        }

        // Right column red square badges (badge x = 468..516, text x = 532..986 => 454px strict maxWidth)
        const badgeX = 468;
        const badgeSize = 48;
        const rightTextX = 532;
        const rightMaxW = 454; // 532 + 454 = 986, safely 64px inside right card edge!

        const blocks: Array<{ icon: 'phone' | 'globe' | 'pin'; l1: string; l2: string }> = [
          {
            icon: 'phone',
            l1: fields.phone || '+92 300 1234567',
            l2: fields.secondaryPhone || 'WhatsApp / Helpline',
          },
          {
            icon: 'globe',
            l1: fields.email || sampleProfile.labels.sampleEmail,
            l2: fields.website || sampleProfile.labels.sampleWebsite,
          },
          {
            icon: 'pin',
            l1: fields.address || sampleProfile.labels.sampleAddress,
            l2: fields.tagline || sampleProfile.defaultTagline,
          },
        ];

        const l1Font = '600 20px "DM Sans", sans-serif';
        const l2Font = '500 17.5px "DM Sans", sans-serif';
        let by = 222;

        blocks.forEach((block) => {
          const l1Lines = wrapLines(block.l1, rightMaxW, 2, l1Font);
          const l2Lines = wrapLines(block.l2, rightMaxW, 1, l2Font);

          ctx.fillStyle = sample.accentColor;
          ctx.beginPath();
          ctx.roundRect(badgeX, by, badgeSize, badgeSize, 4);
          ctx.fill();

          // Crisp white contact icon centered inside red square badge
          drawCanvasContactIcon(
            block.icon,
            badgeX + badgeSize / 2,
            by + badgeSize / 2,
            24,
            '#FFFFFF'
          );

          ctx.textAlign = 'left';
          ctx.fillStyle = '#1E293B';
          ctx.font = l1Font;
          l1Lines.forEach((line, li) => {
            ctx.fillText(line, rightTextX, by + 20 + li * 24);
          });

          ctx.fillStyle = '#64748B';
          ctx.font = l2Font;
          const l2StartY = by + 20 + (l1Lines.length - 1) * 24 + 24;
          l2Lines.forEach((line, li) => {
            ctx.fillText(line, rightTextX, l2StartY + li * 21);
          });

          const contentH = Math.max(badgeSize, l1Lines.length * 24 + l2Lines.length * 21 + 4);
          by += contentH + 28;
        });
      }
    } else if (sample.layoutStyle === 'classic_split') {
      // SAMPLE 3: Almadina Emerald Clinical
      if (side === 'back') {
        const grad = ctx.createLinearGradient(0, 0, cardW, cardH);
        grad.addColorStop(0, sample.accentColor);
        grad.addColorStop(1, sample.accentDarkColor);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, cardW, cardH);

        drawEmblemDynamic(cardW / 2, 200, 118, '#FFFFFF', sample.accentColor);

        const storeText = (fields.storeName || sampleProfile.defaultStoreName).toUpperCase();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = fitFont(storeText, 800, '"Outfit", sans-serif', 46, 28, 900);
        ctx.textAlign = 'center';
        ctx.fillText(storeText, cardW / 2, 398);

        const tagFont = '600 22px "DM Sans", sans-serif';
        const tagLines = wrapLines((fields.tagline || sampleProfile.defaultTagline).toUpperCase(), 880, 2, tagFont);
        ctx.font = tagFont;
        ctx.fillStyle = '#D1FAE5';
        tagLines.forEach((line, li) => {
          ctx.fillText(line, cardW / 2, 446 + li * 28);
        });
      } else {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, cardW, cardH);
        ctx.fillStyle = sample.accentColor;
        ctx.fillRect(0, 0, cardW, 20);

        drawEmblemDynamic(110, 128, 86, sample.accentColor, '#FFFFFF');

        const storeText = (fields.storeName || sampleProfile.defaultStoreName).toUpperCase();
        const storeFont = fitFont(storeText, 800, '"Outfit", sans-serif', 38, 24, 800);
        const storeLines = wrapLines(storeText, 800, 2, storeFont);
        ctx.fillStyle = sample.accentDarkColor;
        ctx.font = storeFont;
        ctx.textAlign = 'left';
        storeLines.forEach((line, li) => {
          ctx.fillText(line, 176, 118 + li * 40);
        });

        const tagFont = '600 21px "DM Sans", sans-serif';
        const tagLines = wrapLines(fields.tagline || sampleProfile.defaultTagline, 800, 1, tagFont);
        ctx.fillStyle = '#64748B';
        ctx.font = tagFont;
        tagLines.forEach((line, li) => {
          ctx.fillText(line, 176, 156 + (storeLines.length - 1) * 40 + li * 24);
        });

        // Clean Horizontal Divider Rule across x=68..982
        const dividerY = 252;
        ctx.fillStyle = '#E2E8F0';
        ctx.fillRect(68, dividerY, cardW - 136, 2);

        // Strict non-overlapping 2-column footer:
        // Left column:  x = 68..438  (maxWidth = 370)
        // Gutter gap:   x = 438..468 (30px minimum)
        // Right column: x = 468..982 (maxWidth = 514, right-aligned at x = 982)
        const leftX = 68;
        const leftMaxW = 370;
        const rightAnchorX = cardW - 68; // 982
        const rightMaxW = 514; // 982 - 514 = 468

        const personName = fields.personName || 'Proprietor';
        const nameFont = fitFont(personName, 800, '"Outfit", sans-serif', 32, 22, leftMaxW);
        const nameLines = wrapLines(personName, leftMaxW, 2, nameFont);
        const jobFont = '700 19px "DM Sans", sans-serif';
        const jobLines = wrapLines((fields.jobTitle || sampleProfile.labels.defaultJobTitle).toUpperCase(), leftMaxW, 2, jobFont);
        const metaText = `${fields.license ? `${sampleProfile.showLicenseField ? 'Lic' : 'Reg'}: ${fields.license}` : ''} ${fields.ntn ? `· NTN: ${fields.ntn}` : ''}`.trim();
        const metaFont = '500 16px "IBM Plex Mono", monospace';
        const metaLines = metaText ? wrapLines(metaText, leftMaxW, 2, metaFont) : [];

        const leftH =
          nameLines.length * 36 +
          jobLines.length * 24 +
          (metaLines.length > 0 ? 8 + metaLines.length * 22 : 0);
        let ly = Math.max(dividerY + 46, cardH - 54 - leftH);

        ctx.textAlign = 'left';
        ctx.fillStyle = '#0F172A';
        ctx.font = nameFont;
        nameLines.forEach((line) => {
          ctx.fillText(line, leftX, ly);
          ly += 36;
        });

        ctx.fillStyle = sample.accentColor;
        ctx.font = jobFont;
        jobLines.forEach((line) => {
          ctx.fillText(line, leftX, ly);
          ly += 24;
        });

        if (metaLines.length > 0) {
          ly += 8;
          ctx.fillStyle = '#475569';
          ctx.font = metaFont;
          metaLines.forEach((line) => {
            ctx.fillText(line, leftX, ly);
            ly += 22;
          });
        }

        // Right Column: Phone, Email, Wrapped Address, Website
        const phoneFont = '700 24px "IBM Plex Mono", monospace';
        const emailFont = '500 19.5px "DM Sans", sans-serif';
        const addrFont = '500 19.5px "DM Sans", sans-serif';
        const webFont = '500 17.5px "DM Sans", sans-serif';

        const phoneLines = fields.phone ? wrapLines(fields.phone, rightMaxW, 1, phoneFont) : [];
        const emailLines = fields.email ? wrapLines(fields.email, rightMaxW, 1, emailFont) : [];
        const addrLines = fields.address ? wrapLines(fields.address, rightMaxW, 3, addrFont) : [];
        const webLines = fields.website ? wrapLines(fields.website, rightMaxW, 1, webFont) : [];

        const rightH =
          phoneLines.length * 30 +
          emailLines.length * 26 +
          addrLines.length * 25 +
          webLines.length * 23;
        let ry = Math.max(dividerY + 42, cardH - 52 - rightH);

        ctx.textAlign = 'right';

        if (phoneLines.length) {
          ctx.fillStyle = '#0F172A';
          ctx.font = phoneFont;
          phoneLines.forEach((line) => {
            ctx.fillText(line, rightAnchorX, ry);
            ry += 30;
          });
        }
        if (emailLines.length) {
          ctx.fillStyle = '#334155';
          ctx.font = emailFont;
          emailLines.forEach((line) => {
            ctx.fillText(line, rightAnchorX, ry);
            ry += 26;
          });
        }
        if (addrLines.length) {
          ctx.fillStyle = '#334155';
          ctx.font = addrFont;
          addrLines.forEach((line) => {
            ctx.fillText(line, rightAnchorX, ry);
            ry += 25;
          });
        }
        if (webLines.length) {
          ctx.fillStyle = '#64748B';
          ctx.font = webFont;
          webLines.forEach((line) => {
            ctx.fillText(line, rightAnchorX, ry);
            ry += 23;
          });
        }
      }
    } else {
      // SAMPLE 4: Executive Navy & Gold Rx ('modern_stripe')
      if (side === 'back') {
        const grad = ctx.createLinearGradient(0, 0, cardW, cardH);
        grad.addColorStop(0, sample.accentDarkColor);
        grad.addColorStop(1, sample.accentColor);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, cardW, cardH);

        drawEmblemDynamic(cardW / 2, 200, 120, '#F59E0B', sample.accentDarkColor);

        const storeText = (fields.storeName || sampleProfile.defaultStoreName).toUpperCase();
        ctx.fillStyle = '#FBBF24';
        ctx.font = fitFont(storeText, 800, '"Outfit", sans-serif', 46, 28, 900);
        ctx.textAlign = 'center';
        ctx.fillText(storeText, cardW / 2, 398);

        const tagFont = '600 22px "DM Sans", sans-serif';
        const tagLines = wrapLines((fields.tagline || sampleProfile.defaultTagline).toUpperCase(), 880, 2, tagFont);
        ctx.font = tagFont;
        ctx.fillStyle = '#DBEAFE';
        tagLines.forEach((line, li) => {
          ctx.fillText(line, cardW / 2, 446 + li * 28);
        });
      } else {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, cardW, cardH);

        // Left Pillar (34% = 357px)
        const pillarW = 357;
        ctx.fillStyle = sample.accentDarkColor;
        ctx.fillRect(0, 0, pillarW, cardH);

        drawEmblemDynamic(pillarW / 2, 212, 114, '#F59E0B', sample.accentDarkColor);

        const p1 = firstPart.toUpperCase();
        const p2 = secondPart.toUpperCase();
        const p1Font = fitFont(p1, 800, '"Outfit", sans-serif', 28, 19, pillarW - 44);
        const p1Lines = wrapLines(p1, pillarW - 44, 2, p1Font);
        ctx.fillStyle = '#FBBF24';
        ctx.font = p1Font;
        ctx.textAlign = 'center';
        let py = 324;
        p1Lines.forEach((line) => {
          ctx.fillText(line, pillarW / 2, py);
          py += 32;
        });

        const p2Font = fitFont(p2, 700, '"Outfit", sans-serif', 22, 16, pillarW - 44);
        const p2Lines = wrapLines(p2, pillarW - 44, 2, p2Font);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = p2Font;
        p2Lines.forEach((line) => {
          ctx.fillText(line, pillarW / 2, py);
          py += 26;
        });

        // Right White Contact Area (x = 404..990, maxWidth = 586px)
        const rightX = 404;
        const rightMaxW = 586;

        const personName = (fields.personName || 'YOUR NAME').toUpperCase();
        const nameFont = fitFont(personName, 800, '"Outfit", sans-serif', 34, 24, rightMaxW);
        const nameLines = wrapLines(personName, rightMaxW, 2, nameFont);
        ctx.textAlign = 'left';
        ctx.fillStyle = sample.accentDarkColor;
        ctx.font = nameFont;
        let hy = 94;
        nameLines.forEach((line) => {
          ctx.fillText(line, rightX, hy);
          hy += 38;
        });

        const jobFont = '700 19.5px "DM Sans", sans-serif';
        const jobLines = wrapLines((fields.jobTitle || sampleProfile.labels.defaultJobTitle).toUpperCase(), rightMaxW, 2, jobFont);
        ctx.fillStyle = '#B45309';
        ctx.font = jobFont;
        jobLines.forEach((line) => {
          ctx.fillText(line, rightX, hy);
          hy += 24;
        });

        const goldRuleY = hy - 4;
        ctx.fillStyle = '#F59E0B';
        ctx.fillRect(rightX, goldRuleY, rightMaxW, 4);

        const navyRows: Array<{ icon: 'phone' | 'mail' | 'pin' | 'globe'; val: string }> = [
          { icon: 'phone', val: fields.phone || '+92 300 1234567' },
          { icon: 'mail', val: fields.email || sampleProfile.labels.sampleEmail },
          { icon: 'pin', val: fields.address || sampleProfile.labels.sampleAddress },
          {
            icon: 'globe',
            val: fields.license
              ? `${sampleProfile.showLicenseField ? 'Lic' : 'Reg'}: ${fields.license}${fields.ntn ? ` · NTN: ${fields.ntn}` : ''}`
              : fields.website || sampleProfile.labels.sampleWebsite,
          },
        ];

        const rowFont = '500 20px "DM Sans", sans-serif';
        const rowTextX = rightX + 58;
        const rowTextMaxW = 528; // 462 + 528 = 990, safely inside 1050
        let cy = goldRuleY + 46;

        navyRows.forEach((row) => {
          const lines = wrapLines(row.val, rowTextMaxW, 2, rowFont);
          const blockH = lines.length * 25;
          const badgeY = cy + (lines.length === 1 ? -6 : 6);

          ctx.fillStyle = sample.accentDarkColor;
          ctx.beginPath();
          ctx.arc(rightX + 20, badgeY, 20, 0, Math.PI * 2);
          ctx.fill();

          drawCanvasContactIcon(row.icon, rightX + 20, badgeY, 20, '#F59E0B');

          ctx.fillStyle = '#334155';
          ctx.font = rowFont;
          ctx.textAlign = 'left';
          lines.forEach((line, li) => {
            ctx.fillText(line, rowTextX, cy + li * 25);
          });

          cy += Math.max(58, blockH + 24);
        });
      }
    }

    // Subtle card border
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.12)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, cardW - 2, cardH - 2);
    ctx.restore();
  };

  if (mode === 'both_sides') {
    ctx.fillStyle = '#475569';
    ctx.font = '700 20px "DM Sans", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('FRONT SIDE (3.5" × 2")', pad, pad + 26);
    ctx.fillText('BACK SIDE (3.5" × 2")', pad + cardW + gap, pad + 26);
    drawSingleSide(pad, pad + 42, 'front');
    drawSingleSide(pad + cardW + gap, pad + 42, 'back');
  } else if (mode === 'front_only') {
    drawSingleSide(pad, pad, 'front');
  } else {
    drawSingleSide(pad, pad, 'back');
  }

  return canvas;
}

/**
 * Composes an exact A4 print-ready PDF (595.28 x 841.89 pt) at ~254 DPI (2100x2970px)
 * with crop marks and exact 89mm x 51mm visiting cards (4-up or 8-up).
 */
function buildA4BusinessCardSheetPdf(
  sample: BusinessCardSampleDefinition,
  fields: BusinessCardCustomFields,
  layout: PrintLayoutMode,
  businessType?: BusinessType
): { pdfBytes: Uint8Array; filename: string } {
  const sheetProfile = getBusinessProfile(businessType);
  const sheetW = 2100;
  const sheetH = 2970;
  const sheet = document.createElement('canvas');
  sheet.width = sheetW;
  sheet.height = sheetH;
  const sCtx = sheet.getContext('2d')!;
  sCtx.fillStyle = '#FFFFFF';
  sCtx.fillRect(0, 0, sheetW, sheetH);

  // Header line
  sCtx.fillStyle = '#0F172A';
  sCtx.font = '700 28px "Outfit", sans-serif';
  sCtx.textAlign = 'left';
  sCtx.fillText(
    `${fields.storeName || sheetProfile.defaultStoreName} — Visiting Card Print Sheet (${sample.name})`,
    110,
    90
  );
  sCtx.fillStyle = '#64748B';
  sCtx.font = '500 20px "DM Sans", sans-serif';
  sCtx.fillText(
    'Standard Size: 89mm × 51mm (3.5" × 2.0") · Print at 100% / Actual Size on A4 & trim along dashed lines',
    110,
    126
  );

  // Render clean borderless Front & Back card canvases
  const renderCardOnly = (side: 'front' | 'back') => {
    const raw = renderBusinessCardCanvas(
      sample,
      fields,
      side === 'front' ? 'front_only' : 'back_only',
      businessType
    );
    const crop = document.createElement('canvas');
    crop.width = 1050;
    crop.height = 600;
    crop.getContext('2d')!.drawImage(raw, 48, 48, 1050, 600, 0, 0, 1050, 600);
    return crop;
  };

  const frontCanvas = renderCardOnly('front');
  const backCanvas = renderCardOnly('back');

  // 89mm out of 210mm = 890px width; 51mm out of 297mm = 510px height (10px = 1mm)
  const cardDrawW = 890;
  const cardDrawH = 510;
  const colGap = 100;
  const startX = Math.round((sheetW - (cardDrawW * 2 + colGap)) / 2);
  const startY = 200;
  const rowGap = layout === 'sheet_8up' ? 140 : 180;
  const rows = layout === 'sheet_8up' ? 4 : 2;

  for (let r = 0; r < rows; r++) {
    const y = startY + r * (cardDrawH + rowGap);
    const xLeft = startX;
    const xRight = startX + cardDrawW + colGap;

    // Labels above first row
    if (r === 0) {
      sCtx.fillStyle = '#475569';
      sCtx.font = '700 20px "DM Sans", sans-serif';
      sCtx.fillText('FRONT SIDE (89mm × 51mm)', xLeft, y - 16);
      sCtx.fillText('BACK SIDE (89mm × 51mm)', xRight, y - 16);
    }

    sCtx.drawImage(frontCanvas, xLeft, y, cardDrawW, cardDrawH);
    sCtx.drawImage(backCanvas, xRight, y, cardDrawW, cardDrawH);

    // Trim / Cut crop guides
    sCtx.save();
    sCtx.setLineDash([10, 8]);
    sCtx.strokeStyle = '#94A3B8';
    sCtx.lineWidth = 2;
    sCtx.strokeRect(xLeft, y, cardDrawW, cardDrawH);
    sCtx.strokeRect(xRight, y, cardDrawW, cardDrawH);
    sCtx.restore();
  }

  const jpegDataUrl = sheet.toDataURL('image/jpeg', 0.95);
  const jpegBase64 = jpegDataUrl.split(',')[1];
  const bin = atob(jpegBase64);
  const jpegBytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    jpegBytes[i] = bin.charCodeAt(i);
  }

  const pdfBytes = packA4SheetJpegToPdf(jpegBytes, sheetW, sheetH);
  const safeName = (fields.storeName || sheetProfile.defaultStoreName).replace(/[^A-Za-z0-9_-]/g, '_');
  return {
    pdfBytes,
    filename: `${safeName}_Business_Card_A4_${layout === 'sheet_8up' ? '8Cards' : 'FrontBack'}.pdf`,
  };
}

export const BusinessCardStudio: React.FC<BusinessCardStudioProps> = ({
  store,
  ownerName,
  embeddedInSettings = false,
  preferredSampleId,
  onOpenThermalBusinessCard,
  onEditStoreSettings,
  onNotify,
}) => {
  const profile = getBusinessProfile(store);
  const [fields, setFields] = useState<BusinessCardCustomFields>(() => {
    const saved = readSavedBusinessCardFields();
    if (saved && saved.storeName) {
      if (preferredSampleId) {
        return { ...saved, templateId: preferredSampleId };
      }
      const savedSample = getBusinessCardSample(saved.templateId);
      if (
        profile.id &&
        savedSample.businessType !== 'all' &&
        savedSample.businessType !== profile.id
      ) {
        return {
          ...saved,
          templateId: getDefaultTemplateForBusinessType(profile.id),
        };
      }
      return saved;
    }
    return createDefaultBusinessCardFields(store, ownerName, preferredSampleId);
  });
  const selectedSampleId = fields.templateId;
  const [selectedCategory, setSelectedCategory] = useState<BusinessType | 'all'>(() => {
    if (preferredSampleId) {
      const pref = getBusinessCardSample(preferredSampleId);
      if (pref.businessType !== 'all') return pref.businessType;
    }
    return profile.id || 'all';
  });

  useEffect(() => {
    if (preferredSampleId) {
      setFields((prev) =>
        prev.templateId === preferredSampleId ? prev : { ...prev, templateId: preferredSampleId }
      );
      const pref = getBusinessCardSample(preferredSampleId);
      if (pref.businessType !== 'all') {
        setSelectedCategory(pref.businessType);
      }
    }
  }, [preferredSampleId]);

  useEffect(() => {
    if (profile.id) {
      setSelectedCategory(profile.id);
      if (!preferredSampleId) {
        setFields((prev) => {
          const curSample = getBusinessCardSample(prev.templateId);
          if (curSample.businessType !== 'all' && curSample.businessType !== profile.id) {
            return {
              ...prev,
              templateId: getDefaultTemplateForBusinessType(profile.id),
            };
          }
          return prev;
        });
      }
    }
  }, [profile.id, preferredSampleId]);

  const visibleSamples = useMemo(() => {
    if (selectedCategory === 'all') return BUSINESS_CARD_SAMPLES;
    return BUSINESS_CARD_SAMPLES.filter(
      (s) => s.businessType === selectedCategory || s.businessType === 'all'
    );
  }, [selectedCategory]);

  const [printLayoutMode, setPrintLayoutMode] = useState<PrintLayoutMode>('front_back');
  const [isPrintingCard, setIsPrintingCard] = useState(false);
  const printCleanupRef = useRef<(() => void) | null>(null);

  // Persist changes to localStorage automatically
  useEffect(() => {
    writeSavedBusinessCardFields(fields);
  }, [fields]);

  const activeSample = getBusinessCardSample(selectedSampleId);

  const handleSelectSample = (sampleId: BusinessCardSampleId) => {
    setFields((prev) => ({ ...prev, templateId: sampleId }));
  };

  const handleResetToStoreDefaults = () => {
    const next = createDefaultBusinessCardFields(store, ownerName, selectedSampleId);
    setFields(next);
    writeSavedBusinessCardFields(next);
    onNotify?.('Card fields synced from your Store Settings.', 'info');
  };

  const handleDownloadCardImage = (mode: 'both_sides' | 'front_only' | 'back_only' = 'both_sides') => {
    try {
      const canvas = renderBusinessCardCanvas(activeSample, fields, mode, profile.id);
      const dataUrl = canvas.toDataURL('image/png', 1.0);
      const a = document.createElement('a');
      const safeName = (fields.storeName || profile.defaultStoreName).replace(/[^A-Za-z0-9_-]/g, '_');
      a.href = dataUrl;
      a.download = `${safeName}_Business_Card_${selectedSampleId}_${mode}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      onNotify?.('Full HD Business Card PNG downloaded!', 'success');
    } catch {
      onNotify?.('Could not export business card image.', 'error');
    }
  };

  const handleDownloadA4Pdf = (layout: PrintLayoutMode = printLayoutMode, customNotice?: string) => {
    try {
      const { pdfBytes, filename } = buildA4BusinessCardSheetPdf(
        activeSample,
        fields,
        layout,
        profile.id
      );
      const bytes = new Uint8Array(pdfBytes);
      const blob = new Blob([bytes.buffer], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      onNotify?.(
        customNotice || `A4 Print-Ready PDF (${filename}) downloaded!`,
        customNotice ? 'info' : 'success'
      );
      return true;
    } catch {
      onNotify?.('Could not generate A4 Business Card PDF.', 'error');
      return false;
    }
  };

  const handleShareCardImage = async () => {
    try {
      const canvas = renderBusinessCardCanvas(activeSample, fields, 'both_sides', profile.id);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png', 1.0)
      );
      if (blob) {
        const safeName = (fields.storeName || profile.defaultStoreName).replace(/[^A-Za-z0-9_-]/g, '_');
        const file = new File([blob], `${safeName}_Business_Card.png`, { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: `${fields.storeName} Business Card`,
            text: formatCardShareText(fields, {
              licenseLabel: profile.labels.licenseField,
              showLicense: profile.showLicenseField,
              defaultStoreName: profile.defaultStoreName,
            }),
          });
          return;
        }
      }
      handleDownloadCardImage('both_sides');
    } catch {
      handleDownloadCardImage('both_sides');
    }
  };

  const handleCopyCardDetails = () => {
    const text = formatCardShareText(fields, {
      licenseLabel: profile.labels.licenseField,
      showLicense: profile.showLicenseField,
      defaultStoreName: profile.defaultStoreName,
    });
    navigator.clipboard
      ?.writeText(text)
      .then(() => onNotify?.('Business card contact text copied!', 'success'))
      .catch(() => onNotify?.('Could not copy automatically.', 'warning'));
  };

  const handleDirectPrint = (layout: PrintLayoutMode) => {
    setPrintLayoutMode(layout);
    setIsPrintingCard(true);

    if (printCleanupRef.current) {
      printCleanupRef.current();
      printCleanupRef.current = null;
    }

    let styleEl = document.getElementById('business-card-a4-print-style') as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'business-card-a4-print-style';
      document.head.appendChild(styleEl);
    }

    styleEl.textContent = `
      @media print {
        html, body {
          width: 210mm !important;
          min-height: 297mm !important;
          margin: 0 !important;
          padding: 0 !important;
          background: #ffffff !important;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        body > *:not(#business-card-print-portal) {
          display: none !important;
        }
        #business-card-print-portal {
          display: block !important;
          width: 196mm !important;
          margin: 6mm auto !important;
          background: #ffffff !important;
        }
        @page {
          size: A4 portrait !important;
          margin: 6mm !important;
        }
      }
    `;

    const cleanup = () => {
      setIsPrintingCard(false);
      const s = document.getElementById('business-card-a4-print-style');
      if (s) s.remove();
      window.removeEventListener('afterprint', cleanup);
    };

    printCleanupRef.current = cleanup;
    window.addEventListener('afterprint', cleanup);

    setTimeout(() => {
      let opened = false;
      const onBefore = () => {
        opened = true;
      };
      window.addEventListener('beforeprint', onBefore, { once: true });
      try {
        window.print();
      } catch {
        // Fallback below
      }
      setTimeout(() => {
        window.removeEventListener('beforeprint', onBefore);
        if (!opened) {
          cleanup();
          handleDownloadA4Pdf(
            layout,
            'Embedded preview blocked browser print dialog — A4 Print-Ready PDF downloaded.'
          );
        } else {
          setTimeout(cleanup, 1200);
        }
      }, 600);
    }, 80);
  };

  return (
    <div className="space-y-4">
      {/* A4 Print Portal for Direct Browser Print (Front+Back or 8-Up Visiting Card Sheet) */}
      {createPortal(
        <div
          id="business-card-print-portal"
          aria-hidden="true"
          className="hidden print:block bg-white text-slate-900"
        >
          <div className="mb-3 pb-2 border-b border-slate-300 flex items-center justify-between text-xs">
            <div>
              <strong>{fields.storeName}</strong> · Visiting Card Print Sheet ({activeSample.name})
            </div>
            <div>Standard Visiting Card Size: 3.5 in × 2.0 in (89mm × 51mm) · Cut along crop guides</div>
          </div>

          {printLayoutMode === 'front_back' ? (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-6">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Front Side (89mm × 51mm)
                  </div>
                  <div className="w-[89mm] h-[51mm] border border-dashed border-slate-400 p-[0.5mm]">
                    <BusinessCardSurface sample={activeSample} fields={fields} side="front" businessType={profile.id} />
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Back Side (89mm × 51mm)
                  </div>
                  <div className="w-[89mm] h-[51mm] border border-dashed border-slate-400 p-[0.5mm]">
                    <BusinessCardSurface sample={activeSample} fields={fields} side="back" businessType={profile.id} />
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-6 pt-2">
                <div className="w-[89mm] h-[51mm] border border-dashed border-slate-400 p-[0.5mm]">
                  <BusinessCardSurface sample={activeSample} fields={fields} side="front" businessType={profile.id} />
                </div>
                <div className="w-[89mm] h-[51mm] border border-dashed border-slate-400 p-[0.5mm]">
                  <BusinessCardSurface sample={activeSample} fields={fields} side="back" businessType={profile.id} />
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-4">
                {Array.from({ length: 8 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="w-[89mm] h-[51mm] border border-dashed border-slate-400 p-[0.5mm]"
                  >
                    <BusinessCardSurface
                      sample={activeSample}
                      fields={fields}
                      side={idx % 2 === 0 ? 'front' : 'back'}
                      businessType={profile.id}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>,
        document.body
      )}

      {/* Top Banner + Template Picker */}
      <div
        className={`bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 ${
          embeddedInSettings ? 'p-3.5 sm:p-4 space-y-3' : 'p-4 sm:p-5 space-y-4'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              {selectedCategory === 'all'
                ? `Visiting Card Studio · ${visibleSamples.length} Print-Ready Designs`
                : `${profile.shortLabel} Visiting Card Studio · ${visibleSamples.length} Print-Ready Designs`}
            </div>
            <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100 mt-0.5">
              Choose a Business Card Sample, Customize Details &amp; Print
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Switch between print-ready visiting card layouts, edit any text live, and print on A4 sheet, 80mm thermal roll, or save Full HD PNG.
            </p>
          </div>

          {onEditStoreSettings && !embeddedInSettings && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onEditStoreSettings}
                className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Store Settings</span>
              </button>
            </div>
          )}
        </div>

        {/* Business Category Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
          {[
            { id: 'all', label: 'All Templates', count: BUSINESS_CARD_SAMPLES.length },
            {
              id: 'pharmacy',
              label: 'Pharmacy & Medical',
              count: BUSINESS_CARD_SAMPLES.filter((s) => s.businessType === 'pharmacy').length,
            },
            {
              id: 'retail_shop',
              label: 'Retail & Grocery Mart',
              count: BUSINESS_CARD_SAMPLES.filter((s) => s.businessType === 'retail_shop').length,
            },
            {
              id: 'distributor',
              label: 'Wholesale & Logistics',
              count: BUSINESS_CARD_SAMPLES.filter((s) => s.businessType === 'distributor').length,
            },
          ].map((cat) => {
            const isSel = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id as BusinessType | 'all')}
                className={`min-h-[34px] px-3 rounded-xl text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                  isSel
                    ? 'bg-rose-700 text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <span>{cat.label}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-md font-mono ${
                    isSel
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {cat.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Sample Template Picker Cards */}
        <div
          role="radiogroup"
          aria-label="Business Card Sample Templates"
          className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3"
        >
          {visibleSamples.map((sample) => {
            const isSelected = sample.id === selectedSampleId;
            return (
              <button
                key={sample.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => handleSelectSample(sample.id)}
                className={`text-left rounded-xl p-3 border transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                  isSelected
                    ? 'border-rose-600 dark:border-rose-500 bg-rose-50/50 dark:bg-rose-950/30 ring-2 ring-rose-500/30'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="w-full pointer-events-none">
                  <BusinessCardSurface
                    sample={sample}
                    fields={fields}
                    side="front"
                    compact
                    businessType={profile.id}
                  />
                </div>
                <div className="flex items-start justify-between gap-2 w-full">
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-slate-900 dark:text-slate-100 truncate">
                      {sample.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                      {sample.subtitle}
                    </div>
                  </div>
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                      isSelected
                        ? 'bg-rose-600 text-white'
                        : 'border border-slate-300 dark:border-slate-700 text-transparent'
                    }`}
                  >
                    <Check className="w-3 h-3" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Front & Back Interactive Preview + Customization & Print Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left 7 Cols: Live Front & Back Card Preview on Wood/Studio Surface + Print Actions */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <CreditCard className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                <span>Live Front &amp; Back Print Preview ({activeSample.name})</span>
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Standard 3.5&quot; × 2.0&quot; (89mm × 51mm) · High-DPI Vector Output
              </p>
            </div>
            <button
              type="button"
              onClick={handleResetToStoreDefaults}
              className="min-h-[32px] px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Sync Store Info</span>
            </button>
          </div>

          {/* Front & Back Cards Showcase (Side-by-side on desktop so both Front & Back are immediately visible) */}
          <div className="rounded-2xl p-4 sm:p-5 bg-gradient-to-br from-amber-100/80 via-orange-100/60 to-amber-200/70 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 border border-amber-200/80 dark:border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                <span>Front Side</span>
                <span>89mm × 51mm</span>
              </div>
              <div className="shadow-lg rounded-lg">
                <BusinessCardSurface sample={activeSample} fields={fields} side="front" businessType={profile.id} />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                <span>Back Side</span>
                <span>89mm × 51mm</span>
              </div>
              <div className="shadow-lg rounded-lg">
                <BusinessCardSurface sample={activeSample} fields={fields} side="back" businessType={profile.id} />
              </div>
            </div>
          </div>

          {/* Print & Export Toolbar */}
          <div className="space-y-2.5 pt-1">
            <div className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
              Print &amp; Download Options
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isPrintingCard}
                onClick={() => handleDirectPrint('front_back')}
                className="min-h-[42px] px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 shadow-xs cursor-pointer"
              >
                <Printer className="w-4 h-4 shrink-0" />
                <span>Print Front &amp; Back Card</span>
              </button>

              <button
                type="button"
                disabled={isPrintingCard}
                onClick={() => handleDirectPrint('sheet_8up')}
                className="min-h-[42px] px-3.5 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 shadow-xs cursor-pointer"
              >
                <Grid className="w-4 h-4 shrink-0" />
                <span>Print A4 Sheet (8 Cards)</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => handleDownloadA4Pdf('sheet_8up')}
                className="min-h-[40px] px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 shrink-0" />
                <span>Save A4 PDF</span>
              </button>

              <button
                type="button"
                onClick={() => handleDownloadCardImage('both_sides')}
                className="min-h-[40px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>Save HD PNG</span>
              </button>

              <button
                type="button"
                onClick={handleShareCardImage}
                className="col-span-2 sm:col-span-1 min-h-[40px] px-3 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5 shrink-0" />
                <span>WhatsApp Card</span>
              </button>
            </div>

            <div
              className={`grid ${
                onOpenThermalBusinessCard ? 'grid-cols-2' : 'grid-cols-1'
              } gap-2`}
            >
              {onOpenThermalBusinessCard && (
                <button
                  type="button"
                  onClick={() => onOpenThermalBusinessCard(fields)}
                  className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5 shrink-0" />
                  <span>80mm Receipt</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleCopyCardDetails}
                className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span>Copy Text</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right 5 Cols: Live Card Text & Details Customizer */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3.5 text-xs">
          <div>
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Customize Business Card Text
            </h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Changes appear immediately on all 4 sample templates and printed sheets.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="bc-person-name"
                className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                Person / Proprietor Name
              </label>
              <input
                id="bc-person-name"
                type="text"
                value={fields.personName}
                onChange={(e) => setFields({ ...fields, personName: e.target.value })}
                placeholder="e.g. Asad ullah"
                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="bc-job-title"
                className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                Job Position / Title
              </label>
              <input
                id="bc-job-title"
                type="text"
                value={fields.jobTitle}
                onChange={(e) => setFields({ ...fields, jobTitle: e.target.value })}
                placeholder={`e.g. ${profile.labels.staffFallback}`}
                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="bc-store-name"
                className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                {profile.shortLabel} / Company Name
              </label>
              <input
                id="bc-store-name"
                type="text"
                value={fields.storeName}
                onChange={(e) => setFields({ ...fields, storeName: e.target.value })}
                placeholder={`e.g. ${profile.defaultStoreName}`}
                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="bc-tagline"
                className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                Tagline / Slogan
              </label>
              <input
                id="bc-tagline"
                type="text"
                value={fields.tagline}
                onChange={(e) => setFields({ ...fields, tagline: e.target.value })}
                placeholder={`e.g. ${profile.defaultTagline}`}
                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label
                htmlFor="bc-phone"
                className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                Primary Phone
              </label>
              <input
                id="bc-phone"
                type="text"
                value={fields.phone}
                onChange={(e) => setFields({ ...fields, phone: e.target.value })}
                placeholder="+92 300 1234567"
                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
              />
            </div>

            <div>
              <label
                htmlFor="bc-phone2"
                className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                WhatsApp / Line 2
              </label>
              <input
                id="bc-phone2"
                type="text"
                value={fields.secondaryPhone}
                onChange={(e) => setFields({ ...fields, secondaryPhone: e.target.value })}
                placeholder="Optional WhatsApp"
                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
              />
            </div>

            <div>
              <label
                htmlFor="bc-email"
                className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                Email Address
              </label>
              <input
                id="bc-email"
                type="text"
                value={fields.email}
                onChange={(e) => setFields({ ...fields, email: e.target.value })}
                placeholder="company@mail.com"
                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="bc-address"
              className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
            >
              Shop Address
            </label>
            <input
              id="bc-address"
              type="text"
              value={fields.address}
              onChange={(e) => setFields({ ...fields, address: e.target.value })}
              placeholder="Shop address, road, city"
              className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className={`grid grid-cols-1 ${profile.showLicenseField ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-2.5`}>
            <div>
              <label
                htmlFor="bc-website"
                className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                Website
              </label>
              <input
                id="bc-website"
                type="text"
                value={fields.website}
                onChange={(e) => setFields({ ...fields, website: e.target.value })}
                placeholder="www.yourwebsite.com"
                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>

            {profile.showLicenseField && (
              <div>
                <label
                  htmlFor="bc-license"
                  className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  {profile.labels.licenseField}
                </label>
                <input
                  id="bc-license"
                  type="text"
                  value={fields.license}
                  onChange={(e) => setFields({ ...fields, license: e.target.value })}
                  placeholder={profile.labels.licensePlaceholder}
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="bc-ntn"
                className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                NTN
              </label>
              <input
                id="bc-ntn"
                type="text"
                value={fields.ntn}
                onChange={(e) => setFields({ ...fields, ntn: e.target.value })}
                placeholder="NTN No."
                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
              />
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-3 flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-400">
            <Info className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              Use <strong>Print Front &amp; Back Card</strong> or <strong>Print A4 Sheet (8 Cards)</strong> for color card-stock printing, or <strong>80mm Receipt Card</strong> for your thermal receipt printer.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
