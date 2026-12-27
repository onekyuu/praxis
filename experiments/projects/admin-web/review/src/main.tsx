import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import './theme.css';

const root = document.getElementById('root');
if (!root) throw new Error('未找到挂载点');
createRoot(root).render(<App />);
