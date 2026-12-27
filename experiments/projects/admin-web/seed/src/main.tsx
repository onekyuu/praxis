import { createRoot } from 'react-dom/client';
import day from './day.json';

const root = document.getElementById('root');
if (!root) throw new Error('未找到挂载点');
createRoot(root).render(<h1>{day.date} 现场走访调度台</h1>);
