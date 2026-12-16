import { createSignal } from 'solid-js';
import { DataTable, type Column } from '../ui/elements/table/DataTable';
import { createRowDrag } from '../ui/elements/table/createRowDrag';
import { RowDragHandle } from '../ui/elements/table/RowDragHandle';
import { getTextCell } from '../ui/elements/table/tableHelpers';
import { reorderBy } from '../ui/elements/inputs/reorderLogic';
import { HStack } from '../ui/layout/Stack/HStack';
import { remToPx } from '../ui/utils/rem';

interface Line {
  id: string;
  name: string;
}

const LINES: Line[] = [
  { id: 'a', name: 'Amoxicillin 250mg capsules' },
  { id: 'b', name: 'Paracetamol 500mg tablets' },
  { id: 'c', name: 'Oral rehydration salts, sachet for 1 litre' },
  { id: 'd', name: 'Zinc sulphate 20mg dispersible tablets' },
  { id: 'e', name: 'Bandage, gauze, 10cm × 4m roll' },
];

/** How long the demo's stand-in save takes, so the held order shows. */
const SAVE_MS = 600;

/*
 * A table whose rows are dragged by a grip in the line cell: createRowDrag +
 * RowDragHandle over the list's own state. The drop "saves" after a short
 * wait, as a server move would, and the rows hold where they were dropped
 * until it lands.
 */
export const RowDragDemo = () => {
  const [lines, setLines] = createSignal(LINES);

  const drag = createRowDrag({
    keyAttribute: 'data-row-key',
    onDrop: async (id, index) => {
      await new Promise(resolve => setTimeout(resolve, SAVE_MS));
      const order = reorderBy(
        lines().map(line => line.id),
        id,
        index
      );
      setLines(order.map(key => lines().find(line => line.id === key)!));
      return true;
    },
  });

  const columns: Column<Line, never>[] = [
    {
      c: { id: 'line' },
      header: () => 'Line',
      ...getTextCell(),
      cell: info => (
        <HStack gap="sm" align="center">
          <RowDragHandle drag={drag} rowId={info.row.original.id} />
          {lines().indexOf(info.row.original) + 1}
        </HStack>
      ),
      size: remToPx(6),
    },
    {
      c: { accessor: line => line.name, id: 'name' },
      header: () => 'Item',
      ...getTextCell({ headerPosition: 'primary' }),
      size: remToPx(20),
    },
  ];

  return (
    <DataTable
      columns={columns}
      rows={lines()}
      rowKey={line => line.id}
      showFullScreen={false}
      emptyMessage=""
    />
  );
};
