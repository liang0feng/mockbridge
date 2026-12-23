import './compat.js';
import React, { useMemo } from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ConfigProvider, App as AntApp } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import 'dayjs/locale/zh-cn';
import 'vditor/dist/index.css';
import './styles.css';
import './proto-tokens.css';
import './proto-theme.css';
import './monaco-setup.js';
import App from './App.jsx';
import { getThemeConfig } from './theme.js';
import { ThemeProvider, useThemeMode } from './theme-context.jsx';
import { AuthProvider } from './auth.jsx';
import { BASE_PATH } from './base-path.js';
import { consumeSessionTokenFromLocation } from './session-token.js';

dayjs.extend(relativeTime);
dayjs.locale('zh-cn');
consumeSessionTokenFromLocation();

function ThemedRoot() {
  const { mode } = useThemeMode();
  const theme = useMemo(() => getThemeConfig(mode), [mode]);

  return (
    <ConfigProvider locale={zhCN} theme={theme}>
      <AntApp>
        <BrowserRouter basename={BASE_PATH || '/'}>
          <AuthProvider>
            <App />
          </AuthProvider>
        </BrowserRouter>
      </AntApp>
    </ConfigProvider>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <ThemeProvider>
    <ThemedRoot />
  </ThemeProvider>
);
