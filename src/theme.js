import { theme as antdTheme } from 'antd';

const FONT_FAMILY =
  '"PingFang SC", "Microsoft YaHei", "Hiragino Sans GB", system-ui, -apple-system, "Segoe UI", sans-serif';

export function getThemeConfig(mode = 'light') {
  const dark = mode === 'dark';
  const palette = dark
    ? {
        primary: '#6f9dff',
        primaryHover: '#8eb2ff',
        success: '#5fd39b',
        warning: '#e2b85d',
        error: '#ff7b74',
        text: '#f1f5fb',
        textSecondary: '#aab7c9',
        textTertiary: '#7f8da2',
        bgBase: '#111a2b',
        bgLayout: '#0a1220',
        border: '#2a3a52',
        borderSecondary: '#1b2a3e',
        selectedBg: '#172a48',
        selectedText: '#f1f5fb',
        hoverBg: '#162238',
        headerBg: '#111a2b',
        elevated: '#111a2b',
      }
    : {
        primary: '#2970ff',
        primaryHover: '#1f61e0',
        success: '#1f9254',
        warning: '#8a5a00',
        error: '#c0271b',
        text: '#0d172e',
        textSecondary: '#5b6b85',
        textTertiary: '#8593a8',
        bgBase: '#ffffff',
        bgLayout: '#f7f9fc',
        border: '#d8e0ec',
        borderSecondary: '#e7edf5',
        selectedBg: '#eef5ff',
        selectedText: '#0d172e',
        hoverBg: '#f7f9fc',
        headerBg: '#ffffff',
        elevated: '#ffffff',
      };

  return {
    algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
    token: {
      colorPrimary: palette.primary,
      colorInfo: palette.primary,
      colorSuccess: palette.success,
      colorWarning: palette.warning,
      colorError: palette.error,
      colorTextBase: palette.text,
      colorTextSecondary: palette.textSecondary,
      colorTextTertiary: palette.textTertiary,
      colorBgBase: palette.bgBase,
      colorBgLayout: palette.bgLayout,
      colorBgContainer: palette.bgBase,
      colorBgElevated: palette.elevated,
      colorBorder: palette.border,
      colorBorderSecondary: palette.borderSecondary,
      borderRadius: 4,
      borderRadiusLG: 6,
      borderRadiusSM: 2,
      fontFamily: FONT_FAMILY,
      fontSize: 14,
      controlHeight: 32,
      boxShadow: 'none',
      boxShadowSecondary: dark
        ? '0 2px 10px rgba(0, 0, 0, 0.36)'
        : '0 2px 8px rgba(13, 23, 46, 0.08)',
    },
    components: {
      Layout: {
        siderBg: palette.headerBg,
        headerBg: palette.headerBg,
        bodyBg: palette.bgLayout,
        headerHeight: 56,
        headerPadding: '0 24px',
      },
      Menu: {
        itemBg: 'transparent',
        subMenuItemBg: 'transparent',
        itemSelectedBg: palette.selectedBg,
        itemSelectedColor: palette.selectedText,
        itemColor: palette.textSecondary,
        itemHoverBg: palette.hoverBg,
        itemHoverColor: palette.text,
        itemBorderRadius: 4,
        itemHeight: 36,
        itemMarginInline: 0,
        iconMarginInlineEnd: 8,
      },
      Button: {
        primaryShadow: 'none',
        defaultShadow: 'none',
        fontWeight: 500,
        controlHeight: 32,
      },
      Table: {
        headerBg: dark ? '#172a48' : '#eef5ff',
        headerColor: palette.textSecondary,
        headerSplitColor: palette.border,
        rowHoverBg: palette.hoverBg,
        cellPaddingBlock: 10,
        borderColor: palette.border,
      },
      Tabs: {
        inkBarColor: palette.primary,
        itemSelectedColor: palette.text,
        itemColor: palette.textSecondary,
        titleFontSize: 14,
      },
      Card: { borderRadiusLG: 6, boxShadowTertiary: 'none' },
      Modal: { borderRadiusLG: 6, contentBg: palette.elevated, headerBg: palette.elevated },
      Drawer: { colorBgElevated: palette.elevated },
      Input: {
        activeShadow: 'none',
        activeBorderColor: palette.primary,
        hoverBorderColor: palette.border,
      },
      Select: { optionSelectedBg: palette.selectedBg, optionActiveBg: palette.hoverBg },
      Tag: { defaultBg: palette.hoverBg, defaultColor: palette.textSecondary },
      Segmented: { itemSelectedBg: palette.bgBase, trackBg: palette.bgLayout },
      Tooltip: { colorBgSpotlight: dark ? '#f1f5fb' : '#0d172e', colorTextLightSolid: dark ? '#0d172e' : '#ffffff' },
      Dropdown: { borderRadiusLG: 6, colorBgElevated: palette.elevated },
      Popover: { borderRadiusLG: 6, colorBgElevated: palette.elevated },
      Collapse: {
        headerBg: palette.bgBase,
        contentBg: palette.bgBase,
        colorBorder: palette.border,
      },
    },
  };
}
