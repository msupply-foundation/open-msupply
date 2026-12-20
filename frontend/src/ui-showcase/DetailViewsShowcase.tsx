import { ContentContainer } from '../ui/layout/ContentContainer/ContentContainer';
import { Stack } from '../ui/layout/Stack/Stack';
import { DashboardCard } from '../ui/elements/dashboard/DashboardCard';
import { DetailContainer } from '../ui/layout/Detail/DetailContainer';
import { DetailSection } from '../ui/layout/Detail/DetailSection';
import { DetailRow } from '../ui/layout/Detail/DetailRow';
import { RecordNameHeader } from '../ui/layout/Detail/RecordNameHeader';
import { DetailCard } from '../ui/layout/Detail/DetailCard';
import { DetailCanvas } from '../ui/layout/Detail/DetailCanvas';
import { RecordHeader } from '../ui/layout/Detail/RecordHeader';
import { KeptTag, PanelActions } from '../ui/layout/Detail/PanelEdit';
import {
  Property,
  PropertyList,
  Unset,
} from '../ui/layout/Detail/PropertyList';
import { CardGrid } from '../ui/layout/CardGrid/CardGrid';
import { FormSection } from '../ui/layout/Form/FormSection';
import { Table } from '../ui/elements/table/Table';
import { For } from 'solid-js';
import { MemoryRouter, Route } from '@solidjs/router';
import { IconButton } from '../ui/elements/buttons/IconButton';
import { Button } from '../ui/elements/buttons/Button';
import { StatusBadge } from '../ui/elements/feedback/StatusBadge';
import { NumberField } from '../ui/elements/inputs/NumberField';
import { LinkButton } from '../ui/elements/buttons/LinkButton';
import { LabelledValue } from '../ui/elements/typography/LabelledValue';
import { Text } from '../ui/elements/typography/Text';
import {
  CatalogueIcon,
  ChevronRightIcon,
  EditIcon,
  EyeOffIcon,
  PlusCircleIcon,
  TrashIcon,
  UploadIcon,
} from '../ui/icons';
import { Page } from '../ui/layout/Page/Page';
import { FormPreview, Lead, PageFrame, SectionTOC } from './common';
import type { PageMetadata } from './metadata';

/*
 * Storybook of the read-only detail-form scaffold (DetailContainer/
 * DetailSection/DetailRow/RecordNameHeader — spec/ui-standards/components.md
 * § Detail views) plus DetailCard, the one shape the family didn't cover:
 * several records of the same kind stacked as cards, each a miniature detail
 * view with its own header actions (e.g. the items Variants tab). A whole
 * assembled detail PAGE lives at Pages › Detail form; this page is the
 * element-by-element anatomy, the way Layout Elements › Form layout is to
 * Pages › Detail form for the other layout family.
 */
export const detailViewsMetadata: PageMetadata = {
  id: 'detail-views',
  title: 'Detail views',
  searchTerms: ['read-only', 'record', 'form'],
  items: [
    {
      id: 'detail-views-panels',
      title: 'Grouped panels: canvas, record header, property list',
      searchTerms: [
        'DetailCanvas',
        'RecordHeader',
        'PropertyList',
        'Property',
        'PanelActions',
        'KeptTag',
        'record page',
      ],
    },
    {
      id: 'detail-views-scaffold',
      title: 'Detail container / section / row',
      searchTerms: [
        'DetailContainer',
        'DetailSection',
        'DetailRow',
        'RecordNameHeader',
      ],
    },
    {
      id: 'detail-views-card',
      title: 'DetailCard & static sub-table',
      searchTerms: [
        'card',
        'header actions',
        'variants',
        'Table',
        'sub-table',
        'display shell',
        'packaging',
        'density',
        'data-control',
        'controls',
      ],
    },
    {
      id: 'detail-views-steps',
      title: 'Numbered step cards',
      searchTerms: [
        'step',
        'number',
        'band',
        'header',
        'review',
        'confirm',
        'tender',
        'sequence',
      ],
    },
    {
      id: 'detail-views-panel',
      title: 'Panels on a shaded page body',
      searchTerms: [
        'panel',
        'shaded',
        'canvas',
        'background',
        'tender',
        'icon',
      ],
    },
  ],
};

