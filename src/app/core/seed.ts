import { AuctionState, buyout, consumePart, createListing, placeBid } from './auction-engine';
import { Department, Fab, Part, Section, User } from './models';

/** Sample organisation and data for the demo. Every name and number here is made up. */

export const FABS: Fab[] = [
  { id: 'F12', name: '新竹 Fab 12', city: '新竹', country: 'TW', currency: 'TWD' },
  { id: 'F15', name: '台中 Fab 15', city: '台中', country: 'TW', currency: 'TWD' },
  { id: 'F18', name: '台南 Fab 18', city: '台南', country: 'TW', currency: 'TWD' },
  { id: 'F22', name: '高雄 Fab 22', city: '高雄', country: 'TW', currency: 'TWD' },
  { id: 'F21', name: '亞利桑那 Fab 21', city: 'Phoenix', country: 'US', currency: 'USD' },
  { id: 'F23', name: '熊本 Fab 23', city: '熊本', country: 'JP', currency: 'JPY' },
  { id: 'F16', name: '南京 Fab 16', city: '南京', country: 'CN', currency: 'CNY' },
];

const DEPT_TEMPLATES = [
  {
    code: 'ETCH',
    name: '蝕刻工程部',
    sections: [
      ['DRY', '乾蝕刻設備課'],
      ['WET', '濕式清洗設備課'],
    ],
  },
  {
    code: 'TF',
    name: '薄膜工程部',
    sections: [
      ['CVD', '薄膜設備課'],
      ['PVD', '濺鍍設備課'],
    ],
  },
  { code: 'DIFF', name: '擴散工程部', sections: [['FUR', '爐管設備課']] },
] as const;

export const DEPARTMENTS: Department[] = FABS.flatMap((fab) =>
  DEPT_TEMPLATES.map((d) => ({ id: `${fab.id}-${d.code}`, fabId: fab.id, name: d.name })),
);

export const SECTIONS: Section[] = FABS.flatMap((fab) =>
  DEPT_TEMPLATES.flatMap((d) =>
    d.sections.map(([code, name]) => ({
      id: `${fab.id}-${d.code}-${code}`,
      departmentId: `${fab.id}-${d.code}`,
      name,
    })),
  ),
);

/** Demo accounts. In production the signed-in user and their section come from the company directory. */
export const USERS: User[] = [
  { id: 'u1', name: '王小明', sectionId: 'F18-ETCH-DRY' },
  { id: 'u2', name: '陳怡君', sectionId: 'F12-TF-CVD' },
  { id: 'u3', name: 'Michael Lee', sectionId: 'F21-ETCH-DRY' },
  { id: 'u4', name: '佐藤 健', sectionId: 'F23-DIFF-FUR' },
  { id: 'u5', name: '李建國', sectionId: 'F16-ETCH-DRY' },
];

