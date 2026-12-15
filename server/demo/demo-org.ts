/**
 * Sample organisation for the demo and the tests. Every name, part and number is made up.
 *
 * Databases and the backends using them:
 *   tw-north (one database): backend "tw18" serves 台南 Fab 18, backend "tw12" serves 新竹 Fab 12
 *   tw-central:              backend "tw2"  serves 台中 Fab 15 and 高雄 Fab 22
 *   us:                      backend "us"   serves 亞利桑那 Fab 21
 *   jp:                      backend "jp"   serves 熊本 Fab 23
 */
import type { NodeConfig, SeedListing, SeedPart } from '../src/config';
import type { Department, Fab, Section, User } from '../../shared/models';

export const FABS: Record<string, Fab> = {
  F12: { id: 'F12', name: '新竹 Fab 12', country: 'TW', currency: 'TWD' },
  F15: { id: 'F15', name: '台中 Fab 15', country: 'TW', currency: 'TWD' },
  F18: { id: 'F18', name: '台南 Fab 18', country: 'TW', currency: 'TWD' },
  F22: { id: 'F22', name: '高雄 Fab 22', country: 'TW', currency: 'TWD' },
  F21: { id: 'F21', name: '亞利桑那 Fab 21', country: 'US', currency: 'USD' },
  F23: { id: 'F23', name: '熊本 Fab 23', country: 'JP', currency: 'JPY' },
};

