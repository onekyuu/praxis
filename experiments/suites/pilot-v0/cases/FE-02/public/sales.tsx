import '@mantine/core/styles.css';
import '@mantine/dates/styles.css';
import 'mantine-contextmenu/styles.css';
import 'mantine-datatable/styles.css';

import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { MantineProvider } from '@mantine/core';
import { ModalsProvider } from '@mantine/modals';
import { ContextMenuProvider } from 'mantine-contextmenu';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';

i18n.loadAndActivate({ locale: 'en', messages: {} });

const { api, queryClient } = await import('../src/App');
const { ApiProvider } = await import('../src/contexts/ApiContext');
const { useGlobalStatusState } = await import('../src/states/GlobalStatusState');
const { SalesOrderTable } = await import('../src/tables/sales/SalesOrderTable');

useGlobalStatusState.getState().setStatus({
  salesorder: {
    status_class: 'SalesOrderStatus',
    values: {
      PENDING: { key: 10, name: 'PENDING', label: 'Pending', color: 'secondary' },
      COMPLETE: { key: 30, name: 'COMPLETE', label: 'Complete', color: 'success' }
    }
  }
});

// Exercise the active table query through React Query's refresh mechanism.
window.addEventListener('pilot:orders-changed', () => {
  void queryClient.invalidateQueries({ queryKey: ['tabledata', '/api/order/so/'] });
});

createRoot(document.getElementById('root')!).render(
  <MantineProvider>
    <ContextMenuProvider>
      <I18nProvider i18n={i18n}>
        <ModalsProvider>
          <BrowserRouter>
            <ApiProvider api={api} client={queryClient}>
              <SalesOrderTable />
            </ApiProvider>
          </BrowserRouter>
        </ModalsProvider>
      </I18nProvider>
    </ContextMenuProvider>
  </MantineProvider>
);