const PARTS: Part[] = [
  // 台南 Fab 18 乾蝕刻設備課 (the default user's section)
  {
    serial: 'T18-003356',
    partNumber: 'DVP-600',
    name: '乾式真空幫浦',
    category: 'vacuum',
    condition: 'refurbished',
    ownerSectionId: 'F18-ETCH-DRY',
  },
  {
    serial: 'T18-005120',
    partNumber: 'SH-300-C',
    name: '陶瓷噴頭',
    category: 'chamber',
    condition: 'new',
    ownerSectionId: 'F18-ETCH-DRY',
  },
  {
    serial: 'T18-002207',
    partNumber: 'CM-10T',
    name: '電容式壓力計',
    category: 'metrology',
    condition: 'new',
    ownerSectionId: 'F18-ETCH-DRY',
  },
  {
    serial: 'T18-005533',
    partNumber: 'IR-300-C',
    name: '陶瓷絕緣環',
    category: 'chamber',
    condition: 'new',
    ownerSectionId: 'F18-ETCH-DRY',
  },
  {
    serial: 'T18-001978',
    partNumber: 'EE-300-V',
    name: '機械手臂末端夾爪',
    category: 'robotics',
    condition: 'used',
    ownerSectionId: 'F18-ETCH-DRY',
  },
  {
    serial: 'T18-006041',
    partNumber: 'TC-200',
    name: '溫度控制器',
    category: 'metrology',
    condition: 'new',
    ownerSectionId: 'F18-ETCH-DRY',
  },
  // Other fabs
  {
    serial: 'A21-004817',
    partNumber: 'MFC-N2-500',
    name: '質量流量控制器',
    category: 'gas',
    condition: 'new',
    ownerSectionId: 'F21-ETCH-DRY',
  },
  {
    serial: 'A21-004818',
    partNumber: 'MFC-N2-500',
    name: '質量流量控制器',
    category: 'gas',
    condition: 'new',
    ownerSectionId: 'F21-ETCH-DRY',
  },
  {
    serial: 'A21-002250',
    partNumber: 'DVP-600',
    name: '乾式真空幫浦',
    category: 'vacuum',
    condition: 'refurbished',
    ownerSectionId: 'F21-ETCH-DRY',
  },
  {
    serial: 'A21-007710',
    partNumber: 'OR-FFKM-228',
    name: '全氟 O 型環',
    category: 'valve',
    condition: 'new',
    ownerSectionId: 'F21-TF-CVD',
  },
  {
    serial: 'J23-000912',
    partNumber: 'MFC-N2-500',
    name: '質量流量控制器',
    category: 'gas',
    condition: 'refurbished',
    ownerSectionId: 'F23-DIFF-FUR',
  },
  {
    serial: 'J23-000145',
    partNumber: 'ESC-300-B',
    name: '靜電吸盤',
    category: 'chamber',
    condition: 'used',
    ownerSectionId: 'F23-ETCH-DRY',
  },
  {
    serial: 'J23-000377',
    partNumber: 'DVP-600',
    name: '乾式真空幫浦',
    category: 'vacuum',
    condition: 'refurbished',
    ownerSectionId: 'F23-DIFF-FUR',
  },
  {
    serial: 'H12-007731',
    partNumber: 'MFC-N2-500',
    name: '質量流量控制器',
    category: 'gas',
    condition: 'used',
    ownerSectionId: 'F12-TF-CVD',
  },
  {
    serial: 'H12-003390',
    partNumber: 'TMP-2200',
    name: '渦輪分子幫浦',
    category: 'vacuum',
    condition: 'refurbished',
    ownerSectionId: 'F12-TF-PVD',
  },
  {
    serial: 'C15-001204',
    partNumber: 'DVP-600',
    name: '乾式真空幫浦',
    category: 'vacuum',
    condition: 'refurbished',
    ownerSectionId: 'F15-ETCH-DRY',
  },
  {
    serial: 'C15-008812',
    partNumber: 'QR-300-F',
    name: '石英聚焦環',
    category: 'chamber',
    condition: 'new',
    ownerSectionId: 'F15-ETCH-DRY',
  },
  {
    serial: 'K22-000388',
    partNumber: 'GV-ISO100',
    name: '閘閥',
    category: 'valve',
    condition: 'used',
    ownerSectionId: 'F22-DIFF-FUR',
  },
  {
    serial: 'K22-000391',
    partNumber: 'GV-ISO100',
    name: '閘閥',
    category: 'valve',
    condition: 'used',
    ownerSectionId: 'F22-DIFF-FUR',
  },
  {
    serial: 'N16-000521',
    partNumber: 'RFG-13M-3K',
    name: '射頻產生器',
    category: 'rf',
    condition: 'refurbished',
    ownerSectionId: 'F16-ETCH-DRY',
  },
];