const DEPTS = [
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

function org(fabIds: string[]): { fabs: Fab[]; departments: Department[]; sections: Section[] } {
  const fabs = fabIds.map((id) => FABS[id]);
  const departments = fabs.flatMap((f) =>
    DEPTS.map((d) => ({ id: `${f.id}-${d.code}`, fabId: f.id, name: d.name })),
  );
  const sections = fabs.flatMap((f) =>
    DEPTS.flatMap((d) =>
      d.sections.map(([code, name]) => ({
        id: `${f.id}-${d.code}-${code}`,
        departmentId: `${f.id}-${d.code}`,
        name,
      })),
    ),
  );
  return { fabs, departments, sections };
}

type Part = Omit<SeedPart, 'ownerSectionId'>;
const p = (
  serial: string,
  partNumber: string,
  name: string,
  category: SeedPart['category'],
  condition: SeedPart['condition'],
  acquisitionCost: number,
  acquiredAt: string,
  usefulLifeMonths: number,
): Part => ({
  serial,
  partNumber,
  name,
  category,
  condition,
  acquisitionCost,
  acquiredAt,
  usefulLifeMonths,
});

export interface DemoNode {
  nodeId: string;
  port: number;
  /** Database name; backends with the same name share one database file. */
  database: string;
  fabIds: string[];
  users: User[];
  parts: Array<Part & { ownerSectionId: string }>;
  listings: SeedListing[];
}

export const DEMO_NODES: DemoNode[] = [
  {
    nodeId: 'tw18',
    port: 4101,
    database: 'tw-north',
    fabIds: ['F18'],
    users: [
      { id: 'wang', name: '王小明', sectionId: 'F18-ETCH-DRY' },
      { id: 'lin', name: '林雅婷', sectionId: 'F18-TF-CVD' },
    ],
    parts: [
      {
        ...p(
          'T18-003356',
          'DVP-600',
          '乾式真空幫浦',
          'vacuum',
          'refurbished',
          300000,
          '2024-03-01',
          72,
        ),
        ownerSectionId: 'F18-ETCH-DRY',
      },
      {
        ...p('T18-005120', 'SH-300-C', '陶瓷噴頭', 'chamber', 'new', 87000, '2025-04-01', 48),
        ownerSectionId: 'F18-ETCH-DRY',
      },
      {
        ...p('T18-006041', 'TC-200', '溫度控制器', 'metrology', 'new', 42000, '2022-01-01', 72),
        ownerSectionId: 'F18-ETCH-DRY',
      },
      {
        ...p('T18-005533', 'IR-300-C', '陶瓷絕緣環', 'chamber', 'new', 36000, '2025-10-01', 36),
        ownerSectionId: 'F18-ETCH-DRY',
      },
      {
        ...p(
          'T18-001978',
          'EE-300-V',
          '機械手臂末端夾爪',
          'robotics',
          'used',
          120000,
          '2021-06-01',
          96,
        ),
        ownerSectionId: 'F18-ETCH-DRY',
      },
      {
        ...p('T18-002207', 'CM-10T', '電容式壓力計', 'metrology', 'new', 26000, '2025-01-01', 60),
        ownerSectionId: 'F18-TF-CVD',
      },
    ],
    listings: [
      {
        serial: 'T18-003356',
        startPrice: 150000,
        buyoutPrice: 195000,
        floorPrice: 140000,
        note: '原廠整修，附測試報告。',
      },
      { serial: 'T18-005120', buyoutPrice: 64000, floorPrice: 50000 },
      { serial: 'T18-006041', buyoutPrice: 22000, floorPrice: 12000 },
      { serial: 'T18-002207', buyoutPrice: 18500 },
    ],
  },
  {
    nodeId: 'tw12',
    port: 4105,
    database: 'tw-north',
    fabIds: ['F12'],
    users: [
      { id: 'chen', name: '陳怡君', sectionId: 'F12-TF-CVD' },
      { id: 'chang', name: '張志豪', sectionId: 'F12-TF-PVD' },
    ],
    parts: [
      {
        ...p('H12-007731', 'MFC-N2-500', '質量流量控制器', 'gas', 'used', 79000, '2023-03-01', 60),
        ownerSectionId: 'F12-TF-CVD',
      },
      {
        ...p(
          'H12-003390',
          'TMP-2200',
          '渦輪分子幫浦',
          'vacuum',
          'refurbished',
          620000,
          '2022-08-01',
          96,
        ),
        ownerSectionId: 'F12-TF-PVD',
      },
    ],
    listings: [
      { serial: 'H12-007731', buyoutPrice: 47000, floorPrice: 15000 },
      { serial: 'H12-003390', startPrice: 350000, buyoutPrice: 460000 },
    ],
  },
  {
    nodeId: 'tw2',
    port: 4102,
    database: 'tw-central',
    fabIds: ['F15', 'F22'],
    users: [
      { id: 'huang', name: '黃俊傑', sectionId: 'F15-ETCH-DRY' },
      { id: 'wu', name: '吳佩珊', sectionId: 'F22-DIFF-FUR' },
    ],
    parts: [
      {
        ...p('C15-002031', 'MFC-N2-500', '質量流量控制器', 'gas', 'used', 68000, '2024-02-01', 60),
        ownerSectionId: 'F15-ETCH-DRY',
      },
      {
        ...p(
          'C15-001204',
          'DVP-600',
          '乾式真空幫浦',
          'vacuum',
          'refurbished',
          240000,
          '2024-05-01',
          72,
        ),
        ownerSectionId: 'F15-ETCH-DRY',
      },
      {
        ...p('K22-000391', 'GV-ISO100', '閘閥', 'valve', 'used', 90000, '2022-03-01', 84),
        ownerSectionId: 'F22-DIFF-FUR',
      },
    ],
    listings: [
      { serial: 'C15-002031', buyoutPrice: 52000, floorPrice: 25000 },
      { serial: 'C15-001204', buyoutPrice: 210000, floorPrice: 120000 },
      { serial: 'K22-000391', buyoutPrice: 58000, floorPrice: 20000 },
    ],
  },
  {
    nodeId: 'us',
    port: 4103,
    database: 'us',
    fabIds: ['F21'],
    users: [
      { id: 'mlee', name: 'Michael Lee', sectionId: 'F21-ETCH-DRY' },
      { id: 'schen', name: 'Sarah Chen', sectionId: 'F21-TF-CVD' },
    ],
    parts: [
      {
        ...p('A21-004817', 'MFC-N2-500', '質量流量控制器', 'gas', 'new', 1800, '2024-06-01', 60),
        ownerSectionId: 'F21-ETCH-DRY',
      },
      {
        ...p('A21-004818', 'MFC-N2-500', '質量流量控制器', 'gas', 'new', 1800, '2022-01-01', 60),
        ownerSectionId: 'F21-ETCH-DRY',
      },
      {
        ...p(
          'A21-002250',
          'DVP-600',
          '乾式真空幫浦',
          'vacuum',
          'refurbished',
          8100,
          '2024-03-01',
          72,
        ),
        ownerSectionId: 'F21-ETCH-DRY',
      },
      {
        ...p('A21-007710', 'OR-FFKM-228', '全氟 O 型環', 'valve', 'new', 140, '2025-09-01', 24),
        ownerSectionId: 'F21-TF-CVD',
      },
    ],
    listings: [
      { serial: 'A21-004817', buyoutPrice: 1400, floorPrice: 700 },
      {
        serial: 'A21-004818',
        buyoutPrice: 1400,
        floorPrice: 900,
        note: 'Its depreciated value is below the floor, so other databases cannot see it.',
      },
      {
        serial: 'A21-002250',
        buyoutPrice: 6800,
        floorPrice: 4000,
        note: 'Rebuilt by OEM, 6-month warranty.',
      },
      { serial: 'A21-007710', buyoutPrice: 120, floorPrice: 40 },
    ],
  },
  {
    nodeId: 'jp',
    port: 4104,
    database: 'jp',
    fabIds: ['F23'],
    users: [
      { id: 'sato', name: '佐藤 健', sectionId: 'F23-DIFF-FUR' },
      { id: 'suzuki', name: '鈴木 花子', sectionId: 'F23-ETCH-DRY' },
    ],
    parts: [
      {
        ...p(
          'J23-000912',
          'MFC-N2-500',
          '質量流量控制器',
          'gas',
          'refurbished',
          280000,
          '2024-01-01',
          60,
        ),
        ownerSectionId: 'F23-DIFF-FUR',
      },
      {
        ...p('J23-000145', 'ESC-300-B', '靜電吸盤', 'chamber', 'used', 4200000, '2023-06-01', 84),
        ownerSectionId: 'F23-ETCH-DRY',
      },
      {
        ...p(
          'J23-000377',
          'DVP-600',
          '乾式真空幫浦',
          'vacuum',
          'refurbished',
          1150000,
          '2024-04-01',
          72,
        ),
        ownerSectionId: 'F23-DIFF-FUR',
      },
    ],
    listings: [
      { serial: 'J23-000912', startPrice: 150000, buyoutPrice: 205000, floorPrice: 100000 },
      { serial: 'J23-000145', startPrice: 2500000, buyoutPrice: 3400000, floorPrice: 2000000 },
      { serial: 'J23-000377', buyoutPrice: 880000, floorPrice: 500000 },
    ],
  },
];

/** Builds one node's config. Keys and file paths are supplied by the caller. */
export function demoConfig(
  node: DemoNode,
  opts: {
    databaseFile: string;
    privateKey: string;
    publicKeys: Record<string, string>;
    urlOf: (n: DemoNode) => string;
    staticDir?: string;
    syncIntervalMs?: number;
  },
): NodeConfig {
  const o = org(node.fabIds);
  return {
    nodeId: node.nodeId,
    port: node.port,
    host: '127.0.0.1',
    database: opts.databaseFile,
    privateKey: opts.privateKey,
    peers: DEMO_NODES.filter((n) => n.nodeId !== node.nodeId).map((n) => ({
      nodeId: n.nodeId,
      url: opts.urlOf(n),
      publicKey: opts.publicKeys[n.nodeId],
    })),
    ...o,
    users: node.users,
    seedParts: node.parts,
    seedListings: node.listings,
    rates: { TWD: 1, USD: 32, JPY: 0.21, CNY: 4.4, EUR: 35 },
    tariffs: { defaultRate: 0.05, byRoute: {}, byCategory: {} },
    syncIntervalMs: opts.syncIntervalMs ?? 3000,
    staticDir: opts.staticDir,
  };
}
