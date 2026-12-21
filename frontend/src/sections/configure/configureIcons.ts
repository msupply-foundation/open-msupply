/*
 * The picture beside each page in the Configure index (#3326), so the pages
 * can be told apart at a glance. Its own file because the registry
 * (configurePages.ts) must load without the icons: the palette and the tab
 * title read it. Keyed by every slug, so a new page can't be added without
 * choosing one. No two pages share a picture.
 */
import type { Component } from 'solid-js';
import {
  ActivityIcon,
  AlertTriangleIcon,
  BookOpenIcon,
  BuildingIcon,
  ChecklistIcon,
  CoinsIcon,
  DataTransferIcon,
  FridgeIcon,
  GlobeIcon,
  HierarchyIcon,
  InjectionIcon,
  LifebuoyIcon,
  ListSettingsIcon,
  MedicineBottleIcon,
  MessageSquareIcon,
  NoteIcon,
  CustomersIcon,
  PrinterIcon,
  PuzzleIcon,
  ReplenishmentIcon,
  ReportsIcon,
  RulerIcon,
  ServerSettingsIcon,
  SlidersIcon,
  SmallCapsIcon,
  StethoscopeIcon,
  StockIcon,
  StoreIcon,
  SunIcon,
  SyncIcon,
  TagIcon,
  TextInputIcon,
  ThermometerWarmIcon,
  ToggleIcon,
  TruckIcon,
  UserGroupIcon,
  UserListIcon,
  WarehouseIcon,
  ZapIcon,
  type IconProps,
} from '@/ui/icons';
import type { ConfigureSlug } from './configurePages';

export const CONFIGURE_PAGE_ICONS: Record<
  ConfigureSlug,
  Component<IconProps>
> = {
  // You and your device
  preferences: SlidersIcon,
  devices: PrinterIcon,
  // This server
  sync: SyncIcon,
  appearance: SunIcon,
  'backups-support': LifebuoyIcon,
  configuration: ServerSettingsIcon,
  'health-supply-hub': GlobeIcon,
  // Store
  'store-records': StoreIcon,
  'store-general': ListSettingsIcon,
  'store-features': ZapIcon,
  'store-stock': StockIcon,
  'store-ordering': ReplenishmentIcon,
  'store-shipments': TruckIcon,
  'store-dispensing': CustomersIcon,
  // All stores
  general: ToggleIcon,
  'custom-fields': TextInputIcon,
  plugins: PuzzleIcon,
  reports: ReportsIcon,
  'sync-message': MessageSquareIcon,
  // Master data
  abbreviations: SmallCapsIcon,
  activities: ActivityIcon,
  currencies: CoinsIcon,
  'customers-suppliers': BuildingIcon,
  diagnoses: StethoscopeIcon,
  equipment: FridgeIcon,
  'help-documents': BookOpenIcon,
  immunisations: InjectionIcon,
  'import-export': DataTransferIcon,
  'indicators-demographics': UserGroupIcon,
  'item-categories': TagIcon,
  'item-warnings': AlertTriangleIcon,
  items: MedicineBottleIcon,
  'location-types': WarehouseIcon,
  'master-lists': ChecklistIcon,
  reasons: NoteIcon,
  units: RulerIcon,
  'vvm-statuses': ThermometerWarmIcon,
  // Access
  users: UserListIcon,
  sites: HierarchyIcon,
};