/** Builds the starting state by running real commands, so the sample data obeys the same rules as the app. */
export function seedState(): AuctionState {
  let s: AuctionState = {
    fabs: FABS,
    departments: DEPARTMENTS,
    sections: SECTIONS,
    parts: PARTS,
    listings: [],
    bids: [],
    notices: [],
    seq: 1,
  };
  const t = (day: number, hhmm: string) =>
    new Date(`2026-12-${String(day).padStart(2, '0')}T${hhmm}:00+08:00`).toISOString();

  s = createListing(
    s,
    { serial: 'A21-004817', sellerSectionId: 'F21-ETCH-DRY', startPrice: 1000, buyoutPrice: 1400 },
    t(10, '09:00'),
  );
  s = createListing(
    s,
    { serial: 'A21-004818', sellerSectionId: 'F21-ETCH-DRY', buyoutPrice: 1400 },
    t(10, '09:05'),
  );
  s = createListing(
    s,
    {
      serial: 'A21-002250',
      sellerSectionId: 'F21-ETCH-DRY',
      buyoutPrice: 6800,
      note: 'Rebuilt by OEM, 6-month warranty.',
    },
    t(10, '10:00'),
  );
  s = createListing(
    s,
    { serial: 'A21-007710', sellerSectionId: 'F21-TF-CVD', buyoutPrice: 120 },
    t(11, '08:30'),
  );
  s = createListing(
    s,
    {
      serial: 'J23-000912',
      sellerSectionId: 'F23-DIFF-FUR',
      startPrice: 150000,
      buyoutPrice: 205000,
    },
    t(11, '10:00'),
  );
  s = createListing(
    s,
    {
      serial: 'J23-000145',
      sellerSectionId: 'F23-ETCH-DRY',
      startPrice: 2500000,
      buyoutPrice: 3400000,
    },
    t(11, '11:00'),
  );
  s = createListing(
    s,
    { serial: 'J23-000377', sellerSectionId: 'F23-DIFF-FUR', buyoutPrice: 880000 },
    t(11, '11:30'),
  );
  s = createListing(
    s,
    { serial: 'H12-007731', sellerSectionId: 'F12-TF-CVD', buyoutPrice: 47000 },
    t(12, '09:00'),
  );
  s = createListing(
    s,
    {
      serial: 'H12-003390',
      sellerSectionId: 'F12-TF-PVD',
      startPrice: 350000,
      buyoutPrice: 460000,
    },
    t(12, '09:30'),
  );
  s = createListing(
    s,
    { serial: 'C15-001204', sellerSectionId: 'F15-ETCH-DRY', buyoutPrice: 210000 },
    t(12, '10:00'),
  );
  s = createListing(
    s,
    {
      serial: 'C15-008812',
      sellerSectionId: 'F15-ETCH-DRY',
      startPrice: 18000,
      buyoutPrice: 26500,
    },
    t(12, '10:30'),
  );
  s = createListing(
    s,
    { serial: 'K22-000388', sellerSectionId: 'F22-DIFF-FUR', buyoutPrice: 58000 },
    t(12, '11:00'),
  );
  s = createListing(
    s,
    { serial: 'K22-000391', sellerSectionId: 'F22-DIFF-FUR', buyoutPrice: 58000 },
    t(12, '11:05'),
  );
  s = createListing(
    s,
    { serial: 'N16-000521', sellerSectionId: 'F16-ETCH-DRY', buyoutPrice: 86000 },
    t(12, '14:00'),
  );
  s = createListing(
    s,
    {
      serial: 'T18-003356',
      sellerSectionId: 'F18-ETCH-DRY',
      startPrice: 150000,
      buyoutPrice: 195000,
      note: '原廠整修，附測試報告。',
    },
    t(12, '15:00'),
  );
  s = createListing(
    s,
    { serial: 'T18-005120', sellerSectionId: 'F18-ETCH-DRY', buyoutPrice: 64000 },
    t(12, '15:10'),
  );
  s = createListing(
    s,
    { serial: 'T18-002207', sellerSectionId: 'F18-ETCH-DRY', buyoutPrice: 18500 },
    t(12, '15:20'),
  );

  s = placeBid(
    s,
    { listingId: listingOf(s, 'H12-003390'), bidderSectionId: 'F15-ETCH-DRY', amount: 385000 },
    t(13, '09:00'),
  );
  s = placeBid(
    s,
    { listingId: listingOf(s, 'J23-000145'), bidderSectionId: 'F18-ETCH-DRY', amount: 2750000 },
    t(13, '10:00'),
  );
  s = placeBid(
    s,
    { listingId: listingOf(s, 'J23-000145'), bidderSectionId: 'F21-ETCH-DRY', amount: 2900000 },
    t(14, '09:40'),
  );
  s = placeBid(
    s,
    { listingId: listingOf(s, 'J23-000912'), bidderSectionId: 'F12-TF-CVD', amount: 180000 },
    t(13, '13:00'),
  );
  s = placeBid(
    s,
    { listingId: listingOf(s, 'T18-002207'), bidderSectionId: 'F22-DIFF-FUR', amount: 16000 },
    t(13, '16:00'),
  );
  s = buyout(
    s,
    { listingId: listingOf(s, 'K22-000388'), buyerSectionId: 'F18-ETCH-DRY' },
    t(13, '10:15'),
  );
  s = placeBid(
    s,
    { listingId: listingOf(s, 'A21-004817'), bidderSectionId: 'F18-ETCH-DRY', amount: 1200 },
    t(14, '08:00'),
  );
  s = placeBid(
    s,
    { listingId: listingOf(s, 'T18-003356'), bidderSectionId: 'F12-TF-CVD', amount: 172000 },
    t(14, '11:05'),
  );
  s = consumePart(s, { serial: 'T18-002207' }, t(14, '14:20'));

  // Older notices start out read so the demo opens with only today's news unread.
  const unreadFrom = t(14, '00:00');
  s = { ...s, notices: s.notices.map((n) => ({ ...n, read: n.createdAt < unreadFrom })) };
  return s;
}

function listingOf(s: AuctionState, serial: string): string {
  const listing = s.listings.find((l) => l.serial === serial && l.status === 'active');
  if (!listing) throw new Error(`seed: no active listing for ${serial}`);
  return listing.id;
}