export const DetailViewsShowcase = () => (
  <ContentContainer size="form" align="start">
    <Stack gap="lg">
      <SectionTOC page={detailViewsMetadata} />
      <DashboardCard
        id="detail-views-panels"
        title="Grouped panels — DetailCanvas, RecordHeader, PropertyList, PanelEdit"
      >
        <Lead>
          A record page as one sheet: <code>DetailCanvas</code> centres a column
          of flat <code>DetailCard</code> panels; <code>RecordHeader</code>{' '}
          gives the back link, name, status and facts; <code>PropertyList</code>{' '}
          lays facts out as ruled label/value rows; <code>PanelActions</code>{' '}
          and <code>KeptTag</code> are an in-place panel edit's actions and its
          unsaved marker.
        </Lead>
        <DetailCanvas>
          <RecordHeader
            back={{ label: 'Items', to: '#detail-views-panels' }}
            title="Amoxicillin 250mg capsules"
            status={<StatusBadge label="Active" tone="success" />}
            facts={['AMX250', 'Capsule', 'Stock item']}
            actions={<Button variant="secondary">History</Button>}
          />
          <DetailCard
            title="Details"
            surface="panel"
            actions={<KeptTag>Not saved</KeptTag>}
          >
            <PropertyList columns={2}>
              <Property label="Code">AMX250</Property>
              <Property label="Unit" was="Tablet">
                Capsule
              </Property>
              <Property label="Strength">
                <Unset />
              </Property>
            </PropertyList>
            <PanelActions>
              <Button variant="secondary">Cancel</Button>
              <Button>Keep changes</Button>
            </PanelActions>
          </DetailCard>
        </DetailCanvas>
      </DashboardCard>
      <DashboardCard
        id="detail-views-scaffold"
        title="Detail container / section / row — the read-only scaffold"
      >
        <Lead>
          <code>DetailContainer</code> centres and width-caps the field block;{' '}
          <code>DetailSection</code> groups <code>DetailRow</code>s as a
          label/value grid, with an optional heading. Every value renders as a
          disabled control — the scaffold every detail page in the app builds on
          (see <code>src/sections/names</code> for the live shape).
        </Lead>
        <FormPreview>
          <DetailContainer>
            <RecordNameHeader name="Buka Health Centre" />
            <DetailSection title="Details">
              <DetailRow label="Code" value="BHC" />
              <DetailRow label="Type" value="Store" />
              <DetailRow label="On hold" checked={false} />
            </DetailSection>
          </DetailContainer>
        </FormPreview>
      </DashboardCard>

      <DashboardCard
        id="detail-views-card"
        title="DetailCard — a titled card with header actions (+ static sub-table)"
      >
        <Lead>
          Extends the same family with a card: a heading (the record's name, the
          accessible name for the whole card) + an <code>actions</code> slot at
          the header's end (typically <code>IconButton</code>s), over an
          arbitrary body — a <code>DetailSection</code>, a sub-table, or
          several. Stack several in a <code>CardGrid</code> for a list of
          records shown as cards instead of table rows (e.g. the items Variants
          tab: one card per variant, Edit/Delete in the header, a read-only
          field set, and a bundling sub-table in the body). Both body shapes are
          shown below — field rows in the first card, a <code>Table</code>{' '}
          sub-table in the second.
        </Lead>
        <CardGrid minColumnWidth="20rem">
          <DetailCard
            title="Bottle of 100"
            actions={
              <>
                <IconButton
                  icon={<EditIcon />}
                  label="Edit"
                  onClick={() => {}}
                />
                <IconButton
                  icon={<TrashIcon />}
                  label="Delete"
                  variant="danger"
                  onClick={() => {}}
                />
              </>
            }
          >
            <DetailSection>
              <DetailRow label="Manufacturer" value="Acme Pharma" />
              <DetailRow label="Location type" value="Ambient" />
            </DetailSection>
          </DetailCard>
          <DetailCard
            title="Bottle of 500"
            actions={
              <>
                <IconButton
                  icon={<EditIcon />}
                  label="Edit"
                  onClick={() => {}}
                />
                <IconButton
                  icon={<TrashIcon />}
                  label="Delete"
                  variant="danger"
                  onClick={() => {}}
                />
              </>
            }
          >
            {/* The same card with a STATIC SUB-TABLE in its body — the second
                shape a DetailCard holds (see the Table note below). */}
            <FormSection title="Packaging" headingLevel="h3">
              <Table label="Packaging">
                <thead>
                  <tr>
                    <th>Level</th>
                    <th>Name</th>
                    <th data-numeric>Pack size</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>1</td>
                    <td>Bottle</td>
                    <td data-numeric>1</td>
                  </tr>
                  <tr>
                    <td>2</td>
                    <td>Carton</td>
                    <td data-numeric>24</td>
                  </tr>
                </tbody>
              </Table>
            </FormSection>
          </DetailCard>
        </CardGrid>
        <Lead>
          The second card's body is a <code>Table</code> — the{' '}
          <strong>display shell</strong>: a scroll container plus a real
          semantic <code>&lt;table&gt;</code> in the app's row look, whose{' '}
          <code>&lt;thead&gt;</code>/<code>&lt;tbody&gt;</code> the screen
          composes, with cell treatment from data attributes on that markup (
          <code>data-numeric</code> here) rather than exported class names. It
          is for a <em>short, fixed</em> row set sitting inside another surface,
          where <code>DataTable</code>'s toolbar chrome — filter bar, column
          settings, full-screen, pagination — would outweigh the content. A
          screen's <em>own</em> row set is a <code>DataTable</code> however few
          rows it holds today: the moment it wants sorting, filtering,
          pagination, selection or column resizing, this shell is the wrong
          tool. It carries no cell presets, so alignment and formatting are the
          screen's.
        </Lead>
        <Lead>
          Rows of form controls take <code>density="comfortable"</code> — the
          data table's own default band — so the inputs keep the same clearance
          from the row dividers as an editor table's. A{' '}
          <code>data-control</code> column is one compact input wide and the
          field fills it at its default width, so it lines up under the column
          heading (<code>data-numeric</code> end-aligns that heading); spare
          width goes to the columns without one. The vaccine course editor's
          Rates per store table is built this way.
        </Lead>
        <Table label="Rates per store" density="comfortable">
          <thead>
            <tr>
              <th>Store</th>
              <th data-numeric data-control>
                Wastage rate
              </th>
              <th data-numeric data-control>
                Coverage rate
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Buka Health Centre</td>
              <td data-control>
                <NumberField
                  label="Buka Health Centre wastage rate"
                  hideLabel
                  size="small"
                  endAdornment="%"
                  value={10}
                />
              </td>
              <td data-control>
                <NumberField
                  label="Buka Health Centre coverage rate"
                  hideLabel
                  size="small"
                  endAdornment="%"
                />
              </td>
            </tr>
            <tr>
              <td>Arawa District Store</td>
              <td data-control>
                <NumberField
                  label="Arawa District Store wastage rate"
                  hideLabel
                  size="small"
                  endAdornment="%"
                />
              </td>
              <td data-control>
                <NumberField
                  label="Arawa District Store coverage rate"
                  hideLabel
                  size="small"
                  endAdornment="%"
                  value={90}
                />
              </td>
            </tr>
          </tbody>
        </Table>
        <Lead>
          A <code>meta</code> line sits under the title — what belongs with the
          name (a unit, a state badge) rather than with the body. With{' '}
          <code>layout="inline"</code> the card is one row: the title and meta
          at the inline start, wrapping, and the body at the inline end at its
          content's width — for a dense grid of cards whose body is a short row
          of controls, on a phone, where a card should cost one row of the
          screen. The caller picks the layout (the Simple dispensing screen does
          it by viewport). Below, the same compact card stacked, then inline.
        </Lead>
        <CardGrid minColumnWidth="18rem">
          <For each={['stacked', 'inline'] as const}>
            {layout => (
              <DetailCard
                title="Paracetamol 500mg tabs"
                surface="bordered"
                density="compact"
                layout={layout}
                meta={
                  <>
                    <span>Tablet</span>
                    <StatusBadge label="20 Tablet on the list" tone="info" />
                  </>
                }
              >
                <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                  <Button variant="secondary">10</Button>
                  <Button variant="secondary">20</Button>
                </div>
              </DetailCard>
            )}
          </For>
        </CardGrid>
      </DashboardCard>
      <DashboardCard
        id="detail-views-steps"
        title="Numbered step cards — a record's steps, one card each"
      >
        <Lead>
          For a window that walks a record's steps in order (the tender's Review
          and confirm window). <code>step</code> puts the step's number in a
          ring before the title, drawn as the step tabs draw it;{' '}
          <code>header="band"</code> lays the header on a lightly tinted strip
          edged by a hairline, so each step's header reads as its top edge; with{' '}
          <code>surface="bordered"</code> the band's hairline meets the card's.
          The <code>actions</code> slot takes the link back to the step's page,
          a ghost <code>LinkButton</code> with a chevron.{' '}
          <code>headingLevel</code> keeps the outline right inside a dialog,
          whose own title is the <code>h2</code>. <code>attention</code> marks a
          step that still needs something, after its title in the warning tone
          (Items below), outside the heading so the heading keeps the step's
          name.
        </Lead>
        <Lead>
          The counts are <code>LabelledValue layout="spread"</code>: label at
          the start, figure at the end, the figures lined up down the edge.
        </Lead>
        {/* MemoryRouter: the review links are the router's <A>, which needs a
            router context to render; here they resolve but go nowhere (the
            standalone showcase has no app router), as on the Typography page. */}
        <MemoryRouter>
          <Route
            path="*"
            component={() => (
              <Stack gap="md">
                <DetailCard
                  step={1}
                  title="Plan"
                  header="band"
                  surface="bordered"
                  headingLevel={3}
                  actions={
                    <LinkButton
                      href="/demo"
                      variant="ghost"
                      size="small"
                      icon={<ChevronRightIcon />}
                      iconPosition="end"
                    >
                      Review Plan
                    </LinkButton>
                  }
                >
                  <Text variant="heading" level={4}>
                    Laboratory consumables 2027
                  </Text>
                  <CardGrid minColumnWidth="9rem">
                    <LabelledValue label="Our reference">
                      MOH/CMP/01
                    </LabelledValue>
                    <LabelledValue label="Incoterm">CIP</LabelledValue>
                    <LabelledValue label="Bids close">
                      06/12/2026, 17:46
                    </LabelledValue>
                    <LabelledValue label="Term">One-off purchase</LabelledValue>
                  </CardGrid>
                </DetailCard>
                <DetailCard
                  step={2}
                  title="Items"
                  attention="· 2 to fix"
                  header="band"
                  surface="bordered"
                  headingLevel={3}
                  actions={
                    <LinkButton
                      href="/demo"
                      variant="ghost"
                      size="small"
                      icon={<ChevronRightIcon />}
                      iconPosition="end"
                    >
                      Review Items
                    </LinkButton>
                  }
                >
                  <Text variant="subtitle">12 items</Text>
                  <Stack gap="sm">
                    <LabelledValue
                      layout="spread"
                      label="With product specifications"
                    >
                      10 of 12
                    </LabelledValue>
                    <LabelledValue
                      layout="spread"
                      label="With supply conditions"
                    >
                      2 of 12
                    </LabelledValue>
                  </Stack>
                </DetailCard>
              </Stack>
            )}
          />
        </MemoryRouter>
      </DashboardCard>
      <DashboardCard
        id="detail-views-panel"
        title="Panels on a shaded page body"
      >
        <Lead>
          A <code>Page</code> with <code>shaded</code> shades its body (
          <code>--page-body-shade</code>), and each group of fields on it is a{' '}
          <code>DetailCard</code> with <code>surface="panel"</code>: the raised
          fill, a hairline, a small radius and no shadow. A table that fills the
          body keeps its own white. Only the tender page and the Simple
          dispensing screen use it so far; it becomes the default for every page
          once approved (#2172).
        </Lead>
        <Lead>
          A <code>subtitle</code> is one short line under the title, in
          secondary text at body size. It sits closer to the title than the body
          does, so it reads as the title's own line (the tender page's "Fields
          marked * are needed to confirm the tender."). Any card surface takes
          one.
        </Lead>
        <Lead>
          <code>titleHidden</code> keeps the title as the card's heading for
          screen readers and shows nothing on screen, for a card whose first
          content already reads as its name (the tender's description heading
          the Plan tab's Tender details card). The third card below has one.
        </Lead>
        <Lead>
          A <code>titleBadge</code> sits on the title's line, straight after it,
          and wraps under it on a narrow card: a <code>StatusBadge</code> saying
          who sees the card's contents (the second card below).
        </Lead>
        <Lead>
          An <code>icon</code> sits before the title, at its size, in secondary
          text, for cards that stand for a menu's options and carry the same
          icons (the tender Items tab's ways to add items, one card per Add
          items option). It is decoration: the title names the card. The cards
          in the row at the bottom have one.
        </Lead>
        <PageFrame>
          <Page shaded>
            <Stack gap="lg">
              <DetailCard
                surface="panel"
                title="Tender details"
                subtitle="Fields marked * are needed to confirm the tender."
              >
                <DetailSection>
                  <DetailRow label="Tender ID" value="19" />
                  <DetailRow
                    label="Description"
                    value="Laboratory consumables 2027"
                  />
                  <DetailRow label="Sourcing" value="Competitive" />
                </DetailSection>
              </DetailCard>
              <DetailCard
                surface="panel"
                title="Internal notes and documents"
                titleBadge={
                  <StatusBadge label="Your team only" icon={<EyeOffIcon />} />
                }
              >
                <DetailSection>
                  <DetailRow label="Documents" value="None yet" />
                </DetailSection>
              </DetailCard>
              <DetailCard surface="panel" title="Tender summary" titleHidden>
                <DetailSection>
                  <DetailRow
                    label="Description"
                    value="Laboratory consumables 2027"
                  />
                </DetailSection>
              </DetailCard>
              <CardGrid minColumnWidth="12rem" equalHeight>
                <DetailCard
                  surface="panel"
                  icon={<UploadIcon />}
                  title="From a spreadsheet"
                >
                  <Text>For many items, with their quantities.</Text>
                </DetailCard>
                <DetailCard
                  surface="panel"
                  icon={<CatalogueIcon />}
                  title="From a master list"
                >
                  <Text>For a standing list of items.</Text>
                </DetailCard>
                <DetailCard
                  surface="panel"
                  icon={<PlusCircleIcon />}
                  title="One at a time"
                >
                  <Text>For a few items.</Text>
                </DetailCard>
              </CardGrid>
            </Stack>
          </Page>
        </PageFrame>
      </DashboardCard>
    </Stack>
  </ContentContainer>
);
