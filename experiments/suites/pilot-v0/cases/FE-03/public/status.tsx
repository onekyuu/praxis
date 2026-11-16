import '@mantine/core/styles.css';

import { ModelType } from '@lib/enums/ModelType';
import { i18n } from '@lingui/core';
import { MantineProvider } from '@mantine/core';
import { createRoot } from 'react-dom/client';

i18n.loadAndActivate({ locale: 'en', messages: {} });

const { useGlobalStatusState } = await import('../src/states/GlobalStatusState');
const { StatusColumn } = await import('../src/tables/ColumnRenderers');

useGlobalStatusState.getState().setStatus({
  salesorder: {
    status_class: 'SalesOrderStatus',
    values: {
      PENDING: { key: 10, name: 'PENDING', label: 'Pending', color: 'secondary' },
      COMPLETE: { key: 30, name: 'COMPLETE', label: 'Complete', color: 'success' },
      ON_HOLD: { key: 25, name: 'ON_HOLD', label: 'On Hold', color: 'warning' }
    }
  }
});

const statusColumn = StatusColumn({ model: ModelType.salesorder });

createRoot(document.getElementById('root')!).render(
  <MantineProvider forceColorScheme='light'>
    <table aria-label='Sales order status samples'>
      <tbody>
        {[10, 30, 25].map((status) => (
          <tr key={status} data-status={status}>
            <td>{statusColumn.render?.({ status, status_custom_key: status }, 0)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </MantineProvider>
);
